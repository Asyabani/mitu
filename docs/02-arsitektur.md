# Arsitektur Sistem Mitu

Dokumen ini menjelaskan arsitektur teknis Mitu: komponen utama, alur data, keputusan arsitektur (ADR mini), struktur folder yang direncanakan, serta aspek keamanan dan privasi. Detail skema database ada di [03-data-model.md](03-data-model.md); detail pipeline audio ada di [05-pipeline-audio.md](05-pipeline-audio.md).

## 1. Gambaran Umum Sistem

Mitu adalah aplikasi web pribadi untuk mencatat meeting kerja dalam dua bentuk: tulisan (catatan teks markdown) dan lisan (rekaman suara yang otomatis ditranskripsi lalu diringkas AI). Aplikasi dibangun sebagai satu proyek Next.js 16 (App Router) dengan TypeScript strict, Tailwind CSS v4, dan shadcn/ui, di-deploy ke Vercel. Semua data terstruktur (meeting, tag, transkrip, ringkasan, action items) disimpan di Neon Postgres melalui Drizzle ORM; file audio disimpan di Vercel Blob dengan akses private; pemrosesan AI (transkripsi whisper-1 dan ringkasan claude-sonnet-5) dilakukan lewat Vercel AI SDK v6.

Arsitekturnya sengaja monolitik dan serverless: tidak ada backend terpisah, tidak ada queue, tidak ada worker. Logika tulis CRUD berjalan sebagai Server Actions; operasi yang butuh endpoint HTTP eksplisit (upload Blob, transkripsi, polling status, streaming audio, ringkasan, pencarian) berjalan sebagai Route Handlers. Untuk MVP aplikasi bersifat single-user dan dilindungi Vercel Deployment Protection; auth multi-user dengan Clerk menyusul di Fase 5.

## 2. Diagram Arsitektur

```mermaid
flowchart TB
    subgraph browser["Browser (klien)"]
        ui["UI React + shadcn/ui<br/>(RSC hasil render + client components)"]
        rec["MediaRecorder<br/>audio/webm;codecs=opus"]
    end

    subgraph vercel["Vercel — Next.js 16 App Router"]
        rsc["React Server Components<br/>(halaman /, /meetings, /search, dst.)"]
        sa["Server Actions<br/>createMeeting, updateActionItem, dst."]
        rh["Route Handlers<br/>/api/recordings/*, /api/meetings/[id]/summarize, /api/search"]
    end

    subgraph data["Penyimpanan"]
        db[("Neon Postgres<br/>Drizzle ORM + neon-http")]
        blob[("Vercel Blob<br/>access: private")]
    end

    subgraph ai["Penyedia AI (Vercel AI SDK v6)"]
        whisper["whisper-1 via @ai-sdk/openai<br/>(experimental_transcribe)"]
        gateway["Vercel AI Gateway<br/>anthropic/claude-sonnet-5 (generateObject)"]
    end

    ui -->|"navigasi & form"| rsc
    ui -->|"mutasi CRUD"| sa
    ui -->|"fetch & polling"| rh
    rec -->|"client upload (@vercel/blob/client)"| blob
    rec -.->|"minta token via handleUploadUrl"| rh

    rsc --> db
    sa --> db
    rh --> db
    rh -->|"get() untuk stream audio"| blob
    rh -->|"transkripsi"| whisper
    rh -->|"ringkasan + action items"| gateway
```

Catatan penting pada diagram: file audio **tidak** melewati serverless function saat upload — browser mengunggah langsung ke Vercel Blob memakai token yang diterbitkan oleh `POST /api/recordings/upload` (pola client upload). Function hanya menyentuh audio saat transkripsi dan saat streaming playback.

## 3. Tanggung Jawab Komponen

