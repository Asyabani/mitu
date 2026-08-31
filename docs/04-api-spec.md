# Spesifikasi API — Mitu

Dokumen ini mendefinisikan seluruh permukaan API aplikasi Mitu: Server Actions untuk mutasi CRUD dan Route Handlers untuk upload, proses panjang, polling, streaming, dan pencarian. Skema tabel yang dirujuk di sini mengikuti [03-data-model.md](03-data-model.md); pemetaan fitur ke fase ada di [09-roadmap.md](09-roadmap.md).

## 1. Konvensi Umum

### 1.1 Server Action vs Route Handler

| Kebutuhan | Mekanisme | Alasan |
|---|---|---|
| Mutasi CRUD dari form/UI (meeting, tag, action item, edit ringkasan) | **Server Action** | Terikat form React, progressive enhancement, revalidasi cache bawaan Next.js |
| Upload file besar dari browser | **Route Handler** (`POST /api/recordings/upload`) | Protokol client upload `@vercel/blob/client` membutuhkan endpoint HTTP untuk token + callback |
| Proses panjang (transkripsi) | **Route Handler** (`maxDuration = 300`) | Butuh kontrol durasi eksekusi dan status HTTP idempoten |
| Polling status | **Route Handler** (GET) | Dipanggil berulang via `fetch` dari client, bukan aksi form |
| Streaming audio | **Route Handler** (GET) | Response biner beruntun, bukan JSON |
| Pencarian | **Route Handler** (GET) | Dipanggil dengan query string, hasil read-only |

### 1.2 Validasi

Semua input — payload Server Action, body JSON, maupun query string — divalidasi dengan **Zod** sebelum menyentuh database. Skema Zod didefinisikan sekali di `lib/validators.ts` dan dipakai bersama oleh Server Actions dan Route Handlers.

### 1.3 Format Error Seragam

Semua Route Handler mengembalikan error dengan bentuk JSON berikut (Server Actions memakai bentuk yang sama di dalam nilai kembalinya):

```json
{ "error": { "code": "NOT_FOUND", "message": "Recording tidak ditemukan" } }
```

Kode error yang dipakai:

| `code` | HTTP | Kondisi |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Input gagal validasi Zod (detail field di `message`) |
| `NOT_FOUND` | 404 | Row dengan id tersebut tidak ada |
| `CONFLICT` | 409 | Operasi bertabrakan dengan state saat ini (lihat tiap endpoint) |
| `INTERNAL_ERROR` | 500 | Kegagalan tak terduga (DB, Blob, provider AI) |

### 1.4 Autentikasi

MVP mengandalkan **Vercel Deployment Protection** (Vercel Authentication — login akun Vercel, gratis di semua plan) di level deployment — **tidak ada auth di level API**. Semua endpoint mengasumsikan pemanggilnya adalah pemilik aplikasi. Clerk auth multi-user menyusul di Fase 5 dan akan menambahkan pemeriksaan sesi di setiap Server Action dan Route Handler.

### 1.5 Nilai Kembali Server Action

Semua Server Action mengembalikan bentuk seragam:

```ts
type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };
```

## 2. Server Actions

Kesepuluh Server Action berikut didefinisikan di `app/actions.ts` dengan direktif `'use server'`. Field bertanda `?` bersifat opsional.

### 2.1 createMeeting

- **Tujuan:** membuat meeting baru (F1).
- **Input (Zod):**

| Field | Tipe | Aturan |
|---|---|---|
| `title` | `string` | `z.string().min(1).max(200)` |
| `meetingDate` | `string` | `z.string().datetime()` — ISO 8601, disimpan ke `meeting_date` |
| `location?` | `string` | `z.string().max(200).optional()` |
| `participants?` | `string[]` | `z.array(z.string().min(1)).default([])` |
| `agenda?` | `string` | `z.string().optional()` |
| `notesMd?` | `string` | `z.string().optional()` |
| `tagIds?` | `string[]` | `z.array(z.string().uuid()).default([])` |

- **Kembali:** `{ ok: true, data: { id: string } }` — id meeting baru.
- **Side effect:** insert `meetings` (+ rows `meeting_tags` bila `tagIds` terisi); `revalidatePath('/meetings')` dan `revalidatePath('/')`.

### 2.2 updateMeeting

