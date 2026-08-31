# Pipeline Audio: Rekam → Upload → Transkrip → Ringkas

Dokumen ini menjelaskan jantung fitur lisan Mitu (F2, F3, F4): pengguna merekam suara meeting langsung di browser dengan MediaRecorder, file `audio/webm;codecs=opus` diunggah dari browser langsung ke Vercel Blob (client upload, tidak melewati Vercel Function), callback server membuat row `recordings` berstatus `uploaded`, lalu browser memicu `POST /api/recordings/[id]/transcribe` yang menjalankan `experimental_transcribe` (whisper-1, bahasa `id`) dan menyimpan hasilnya ke tabel `transcripts` sambil menggeser status `uploaded → transcribing → transcribed` (atau `failed`). Setelah transkrip tersedia, pengguna dapat — secara opsional, lewat satu klik — memanggil `POST /api/meetings/[id]/summarize` yang memakai `generateObject` via Vercel AI Gateway (model `anthropic/claude-sonnet-5`) untuk menghasilkan ringkasan, daftar keputusan, dan action items yang disimpan ke `summaries` dan `action_items`. Struktur tabel yang dirujuk di sini didefinisikan final di 03-data-model.md.

## 1. Diagram Urutan End-to-End

```mermaid
sequenceDiagram
    autonumber
    actor U as Pengguna
    participant B as Browser (MediaRecorder)
    participant UP as POST /api/recordings/upload
    participant BL as Vercel Blob (private)
    participant TR as POST /api/recordings/[id]/transcribe
    participant W as whisper-1 (@ai-sdk/openai)
    participant DB as Neon Postgres
    participant SM as POST /api/meetings/[id]/summarize
    participant G as AI Gateway (anthropic/claude-sonnet-5)

    U->>B: Mulai rekam (izin mikrofon)
    B->>B: MediaRecorder audio/webm;codecs=opus
    U->>B: Stop rekam
    B->>UP: upload() minta token (handleUploadUrl)
    UP-->>B: Token client upload
    B->>BL: Upload file langsung (tanpa lewat Function)
    BL->>UP: Callback onUploadCompleted
    UP->>DB: INSERT recordings (status uploaded)
    B->>TR: Trigger transkripsi
    TR->>DB: UPDATE status transcribing
    Note over B,TR: Browser polling GET /api/recordings/[id] tiap 3 detik
    TR->>BL: get() ambil file audio
    TR->>W: experimental_transcribe (language id)
    W-->>TR: text + segments
    TR->>DB: INSERT transcripts, UPDATE status transcribed
    U->>SM: (Opsional) klik "Buat Ringkasan"
    SM->>DB: Baca meeting + transkrip
    SM->>G: generateObject (skema Zod)
    G-->>SM: summary_md, decisions, action_items
    SM->>DB: UPSERT summaries + INSERT action_items (source ai)
    SM-->>U: Tampilkan ringkasan (bisa diedit manual)
```

## 2. Perekaman di Browser

Perekaman terjadi di halaman `/meetings/[id]` (tab Rekaman & Transkrip) dan `/record` (rekam cepat — otomatis membuat meeting draft berjudul "Rekaman <tanggal>").

### Alur teknis

1. Minta izin mikrofon: `navigator.mediaDevices.getUserMedia({ audio: true })`. Tangani penolakan izin dengan pesan yang jelas ("Izinkan akses mikrofon di pengaturan browser").
2. Buat recorder dengan format final proyek:

```ts
const recorder = new MediaRecorder(stream, {
  mimeType: "audio/webm;codecs=opus",
});
const chunks: Blob[] = [];
recorder.ondataavailable = (e) => chunks.push(e.data);
recorder.start(1000); // timeslice 1 detik: chunk masuk memori bertahap
```

3. `timeslice` 1.000 ms membuat `ondataavailable` terpanggil tiap detik sehingga data tersimpan bertahap di memori (bukan satu blob raksasa di akhir) dan timer durasi mudah disinkronkan.
4. UI wajib: indikator level audio (Web Audio API `AnalyserNode` dari stream yang sama), timer durasi berjalan, tombol pause/resume (`recorder.pause()` / `recorder.resume()`), tombol stop.
5. Saat stop: `new Blob(chunks, { type: "audio/webm;codecs=opus" })` lalu lanjut ke tahap upload.

### Batas praktis & risiko kehilangan data