| Komponen | Teknologi | Tanggung jawab |
|---|---|---|
| Frontend | React (RSC + client components), Tailwind CSS v4, shadcn/ui | Render halaman, form CRUD, perekaman audio via MediaRecorder, upload client-side ke Blob, polling status transkripsi tiap 3 detik, tampilan tab detail meeting (Catatan, Rekaman & Transkrip, Ringkasan, Action Items) |
| Server (Server Actions) | Next.js Server Actions + Zod | Mutasi data utama: `createMeeting`, `updateMeeting`, `deleteMeeting`, `addTag`, `removeTag`, `deleteTag`, `createActionItem`, `updateActionItem`, `deleteActionItem`, `updateSummary`; validasi input dengan Zod; revalidasi cache halaman |
| Server (Route Handlers) | Next.js Route Handlers | Penerbitan token client upload + callback `onUploadCompleted`, eksekusi transkripsi (`maxDuration = 300`), endpoint polling status, streaming audio private, generate ringkasan AI, endpoint pencarian |
| Database | Neon Postgres + Drizzle ORM (`drizzle-orm/neon-http`, driver `@neondatabase/serverless`) | Sumber kebenaran data terstruktur: `meetings`, `tags`, `meeting_tags`, `recordings`, `transcripts`, `summaries`, `action_items`; full-text search via kolom generated tsvector `search` + GIN index; migrasi dengan drizzle-kit |
| Object storage | Vercel Blob (`access: 'private'`) | Menyimpan file rekaman audio dengan konvensi pathname `recordings/{meetingId}/{timestamp}.webm`; hanya bisa diakses server (playback lewat `GET /api/recordings/[id]/audio`) |
| AI — transkripsi | Vercel AI SDK v6 `experimental_transcribe` + whisper-1 (`@ai-sdk/openai`, env `OPENAI_API_KEY`, language `'id'`) | Mengubah audio menjadi teks penuh + segmen bertimestamp; jika Vercel AI Gateway sudah mendukung transkripsi audio saat implementasi, dipindah ke Gateway agar satu kredensial |
| AI — ringkasan | Vercel AI SDK v6 `generateObject` via Vercel AI Gateway, model `"anthropic/claude-sonnet-5"` (env `AI_GATEWAY_API_KEY`) | Menghasilkan ringkasan markdown, daftar keputusan, dan action items terstruktur (divalidasi skema Zod) dari catatan + transkrip |

## 4. Alur Data Utama

### a. Mencatat meeting tulisan (F1)

1. Pengguna membuka `/meetings/new`, mengisi judul, tanggal, peserta, agenda, catatan markdown, dan tag.
2. Form memanggil Server Action `createMeeting`; input divalidasi Zod, lalu row `meetings` (dan relasi `meeting_tags` bila ada tag) ditulis ke Neon Postgres.
3. Cache halaman direvalidasi; pengguna diarahkan ke `/meetings/[id]`.

### b. Rekam → upload → transkripsi (F2, F3)

1. Di `/record` (atau tab Rekaman & Transkrip di `/meetings/[id]`), browser merekam dengan MediaRecorder (`audio/webm;codecs=opus`).
2. Browser mengunggah langsung ke Vercel Blob memakai fungsi `upload` dari `@vercel/blob/client` dengan `handleUploadUrl` menunjuk ke `POST /api/recordings/upload`; callback `onUploadCompleted` membuat row `recordings` berstatus `uploaded`.
3. Client memanggil `POST /api/recordings/[id]/transcribe`; status berubah `uploaded` → `transcribing` → `transcribed` (atau `failed`), dan row `transcripts` disimpan (teks penuh + `segments`).
4. Selama `transcribing`, client polling `GET /api/recordings/[id]` tiap 3 detik.

Detail langkah demi langkah (termasuk penanganan gagal dan idempotensi) ada di [05-pipeline-audio.md](05-pipeline-audio.md).

### c. Ringkasan AI (F4, F5)

1. Pengguna menekan tombol ringkas di tab Ringkasan; client memanggil `POST /api/meetings/[id]/summarize`.
2. Server mengambil catatan + transkrip meeting, memanggil `generateObject` via AI Gateway (`anthropic/claude-sonnet-5`), lalu meng-upsert row `summaries` (menimpa yang lama) dan membuat rows `action_items` dengan `source` = `ai`.
3. Hasil bisa diedit manual: ringkasan/keputusan lewat Server Action `updateSummary`, action items lewat `createActionItem` / `updateActionItem` / `deleteActionItem`.

### d. Pencarian (F6)

1. Halaman `/search` memanggil `GET /api/search?q=&tag=&from=&to=`.
2. Server menjalankan query full-text terhadap kolom tsvector `search` di `meetings` (title + notes_md) dan `transcripts` (text) dengan konfigurasi `'simple'`, ditambah `pg_trgm` + `ILIKE` untuk substring match, plus filter tag dan rentang tanggal.
3. Hasil gabungan dari kedua sumber ditampilkan dengan tautan ke `/meetings/[id]`.

## 5. Keputusan Arsitektur (ADR Mini)

### ADR-1 — Next.js App Router di Vercel