- **Tujuan:** memperbarui field meeting.
- **Input (Zod):** `{ id: z.string().uuid() }` + semua field `createMeeting` dijadikan opsional (`.partial()`); minimal satu field perubahan.
- **Kembali:** `{ ok: true, data: { id } }`; `NOT_FOUND` bila id tidak ada.
- **Side effect:** update `meetings` + set `updated_at = now()`; `revalidatePath('/meetings')`, `revalidatePath('/meetings/[id]')`.

### 2.3 deleteMeeting

- **Tujuan:** menghapus meeting beserta seluruh turunannya.
- **Input (Zod):** `{ id: z.string().uuid() }`.
- **Kembali:** `{ ok: true, data: { id } }`.
- **Side effect:** delete row `meetings` — `ON DELETE CASCADE` ikut menghapus `meeting_tags`, `recordings`, `transcripts`, `summaries`, `action_items`; file audio di Blob dihapus dengan `del()` memakai `blob_pathname` seluruh rekaman meeting itu; `revalidatePath('/meetings')`, `revalidatePath('/')`.

### 2.4 addTag

- **Tujuan:** menempelkan tag ke meeting; membuat tag baru bila nama belum ada.
- **Input (Zod):** `{ meetingId: z.string().uuid(), name: z.string().min(1).max(50) }`.
- **Kembali:** `{ ok: true, data: { tagId: string } }`.
- **Side effect:** upsert `tags` berdasarkan `name` (UNIQUE), insert `meeting_tags` dengan `ON CONFLICT DO NOTHING`; `revalidatePath('/meetings/[id]')`, `revalidatePath('/settings')`.

### 2.5 removeTag

- **Tujuan:** melepas tag dari sebuah meeting.
- **Input (Zod):** `{ meetingId: z.string().uuid(), tagId: z.string().uuid() }`.
- **Kembali:** `{ ok: true, data: { tagId } }`.
- **Side effect:** delete row `meeting_tags`; row `tags` tetap ada (pembersihan tag yatim dilakukan di `/settings` via `deleteTag`); `revalidatePath('/meetings/[id]')`.

### 2.6 createActionItem

- **Tujuan:** menambah action item manual pada meeting (F5).
- **Input (Zod):**

| Field | Tipe | Aturan |
|---|---|---|
| `meetingId` | `string` | `z.string().uuid()` |
| `description` | `string` | `z.string().min(1)` |
| `assignee?` | `string` | `z.string().max(100).optional()` |
| `dueDate?` | `string` | `z.string().date()` — format `YYYY-MM-DD` |

- **Kembali:** `{ ok: true, data: { id } }`.
- **Side effect:** insert `action_items` dengan `status = 'open'` dan `source = 'manual'`; `revalidatePath('/meetings/[id]')`, `revalidatePath('/')`.

### 2.7 updateActionItem

- **Tujuan:** mengubah deskripsi/assignee/due date atau men-toggle status open ↔ done.
- **Input (Zod):** `{ id: z.string().uuid() }` + partial dari `{ description, assignee, dueDate, status: z.enum(['open', 'done']) }`.
- **Kembali:** `{ ok: true, data: { id } }`; `NOT_FOUND` bila id tidak ada.
- **Side effect:** update `action_items` + `updated_at = now()`; `revalidatePath('/meetings/[id]')`, `revalidatePath('/')`.

### 2.8 deleteActionItem

- **Tujuan:** menghapus satu action item.
- **Input (Zod):** `{ id: z.string().uuid() }`.
- **Kembali:** `{ ok: true, data: { id } }`.
- **Side effect:** delete row `action_items`; `revalidatePath('/meetings/[id]')`, `revalidatePath('/')`.

### 2.9 updateSummary

- **Tujuan:** mengedit manual ringkasan dan daftar keputusan hasil generate AI (F4).
- **Input (Zod):** `{ meetingId: z.string().uuid(), summaryMd: z.string().min(1), decisions: z.array(z.string()).default([]) }`.
- **Kembali:** `{ ok: true, data: { meetingId } }`; `NOT_FOUND` bila belum ada row `summaries` untuk meeting itu (ringkasan harus digenerate dulu via `POST /api/meetings/[id]/summarize`).
- **Side effect:** update `summaries` (`summary_md`, `decisions`, `updated_at = now()`); kolom `model` tidak diubah; `revalidatePath('/meetings/[id]')`.

### 2.10 deleteTag