| Aspek | Nilai | Alasan |
|---|---|---|
| Durasi maksimum yang **bisa ditranskripsi** | ≈ 25 menit per rekaman | whisper-1 menolak berkas di atas **25 MB**; pada ~1 MB/menit (opus) itu jatuh di sekitar 25 menit. Batas keras dari provider, bukan pilihan kita |
| Durasi maksimum yang disarankan | ≤ 2 jam per rekaman | Batas untuk menyimpan dan memutar saja. Menjaga pemakaian memori browser wajar |
| Perkiraan ukuran | ~1 MB/menit (opus) | 2 jam ≈ 120 MB — aman untuk disimpan, tetapi jauh di atas batas transkripsi |
| Tab ditutup saat merekam | Data hilang | Chunks hanya ada di memori; pasang `beforeunload` untuk memperingatkan pengguna |

> Dua batas di atas berbeda dan sengaja tidak disamakan: rekaman panjang tetap boleh diunggah dan diputar, hanya tidak bisa ditranskripsi. `POST /api/recordings/[id]/transcribe` mengeceknya sebelum memanggil provider dan menjelaskan sebabnya di `error_message`.

```ts
window.addEventListener("beforeunload", (e) => {
  if (isRecording) e.preventDefault(); // browser menampilkan dialog konfirmasi
});
```

Rekomendasikan di UI: untuk meeting lebih dari 2 jam, hentikan dan mulai rekaman baru pada meeting yang sama — satu meeting boleh punya banyak row `recordings`.

## 3. Menyimpan Rekaman

Ada dua driver penyimpanan dengan kontrak sama (`lib/storage.ts`). Yang aktif dipilih otomatis: ada `BLOB_READ_WRITE_TOKEN` → `vercel-blob`, tanpa itu → `local`. `RECORDING_STORAGE` memaksa salah satunya. Apa pun drivernya, kolom `blob_pathname` tetap kunci objeknya dan langkah berikutnya (konfirmasi, transkripsi, playback) identik.

### 3a. Driver `local` — disk (dev / pemakaian pribadi tanpa akun Vercel)

Audio dikirim langsung ke `POST /api/recordings/upload?meetingId={uuid}` sebagai body request, lalu di-stream ke `RECORDING_STORAGE_DIR` (default `.data/`, di-gitignore). Client memakai `XMLHttpRequest`, bukan `fetch`, karena hanya XHR yang melaporkan progres unggahan — bar progres bergantung pada itu.

```ts
const xhr = new XMLHttpRequest();
xhr.open("POST", `/api/recordings/upload?meetingId=${meetingId}`);
xhr.setRequestHeader("Content-Type", "audio/webm;codecs=opus");
xhr.upload.onprogress = (e) => setProgress(Math.round((e.loaded / e.total) * 100));
xhr.send(audioBlob); // → { url, pathname, size, contentType }
```

Server yang menentukan pathname `recordings/{meetingId}/{timestamp}.{ext}`; client tidak mengusulkannya. Batas ukuran ditegakkan saat streaming, dan berkas parsial dihapus bila terlampaui.

Playback tetap lewat `GET /api/recordings/[id]/audio` — berkas di `.data/` tidak pernah dilayani sebagai static file, dan driver menolak pathname di luar bentuk `recordings/{uuid}/{timestamp}.{ext}` sebelum menyentuh filesystem.

### 3b. Driver `vercel-blob` — Client Upload (produksi)

File TIDAK dikirim melalui Vercel Function. Browser memakai fungsi `upload` dari `@vercel/blob/client`, yang lebih dulu meminta token ke route kita lalu mengunggah langsung ke Blob store. Ini aman untuk file besar (client upload mendukung hingga 5 TB, jauh di atas kebutuhan kita) dan tidak terkena batas ukuran body Function.

```ts
import { upload } from "@vercel/blob/client";

const timestamp = Date.now();
const result = await upload(
  `recordings/${meetingId}/${timestamp}.webm`, // konvensi pathname final
  audioBlob,
  {
    access: "private",
    handleUploadUrl: "/api/recordings/upload",
    contentType: "audio/webm;codecs=opus",
    clientPayload: JSON.stringify({ meetingId, durationSeconds }),
  }
);
```

Sisi server, `POST /api/recordings/upload` memakai `handleUpload` dari `@vercel/blob/client`:

- `onBeforeGenerateToken`: validasi `clientPayload` dengan Zod (`meetingId` UUID + `durationSeconds` opsional), pastikan `meetingId` ada di tabel `meetings`, cross-check pathname berprefix `recordings/{meetingId}/`, batasi `allowedContentTypes` ke `['audio/webm', 'audio/webm;codecs=opus', 'audio/*']` (wildcard untuk Safari yang merekam `audio/mp4`), sisipkan `meetingId` + `durationSeconds` ke `tokenPayload`.
- `onUploadCompleted`: buat row `recordings` dengan `meeting_id`, `blob_url`, `blob_pathname`, `mime_type`, `size_bytes`, dan `status` default `'uploaded'`. `duration_seconds` dikirim client (dihitung dari timer perekaman) lewat `clientPayload`.

Catatan penting:

- `access: 'private'` — file tidak bisa diakses publik; playback hanya lewat `GET /api/recordings/[id]/audio` yang men-stream file lewat `getRecording()` di server.
- Kegagalan jaringan saat upload ditangani retry dari sisi client: simpan `audioBlob` di state, tampilkan tombol "Unggah ulang" yang memanggil `upload()` lagi dengan pathname timestamp baru. Jangan buang blob dari memori sebelum upload dikonfirmasi sukses.
- `onUploadCompleted` dipanggil Vercel via webhook ke deployment — saat develop lokal perlu tunnel (mis. `vercel dev` dengan URL publik) agar callback sampai. Karena itu client SELALU memanggil konfirmasi eksplisit `POST /api/recordings/confirm` setelah `upload()` resolve (spesifikasi di 04-api-spec.md bagian 3.1b); route itu idempoten terhadap `blob_pathname` sehingga aman berdampingan dengan `onUploadCompleted` di production.

## 4. Transkripsi

Dijalankan oleh `POST /api/recordings/[id]/transcribe`. Backend dipilih `transcriptionBackend()` di `lib/ai.ts` menurut urutan: `TRANSCRIPTION_BACKEND` bila diisi eksplisit → `OPENAI_API_KEY` → `AI_GATEWAY_API_KEY` → **whisper lokal**. Jadi tanpa kunci apa pun, transkripsi tetap berjalan.

### 4a. Backend API (`openai` / `gateway`) — AI SDK v6

```ts
export const maxDuration = 300; // Fluid Compute; cukup untuk rekaman ~2 jam

import { experimental_transcribe as transcribe } from "ai";
import { openai } from "@ai-sdk/openai";
import { get } from "@vercel/blob";

// 1. Idempoten: 409 jika status sudah transcribing/transcribed
// 2. UPDATE recordings SET status = 'transcribing'
// 3. Ambil audio dari Blob private di server:
const blob = await get(recording.blob_pathname); // pakai BLOB_READ_WRITE_TOKEN
const audio = new Uint8Array(await blob.arrayBuffer());

const result = await transcribe({
  model: openai.transcription("whisper-1"), // OPENAI_API_KEY
  audio,
  providerOptions: { openai: { language: "id" } },
});

// 4. INSERT transcripts: text, segments (array {start, end, text} detik),
//    language 'id', model 'whisper-1', recording_id (UNIQUE)
// 5. UPDATE recordings SET status = 'transcribed'
```

Poin desain:

- **Bahasa**: `language: 'id'` — Whisper mendukung bahasa Indonesia dengan baik, termasuk kalimat campur Inggris yang lazim di meeting kerja. Default bahasa bisa diatur di `/settings`.
- **Idempoten**: route mengembalikan 409 bila status `transcribing` atau `transcribed`, sehingga klik ganda atau retry otomatis tidak menduplikasi kerja; kolom `recording_id` di `transcripts` juga `UNIQUE` sebagai pengaman terakhir.
- **Polling**: selama status `transcribing`, client memanggil `GET /api/recordings/[id]` tiap 3 detik untuk memperbarui UI; berhenti saat `transcribed` atau `failed`.
- **Durasi**: `maxDuration = 300` (5 menit wall time) cukup untuk transkripsi rekaman ~2 jam karena whisper-1 memproses jauh lebih cepat dari real time.
- **Opsi masa depan**: bila kelak butuh antrean (banyak rekaman beruntun), evaluasi Vercel Queues (beta) sebagai pengganti trigger langsung dari browser.

### 4b. Backend `local` — faster-whisper di mesin sendiri

Tanpa API, tanpa biaya per menit, dan audio tidak pernah meninggalkan mesin. `lib/transcribe-local.ts` menulis audio ke berkas sementara lalu menjalankan `scripts/transcribe_local.py` sebagai proses terpisah:

```bash
uv run --with faster-whisper python scripts/transcribe_local.py <audio> <bahasa>
```