- **Konteks:** Aplikasi butuh UI interaktif, mutasi server-side, endpoint HTTP untuk upload/transkripsi, dan deployment sederhana untuk satu orang.
- **Keputusan:** Satu proyek Next.js 16 (App Router) di Vercel; RSC untuk render, Server Actions untuk CRUD, Route Handlers untuk upload/transkripsi/pencarian; Fluid Compute default; konfigurasi project via `vercel.ts` (`@vercel/config`).
- **Konsekuensi:** Satu codebase, satu deploy, tanpa server yang harus dirawat. Batasan durasi function diatasi dengan `export const maxDuration = 300` pada route transkripsi. Terikat pada platform Vercel — dapat diterima untuk aplikasi pribadi.

### ADR-2 — Neon Postgres + Drizzle ORM (bukan ORM/DB lain)

- **Konteks:** Data relasional (meeting ↔ tag ↔ rekaman ↔ transkrip ↔ action items) dengan kebutuhan full-text search; koneksi harus ramah serverless.
- **Keputusan:** Neon Postgres via Vercel Marketplace dengan driver `@neondatabase/serverless` dan `drizzle-orm/neon-http`; migrasi dengan drizzle-kit. Pola wajib: lazy initialization lewat fungsi `getDb()` biasa (bukan JavaScript Proxy) agar aman saat build time. Karena drizzle-kit/tsx tidak otomatis memuat `.env.local`, perintah migrasi memakai dotenv-cli: `npx dotenv -e .env.development.local -- npx drizzle-kit ...`.
- **Konsekuensi:** Postgres asli memberi tsvector + GIN + `pg_trgm` untuk F6 tanpa layanan search terpisah. Drizzle menghasilkan SQL eksplisit dan tipe TypeScript ketat. Koneksi HTTP per-query cocok untuk serverless, dengan trade-off tanpa transaksi interaktif multi-statement — cukup untuk pola akses Mitu.

### ADR-3 — Vercel Blob private + client upload

- **Konteks:** Rekaman meeting bisa berukuran puluhan MB; body request function terbatas, dan rekaman bersifat privat.
- **Keputusan:** Vercel Blob dengan `access: 'private'`. Upload dari browser via client upload (`@vercel/blob/client`, fungsi `upload` dengan `handleUploadUrl` ke `POST /api/recordings/upload`) sehingga file besar tidak melewati function. Playback lewat route server `GET /api/recordings/[id]/audio` yang stream dengan `get()`.
- **Konsekuensi:** Tidak ada batas ukuran body function saat upload; URL blob tidak bisa diakses publik. Trade-off: playback membebani function sebagai proxy stream — dapat diterima untuk single-user.

### ADR-4 — Transkripsi sinkron + polling status (bukan queue/websocket)

- **Konteks:** Transkripsi memakan waktu (bisa beberapa menit untuk rekaman panjang). Alternatifnya: job queue atau push realtime.
- **Keputusan:** Transkripsi dijalankan sinkron di dalam `POST /api/recordings/[id]/transcribe` dengan `maxDuration = 300`; route idempoten (409 jika status `transcribing`/`transcribed`). Progres dilacak lewat kolom `status` di `recordings`, client polling `GET /api/recordings/[id]` tiap 3 detik. Vercel Queues masih beta sehingga belum dipakai; bisa dipertimbangkan nanti jika rekaman melebihi batas 300 detik pemrosesan.
- **Konsekuensi:** Arsitektur paling sederhana yang mungkin: tanpa infra queue, tanpa websocket. Batasan: transkripsi harus selesai dalam 300 detik; kegagalan tercatat di `status` = `failed` + `error_message` dan bisa diulang.

### ADR-5 — Zod untuk validasi

- **Konteks:** Input masuk dari form (Server Actions), query string (`/api/search`), dan output LLM (`generateObject`) — semuanya perlu validasi runtime yang selaras dengan tipe TypeScript.
- **Keputusan:** Zod sebagai satu-satunya lapisan validasi, dipusatkan di `lib/validators.ts`; skema yang sama dipakai untuk Server Actions, Route Handlers, dan sebagai schema `generateObject`.
- **Konsekuensi:** Satu sumber kebenaran bentuk data dari form sampai output AI; error validasi konsisten. Output claude-sonnet-5 untuk ringkasan/action items terjamin bentuknya sebelum masuk DB.

### ADR-6 — Deployment Protection dulu, Clerk belakangan

- **Konteks:** MVP dipakai satu orang (pemilik); membangun auth penuh di awal memperlambat fitur inti.
- **Keputusan:** MVP dilindungi Vercel Deployment Protection (Vercel Authentication) tanpa kode auth sama sekali. Clerk auth multi-user masuk di Fase 5.
- **Konsekuensi:** Fase 0–4 fokus ke fitur; tidak ada tabel user, session, atau middleware auth yang harus dirombak di tengah jalan. Saat Fase 5, penambahan Clerk berarti menambah kepemilikan data per user — skema perlu migrasi (mis. kolom owner) yang disadari sejak awal.