- **Tujuan:** menghapus sebuah tag secara global — dipakai di `/settings` untuk membersihkan tag yatim atau tag salah buat.
- **Input (Zod):** `{ tagId: z.string().uuid() }`.
- **Kembali:** `{ ok: true, data: { tagId } }`; `NOT_FOUND` bila id tidak ada.
- **Side effect:** delete row `tags` — `ON DELETE CASCADE` ikut menghapus seluruh baris `meeting_tags` yang memakainya; `revalidatePath('/settings')`, `revalidatePath('/meetings')`.

## 3. Route Handlers

### 3.1 POST /api/recordings/upload

- **Tujuan:** endpoint tunggal untuk menyimpan file audio rekaman.
- **Driver penyimpanan:** dipilih otomatis oleh `storageDriver()` di `lib/storage.ts` — ada `BLOB_READ_WRITE_TOKEN` → `vercel-blob`, tanpa itu → `local`. `RECORDING_STORAGE` (`local` | `vercel-blob`) memaksa salah satunya. Kolom `blob_pathname` tetap menjadi kunci objek pada kedua driver, jadi tabel dan route tidak berubah; hanya isi endpoint ini, 3.2, dan 3.4 yang bercabang.

#### Driver `local` (dev / pemakaian pribadi tanpa akun Vercel)

- **Mekanisme:** audio dikirim langsung sebagai body request, di-stream ke disk di bawah `RECORDING_STORAGE_DIR` (default `.data/`). Tidak ada callback; client melanjutkan ke 3.1b seperti biasa.
- **Request:** `POST /api/recordings/upload?meetingId={uuid}`, header `Content-Type` berisi mime rekaman, body berisi byte audio mentah. Server yang menentukan pathname `recordings/{meetingId}/{timestamp}.{ext}` — client tidak boleh mengusulkannya.
- **Batas:** `Content-Length` dicek lebih dulu bila ada, tetapi batas sebenarnya ditegakkan saat streaming; berkas parsial dihapus bila batas terlampaui.
- **Response sukses:**

```json
{
  "url": "local:recordings/{meetingId}/{timestamp}.webm",
  "pathname": "recordings/{meetingId}/{timestamp}.webm",
  "size": 51205,
  "contentType": "audio/webm;codecs=opus"
}
```

`url` berprefix `local:` dan **bukan** URL yang bisa diambil browser — playback tetap lewat 3.4. Prefix itu hanya menandai driver asal baris.

- **Error tambahan:** `413 VALIDATION_ERROR` bila ukuran melewati batas, `415 VALIDATION_ERROR` bila `Content-Type` di luar daftar yang diizinkan.

#### Driver `vercel-blob` (produksi)

- **Mekanisme:** protokol client upload Vercel Blob — file audio pergi langsung dari browser ke Blob tanpa melewati function. Handler memanggil `handleUpload` dari `@vercel/blob/client` dan melayani dua jenis panggilan pada path yang sama:
  1. **Token generation** — browser (fungsi `upload` dengan `handleUploadUrl: '/api/recordings/upload'`) meminta token; server memvalidasi `clientPayload` dengan Zod (`meetingId` + `durationSeconds`), memastikan `meetingId` ada di tabel `meetings`, melakukan cross-check bahwa pathname berprefix `recordings/{meetingId}/`, membatasi `allowedContentTypes: ['audio/webm', 'audio/webm;codecs=opus', 'audio/*']` (wildcard menutup Safari yang merekam `audio/mp4`), dan menetapkan `access: 'private'` serta pathname `recordings/{meetingId}/{timestamp}.{ext}` (ekstensi mengikuti mime: webm/m4a/ogg).
  2. **Callback `onUploadCompleted`** — dipanggil Vercel setelah file mendarat di Blob; server membuat row `recordings` dengan `blob_url`, `blob_pathname`, `mime_type`, `size_bytes`, `duration_seconds` (dari `clientPayload`), dan `status = 'uploaded'`.
- **Request body:** dikelola protokol `@vercel/blob/client` (jangan dikonstruksi manual). `clientPayload` wajib lolos `z.object({ meetingId: z.string().uuid(), durationSeconds: z.number().int().positive().optional() })`.
- **Response sukses (token generation):**

```json
{
  "type": "blob.generate-client-token",
  "clientToken": "vercel_blob_client_..."
}
```

- **Error:**