Skrip mencetak satu objek JSON ke stdout (`text`, `language`, `duration`, `model`, `segments`); semua pesan lain diarahkan ke stderr agar stdout tetap bisa diparse. `uv` menyiapkan environment Python-nya sendiri, jadi tidak ada venv yang harus dikelola, dan `faster-whisper` membawa dekoder audionya sendiri sehingga `ffmpeg` sistem tidak diperlukan.

| Env | Default | Keterangan |
|---|---|---|
| `WHISPER_MODEL` | `small` | `tiny`/`base` lebih cepat dan kecil; `medium`/`large-v3` lebih akurat tapi berat |
| `WHISPER_COMPUTE_TYPE` | `int8` | Kuantisasi CPU; `float32` lebih akurat dan jauh lebih lambat |
| `WHISPER_TIMEOUT_MS` | `1800000` | Jaring pengaman 30 menit; proses dibunuh bila lewat |
| `UV_BIN` | `uv` | Path `uv` bila tidak ada di PATH |

Perbedaan penting dari backend API:

- **Tidak ada batas 25 MB.** `transcriptionMaxBytes()` mengembalikan `null` untuk backend lokal, jadi justru hanya jalur ini yang bisa mentranskripsi rekaman panjang.
- **Lebih lambat dari real time terbalik.** whisper-1 API memproses jauh lebih cepat dari durasi audio; model lokal di CPU tidak. Perkirakan beberapa menit untuk rekaman satu jam pada model `small`.
- **`maxDuration = 300` menjadi relevan** bila kelak di-deploy. Untuk pemakaian lokal `next dev` batas itu tidak berlaku.

## 5. Ringkasan & Action Items (AI)

Dipicu manual oleh pengguna dari tab Ringkasan lewat `POST /api/meetings/[id]/summarize`, memakai `generateObject` dengan model Claude Sonnet 5.

Backend dipilih `summaryBackend()` menurut urutan: `SUMMARY_BACKEND` bila diisi eksplisit → `ANTHROPIC_API_KEY` (`@ai-sdk/anthropic`, model `claude-sonnet-5`) → `AI_GATEWAY_API_KEY` (string model `anthropic/claude-sonnet-5`) → **Claude Code CLI**.

### 5b. Backend `claude-cli` — memakai langganan Claude Code

Memakai langganan Claude Code yang sudah dibayar, bukan API Anthropic yang ditagih terpisah. `lib/summarize-claude-cli.ts` menjalankan CLI dalam mode headless:

```bash
claude -p --output-format json --allowed-tools '' --strict-mcp-config --max-turns 1 --model claude-sonnet-5
```

Prompt dikirim lewat stdin, bukan argumen, karena transkrip panjang bisa melewati batas panjang argv. CLI dijalankan dengan cwd direktori sementara agar `CLAUDE.md` proyek tidak ikut termuat ke konteksnya, dan tanpa tool maupun MCP karena ini murni panggilan teks.

Keluarannya adalah amplop JSON milik CLI; isi jawabannya ada di field `result`. Karena teks bebas tidak dijamin berbentuk JSON murni, `extractJson()` mengambil objek JSON terluar (termasuk bila dibungkus pagar markdown), lalu divalidasi dengan `meetingSummaryAiSchema`. Bila validasi gagal, dilakukan **satu** percobaan ulang yang menyebutkan kesalahan validasinya — lebih murah daripada menggagalkan seluruh ringkasan karena satu field meleset.

Batasan yang harus disadari:

- Hanya jalan di mesin yang punya Claude Code terpasang **dan sudah login**. Tidak akan bekerja di deployment.
- Pemakaiannya terhitung ke kuota langganan Claude Code, bukan ke tagihan API.
- Keluarannya bukan structured output bertipe seperti `generateObject`, jadi validasi + retry di atas adalah bagian wajib dari jalur ini, bukan hiasan.

Bila salah satu backend dipilih eksplisit tetapi kuncinya kosong, panggilan gagal lebih awal dengan pesan yang menyebut variabel mana yang harus diisi — bukan error mentah dari SDK.

```ts
import { generateObject } from "ai";
import { z } from "zod";

const resultSchema = z.object({
  summary_md: z.string().describe("Ringkasan meeting dalam markdown, bahasa Indonesia"),
  decisions: z.array(z.string()).describe("Daftar keputusan yang disepakati"),
  action_items: z.array(
    z.object({
      description: z.string(),
      assignee: z.string().optional(),
      due_date: z.string().optional(), // ISO date bila disebut eksplisit
    })
  ),
});

const { object } = await generateObject({
  model: "anthropic/claude-sonnet-5",
  schema: resultSchema,
  prompt: buildPrompt(meeting, transcripts), // bahasa Indonesia
});
```