## 6. Struktur Folder yang Direncanakan

```text
mitu/
├── app/
│   ├── layout.tsx                     # layout root (font, Tailwind, shell navigasi)
│   ├── page.tsx                       # /            — dashboard (F7)
│   ├── meetings/
│   │   ├── page.tsx                   # /meetings    — daftar meeting + filter
│   │   ├── new/
│   │   │   └── page.tsx               # /meetings/new — form meeting baru
│   │   └── [id]/
│   │       ├── page.tsx               # /meetings/[id] — detail meeting (tab)
│   │       └── edit/
│   │           └── page.tsx           # /meetings/[id]/edit — edit meeting
│   ├── record/
│   │   └── page.tsx                   # /record      — rekam cepat (meeting draft otomatis)
│   ├── search/
│   │   └── page.tsx                   # /search      — pencarian
│   ├── settings/
│   │   └── page.tsx                   # /settings    — pengaturan
│   ├── actions.ts                     # Server Actions (createMeeting, dst.)
│   └── api/
│       ├── recordings/
│       │   ├── upload/
│       │   │   └── route.ts           # POST /api/recordings/upload
│       │   └── [id]/
│       │       ├── route.ts           # GET  /api/recordings/[id] (polling status)
│       │       ├── transcribe/
│       │       │   └── route.ts       # POST /api/recordings/[id]/transcribe (maxDuration 300)
│       │       └── audio/
│       │           └── route.ts       # GET  /api/recordings/[id]/audio (stream Blob private)
│       ├── meetings/
│       │   └── [id]/
│       │       └── summarize/
│       │           └── route.ts       # POST /api/meetings/[id]/summarize
│       └── search/
│           └── route.ts               # GET  /api/search?q=&tag=&from=&to=
├── components/
│   ├── ui/                            # komponen shadcn/ui hasil generate
│   ├── meeting-form.tsx
│   ├── recorder.tsx                   # MediaRecorder + client upload + polling
│   ├── transcript-view.tsx
│   ├── summary-panel.tsx
│   └── action-items-list.tsx
├── db/
│   ├── schema.ts                      # skema Drizzle: meetings, tags, meeting_tags,
│   │                                  # recordings, transcripts, summaries, action_items
│   └── index.ts                       # getDb() — lazy initialization (fungsi biasa, bukan Proxy)
├── lib/
│   ├── ai.ts                          # experimental_transcribe (whisper-1) + generateObject (Gateway)
│   ├── blob.ts                        # helper Vercel Blob (get, konvensi pathname)
│   └── validators.ts                  # skema Zod bersama
├── drizzle/                           # file migrasi SQL hasil drizzle-kit
├── vercel.ts                          # konfigurasi project (@vercel/config)
├── drizzle.config.ts
├── package.json                       # pnpm, Node.js 24 LTS
└── tsconfig.json                      # TypeScript strict
```

## 7. Keamanan & Privasi

- **Audio selalu private.** Blob dibuat dengan `access: 'private'`; tidak ada URL publik. Playback hanya lewat `GET /api/recordings/[id]/audio`, yang membaca blob di server dengan `get()` dan men-stream ke browser.
- **Rahasia tidak di-commit.** Semua kredensial (`DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `AI_GATEWAY_API_KEY`, `OPENAI_API_KEY`) hidup sebagai env vars di Vercel dan ditarik lokal dengan `vercel env pull .env.development.local`; file `.env*` masuk `.gitignore`.
- **Akses aplikasi.** MVP dilindungi Vercel Deployment Protection (Vercel Authentication) di level platform — tidak ada halaman yang bisa diakses anonim. Fase 5 menggantinya dengan Clerk auth multi-user.
- **Data keluar hanya ke provider AI, saat diminta.** Audio dikirim ke whisper-1 hanya saat transkripsi; teks catatan/transkrip dikirim ke AI Gateway (claude-sonnet-5) hanya saat pengguna memicu ringkasan. Tidak ada telemetri konten lain.
- **Penghapusan bersih.** Semua tabel anak (`meeting_tags`, `recordings`, `transcripts`, `summaries`, `action_items`) memakai `ON DELETE CASCADE`, sehingga menghapus meeting lewat `deleteMeeting` ikut menghapus seluruh data turunannya; file audio di Blob dihapus oleh server pada alur yang sama memakai `blob_pathname` yang tersimpan di `recordings`.