| HTTP | `code` | Kondisi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `clientPayload` tanpa `meetingId` valid, pathname tidak berprefix `recordings/{meetingId}/`, atau content type di luar `allowedContentTypes` |
| 404 | `NOT_FOUND` | `meetingId` tidak ada di tabel `meetings` |
| 500 | `INTERNAL_ERROR` | Kegagalan `handleUpload` / insert `recordings` di `onUploadCompleted` |
| 503 | `BLOB_NOT_CONFIGURED` | Driver dipaksa ke `vercel-blob` tetapi `BLOB_READ_WRITE_TOKEN` kosong |

> Catatan: `onUploadCompleted` membutuhkan URL publik yang bisa dijangkau Vercel — saat `vercel dev` lokal, gunakan tunnel atau uji callback di deployment preview. Driver `local` tidak punya masalah ini karena tidak memakai callback.

### 3.1b POST /api/recordings/confirm

- **Tujuan:** konfirmasi eksplisit dari client setelah `upload()` resolve — fallback untuk lingkungan di mana callback `onUploadCompleted` tidak sampai (terutama pengembangan lokal). Idempoten terhadap `blob_pathname`: jika row `recordings` untuk pathname itu sudah dibuat `onUploadCompleted`, kembalikan row yang ada; jika belum, buat row baru berstatus `uploaded`.
- **Request body (Zod):** `{ meetingId: uuid, url: string, pathname: string, sizeBytes?: number, durationSeconds?: number (int positif), mimeType?: string }`; pathname wajib berprefix `recordings/{meetingId}/`. Idempotensi dijaga `UNIQUE(blob_pathname)` + `INSERT ... ON CONFLICT DO NOTHING` (race dengan `onUploadCompleted` aman).
- **Response sukses:**

```json
{
  "id": "5c9f...",
  "status": "uploaded"
}
```

- **Error:**

| HTTP | `code` | Kondisi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body tidak lolos skema, pathname tidak berprefix `recordings/{meetingId}/`, atau pathname di luar bentuk `recordings/{uuid}/{timestamp}.{ext}` |
| 404 | `NOT_FOUND` | `meetingId` tidak ada di tabel `meetings` |

> Cek prefix saja tidak cukup: `recordings/{meetingId}/../../etc/passwd` lolos prefix. Karena itu bentuk pathname divalidasi penuh di sini agar baris cacat tidak pernah masuk database, dan driver lokal memvalidasinya sekali lagi sebelum menyentuh filesystem.

### 3.2 POST /api/recordings/[id]/transcribe

- **Tujuan:** menjalankan transkripsi rekaman (F3) dengan `experimental_transcribe` (model `whisper-1` via `@ai-sdk/openai`, `language: 'id'`).
- **Konfigurasi:** `export const maxDuration = 300;` di file route.
- **Idempoten:** hanya boleh berjalan dari `status` `uploaded` atau `failed`. Bila `status` sudah `transcribing` atau `transcribed`, kembalikan **409** tanpa efek apa pun. Klaim status dilakukan **atomik** (satu `UPDATE ... WHERE status IN ('uploaded','failed') RETURNING`) sehingga dua request bersamaan tidak bisa sama-sama lolos; pengecualian: klaim `transcribing` yang **basi** (`transcribing_started_at` > 10 menit lalu — function mati tanpa sempat menulis status akhir) boleh direbut ulang.
- **Batas ukuran:** whisper-1 menolak berkas di atas **25 MB**. Dicek sebelum memanggil provider; bila terlampaui, `status = 'failed'` dengan pesan yang menyebut ukuran, batasnya, dan saran merekam dalam potongan lebih pendek. Rekamannya sendiri tetap tersimpan dan bisa diputar.
- **Kredensial:** `OPENAI_API_KEY` dipakai langsung bila ada; tanpa itu model dirutekan lewat AI Gateway (`AI_GATEWAY_API_KEY`). Bila keduanya kosong, gagal lebih awal dengan pesan yang menyebut variabel mana yang harus diisi.
- **Alur:** set `status = 'transcribing'` → ambil audio lewat `getRecording()` (driver aktif) → transkripsi → insert row `transcripts` (`text`, `segments` `[{start, end, text}]` dalam detik, `language`, `model`) → set `status = 'transcribed'`. Bila gagal: `status = 'failed'` + isi `error_message`.
- **Request:** tanpa body.
- **Response sukses (200):**