Prompt (bahasa Indonesia) menyertakan seluruh konteks meeting: `title`, `meeting_date`, `participants`, `agenda`, `notes_md`, dan teks transkrip dari semua rekaman meeting tersebut. Instruksi kunci: ringkas dalam markdown, ekstrak hanya keputusan yang benar-benar disepakati, action items harus punya deskripsi konkret, `assignee` hanya diisi bila nama disebut, `due_date` hanya bila tanggal disebut eksplisit.

Penyimpanan hasil:

| Bagian hasil | Tujuan | Cara tulis |
|---|---|---|
| `summary_md`, `decisions` | tabel `summaries` (kolom `summary_md`, `decisions`, `model`) | Upsert — `meeting_id` UNIQUE; generate ulang menimpa ringkasan lama |
| `action_items[]` | tabel `action_items` | Insert row baru dengan `source` = `'ai'`, `status` = `'open'` |

Setelah digenerate, semuanya bisa diedit manual: ringkasan dan decisions lewat Server Action `updateSummary`; action items lewat `createActionItem`, `updateActionItem`, `deleteActionItem` (F4). Item hasil edit/tambah manual memakai `source` = `'manual'`.

## 6. Penanganan Kegagalan

Setiap kegagalan transkripsi menset `recordings.status = 'failed'` dan menulis pesan yang bisa dibaca manusia ke `error_message`. UI menampilkan pesan itu beserta tombol **"Coba lagi"** yang me-reset status ke `uploaded` lalu memicu ulang `POST /api/recordings/[id]/transcribe`.

| Kasus | Gejala | Penanganan |
|---|---|---|
| File korup / bukan audio valid | whisper-1 menolak input | `failed` + pesan "File audio tidak valid"; sarankan rekam ulang |
| Timeout (rekaman terlalu panjang) | Function mencapai `maxDuration` 300 | `failed`; sarankan memecah rekaman ≤ 2 jam |
| `OPENAI_API_KEY` invalid | 401 dari provider | `failed` + pesan "Kunci API transkripsi tidak valid"; cek env di Vercel |
| Saldo/kuota provider habis | 429 / insufficient_quota | `failed` + pesan "Kuota provider habis"; isi ulang saldo lalu Coba lagi |
| Upload putus di tengah | `upload()` reject di client | Tidak ada row `recordings` dibuat; retry dari client (blob masih di memori) |
| `summarize` gagal | Error dari Gateway | Tidak menyentuh tabel apa pun (tulis `summaries` + `action_items` setelah hasil valid); tampilkan toast error, pengguna bisa klik ulang |

Logging: catat setiap transisi status dan error dengan `console.error` berisi `recordingId`, pathname, dan pesan asli provider — terbaca di Vercel Logs (Observability). Jangan pernah menulis isi kunci API ke log.

## 7. Perkiraan Biaya per Jam Audio

| Komponen | Tarif acuan | Biaya per 1 jam audio |
|---|---|---|
| Transkripsi whisper-1 | ~$0,006/menit | ~$0,36 |
| Ringkasan `anthropic/claude-sonnet-5` | per meeting: input ±15–25 ribu token (transkrip 1 jam) + output ±1–2 ribu token | ~$0,05–0,10 per generate |
| Vercel Blob (simpan ~60 MB/jam opus) | mengikuti kuota storage plan Vercel | praktis nol pada skala pribadi |
| **Total praktis** | | **~$0,40–0,50 per jam audio** |

Angka ringkasan adalah estimasi berdasarkan tarif publik saat dokumen ini ditulis; pantau realisasinya di dashboard AI Gateway (cost tracking per model).

Tips hemat:

- **Transkrip sekali, simpan selamanya** — route transcribe idempoten dan hasilnya permanen di `transcripts`; tidak pernah membayar transkripsi dua kali untuk rekaman yang sama.
- **Ringkas hanya saat diminta** — summarize dipicu klik pengguna, bukan otomatis; meeting yang tidak butuh ringkasan tidak menimbulkan biaya LLM.
- Generate ulang ringkasan menimpa yang lama (upsert), jadi lakukan hanya bila transkrip/catatan berubah signifikan.