```json
{
  "recordingId": "0d1f3f0a-8c1e-4b0a-9f6c-2a7d4e5b6c7d",
  "status": "transcribed",
  "transcript": {
    "id": "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
    "language": "id",
    "model": "whisper-1",
    "textLength": 4231,
    "segmentCount": 87
  }
}
```

- **Error:**

| HTTP | `code` | Kondisi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `id` bukan UUID valid |
| 404 | `NOT_FOUND` | Recording tidak ada |
| 409 | `CONFLICT` | `status` saat ini `transcribing` atau `transcribed` |
| 500 | `INTERNAL_ERROR` | Provider transkripsi/Blob/DB gagal — `status` menjadi `failed`, `error_message` terisi |

### 3.3 GET /api/recordings/[id]

- **Tujuan:** payload status untuk polling — client mem-poll tiap **3 detik** selama `status = 'transcribing'`, berhenti saat `transcribed` atau `failed`.
- **Request:** tanpa body/query.
- **Response sukses (200):**

```json
{
  "id": "0d1f3f0a-8c1e-4b0a-9f6c-2a7d4e5b6c7d",
  "status": "transcribing",
  "errorMessage": null,
  "durationSeconds": 1830,
  "hasTranscript": false
}
```

> Payload sengaja minimal dan terkunci ke tipe `RecordingStatusPayload` di `hooks/use-recording-status.ts` — satu-satunya konsumen endpoint ini.

- **Error:**

| HTTP | `code` | Kondisi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `id` bukan UUID valid |
| 404 | `NOT_FOUND` | Recording tidak ada |
| 500 | `INTERNAL_ERROR` | Query DB gagal |

### 3.4 GET /api/recordings/[id]/audio

- **Tujuan:** playback audio dari penyimpanan **private** — berkasnya tidak pernah bisa diakses browser langsung, jadi server men-stream lewat route ini (`src` elemen `<audio>` menunjuk ke sini). Berlaku untuk kedua driver.
- **Mekanisme:** server mengambil file dengan `getRecording()` dari `lib/storage.ts` memakai `blob_pathname`, lalu meneruskan body stream ke response dengan header `Content-Type: audio/webm` (dari `mime_type`) dan `Content-Length`.
- **Header Range:** bila request membawa `Range` dan ukuran diketahui, jawab `206 Partial Content` dengan `Content-Range` dan `Accept-Ranges: bytes` agar seek pada player berfungsi; bila tidak, jawab `200` dengan stream penuh.
- **Response sukses:** `200` (atau `206`) dengan body biner `audio/webm` — bukan JSON.
- **Error:**

| HTTP | `code` | Kondisi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `id` bukan UUID valid |
| 404 | `NOT_FOUND` | Recording tidak ada, berkas sudah tidak ada di penyimpanan, atau `blob_pathname` di database cacat |
| 500 | `INTERNAL_ERROR` | Pengambilan gagal karena alasan lain |

### 3.5 POST /api/meetings/[id]/summarize

- **Tujuan:** generate ringkasan AI (F4) — `generateObject` via Vercel AI Gateway, model `"anthropic/claude-sonnet-5"` — dari transkrip dan/atau `notes_md` meeting.
- **Perilaku:**
  - **Upsert `summaries`:** satu meeting satu ringkasan (`meeting_id` UNIQUE); generate ulang **menimpa** `summary_md`, `decisions`, `model`, `updated_at` yang lama.
  - **Insert `action_items`:** setiap action item hasil ekstraksi menjadi row baru dengan `source = 'ai'` dan `status = 'open'`. Rows lama ber-`source = 'ai'` untuk meeting itu dihapus dulu agar tidak duplikat; rows `source = 'manual'` tidak disentuh.
- **Request:** tanpa body — sumber konten diambil dari DB (`transcripts.text` dari semua rekaman meeting + `meetings.notes_md`).
- **Response sukses (200):**

```json
{
  "meetingId": "9e8d7c6b-5a4f-4e3d-2c1b-0a9f8e7d6c5b",
  "summary": {
    "summaryMd": "## Ringkasan\n\nMeeting membahas rencana rilis...",
    "decisions": ["Rilis v2 dijadwalkan 1 September", "Anggaran iklan dinaikkan 20%"],
    "model": "anthropic/claude-sonnet-5"
  },
  "actionItems": [
    {
      "id": "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f",
      "description": "Siapkan draft rilis catatan v2",
      "assignee": "Egi",
      "dueDate": "2026-08-28",
      "status": "open",
      "source": "ai"
    }
  ]
}
```

- **Error:**

| HTTP | `code` | Kondisi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `id` bukan UUID valid |
| 404 | `NOT_FOUND` | Meeting tidak ada |
| 409 | `CONFLICT` | Meeting belum punya transkrip **maupun** `notes_md` — tidak ada bahan untuk diringkas |
| 500 | `INTERNAL_ERROR` | Panggilan AI Gateway / penulisan DB gagal |

### 3.6 GET /api/search

- **Tujuan:** pencarian full-text gabungan (F6) atas `meetings` (kolom generated tsvector `search` dari `title` + `notes_md`) dan `transcripts` (tsvector `search` dari `text`), konfigurasi `'simple'`, dilengkapi `pg_trgm` + `ILIKE` untuk substring match.
- **Query parameters:**

| Param | Tipe | Aturan Zod | Keterangan |
|---|---|---|---|
| `q` | `string` | `z.string().min(2)` | Kata kunci (wajib) |
| `tag` | `string` | `z.string().optional()` | Nama tag persis; filter via `meeting_tags` |
| `from` | `string` | `z.string().date().optional()` | `meeting_date >= from` (`YYYY-MM-DD`) |
| `to` | `string` | `z.string().date().optional()` | `meeting_date <= to` (`YYYY-MM-DD`) |

- **Contoh:** `GET /api/search?q=anggaran&tag=marketing&from=2026-08-01&to=2026-08-31`
- **Response sukses (200)** — array hasil terurut skor menurun; `type` menandai asal hasil, `snippet` dari `ts_headline`, `rank` dari `ts_rank` (bentuk item = `SearchResultItem` di `lib/search.ts`):

```json
{
  "query": "anggaran",
  "results": [
    {
      "type": "meeting",
      "meetingId": "9e8d7c6b-5a4f-4e3d-2c1b-0a9f8e7d6c5b",
      "title": "Sync Mingguan Marketing",
      "meetingDate": "2026-08-18T02:00:00.000Z",
      "snippet": "...kenaikan <b>anggaran</b> iklan untuk kuartal depan...",
      "rank": 0.6079
    },
    {
      "type": "transcript",
      "meetingId": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      "title": "Rekaman 2026-08-12",
      "meetingDate": "2026-08-12T07:00:00.000Z",
      "snippet": "...kita sepakat <b>anggaran</b> tim dinaikkan mulai bulan depan...",
      "rank": 0.3041
    }
  ]
}
```

- **Error:**

| HTTP | `code` | Kondisi |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `q` kosong/terlalu pendek, atau `from`/`to` bukan tanggal valid |
| 500 | `INTERNAL_ERROR` | Query DB gagal |

## 4. Lifecycle recordings.status

Nilai valid `recordings.status`: `uploaded | transcribing | transcribed | failed`. Transisi hanya terjadi lewat endpoint di atas:

```mermaid
stateDiagram-v2
    [*] --> uploaded : onUploadCompleted (POST /api/recordings/upload)
    uploaded --> transcribing : POST /api/recordings/[id]/transcribe
    transcribing --> transcribed : transkripsi sukses (insert row transcripts)
    transcribing --> failed : transkripsi gagal (isi error_message)
    failed --> transcribing : retry POST /api/recordings/[id]/transcribe
    transcribed --> [*]
    note right of transcribing
        Client polling GET /api/recordings/[id]
        tiap 3 detik selama status ini
    end note
    note right of transcribed
        Status terminal.
        POST transcribe berikutnya = 409 CONFLICT
    end note
```

## 5. Catatan Versi

API ini **internal** — satu-satunya klien adalah UI Mitu sendiri dalam repo yang sama, sehingga:

- Tidak ada versioning path (`/api/v1/...`) maupun jaminan kompatibilitas mundur; **breaking change diperbolehkan** selama UI dan API diubah dalam commit yang sama.
- Tidak ada dokumentasi OpenAPI publik; dokumen ini plus skema Zod di `lib/validators.ts` adalah kontraknya.
- Saat Fase 5 (Clerk auth multi-user) tiba, setiap Server Action dan Route Handler wajib menambahkan pemeriksaan sesi + scoping data per user; perubahan itu boleh mengubah bentuk response tanpa periode deprekasi.
