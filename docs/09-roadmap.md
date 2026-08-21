# Roadmap Pengembangan Mitu

Dokumen ini memetakan urutan pengerjaan Mitu dari repo kosong sampai aplikasi matang, dibagi menjadi enam fase (Fase 0 s.d. Fase 5). Referensi teknis tiap fase menunjuk ke dokumen lain di folder `docs/`.

## 1. Prinsip Pengerjaan

1. **Iteratif dan selalu bisa dipakai.** Setiap fase menghasilkan aplikasi yang berfungsi utuh untuk scope-nya — bukan tumpukan kode setengah jadi. Setelah Fase 1 selesai, Mitu sudah berguna untuk mencatat meeting tulisan meski fitur audio belum ada.
2. **Selesai = ter-deploy ke production.** Sebuah fase dianggap selesai hanya jika perubahannya sudah live di deployment production Vercel dan definition of done-nya terpenuhi di sana, bukan hanya di `localhost`.
3. **Urutan fase mengikuti dependensi teknis.** Skema DB (Fase 1) mendahului pipeline audio (Fase 2); transkrip (Fase 2) mendahului ringkasan AI (Fase 3); konten (Fase 1–3) mendahului pencarian (Fase 4).
4. **Fitur berisiko dipecah kecil.** Fitur audio — yang paling kompleks — sengaja dipecah menjadi dua fase (rekam+transkripsi di Fase 2, kecerdasan AI di Fase 3) agar tiap langkah bisa diverifikasi terpisah.
5. **Single-user dulu.** Sampai Fase 4, proteksi cukup Vercel Deployment Protection (Vercel Authentication). Clerk auth multi-user baru masuk di Fase 5.

## 2. Ringkasan Semua Fase

| Fase | Nama | Tujuan | Fitur | Hasil akhir yang bisa didemokan |
|---|---|---|---|---|
| 0 | Fondasi | Repo, scaffold, integrasi layanan, deploy pertama | — | Halaman Next.js default live di URL production Vercel, terhubung Neon + Blob + kunci AI |
| 1 | Catatan tulisan (MVP) | Skema DB + CRUD meeting tulisan | F1 | Buat/lihat/edit/hapus meeting dengan judul, tanggal, peserta, agenda, catatan markdown, tag |
| 2 | Rekaman & transkripsi | Rekam audio di browser, upload ke Blob, transkripsi otomatis | F2, F3 | Rekam suara di `/record`, playback, transkrip penuh + segmen bertimestamp muncul di detail meeting |
| 3 | Kecerdasan | Ringkasan AI + action items tracker | F4, F5 | Klik "Ringkas" → ringkasan markdown, keputusan, dan action items ter-generate; tracker lintas meeting open/done |
| 4 | Temu-balik | Pencarian full-text + dashboard | F6, F7 | Cari kata dari judul/catatan/transkrip dengan filter tanggal & tag; dashboard di `/` menampilkan ringkasan aktivitas |
| 5 | Pematangan | Export, auth multi-user, PWA | F8 | Export Markdown/PDF, login Clerk multi-user, aplikasi installable sebagai PWA |

## 3. Detail per Fase

### Fase 0 — Fondasi

**Scope:** menyiapkan repo, project Vercel, dan semua integrasi eksternal sehingga fase berikutnya tinggal menulis fitur. Langkah rinci ada di [07-setup-development.md](07-setup-development.md).

**Dependensi:** tidak ada (titik awal).

**Tugas utama:**

- [ ] `git init` di `/home/egdev/Asyabani/mitu` (dokumentasi yang sudah ada ikut di-commit)
- [ ] Scaffold Next.js 16 (App Router) + TypeScript strict + Tailwind CSS v4 dengan pnpm; inisialisasi shadcn/ui
- [ ] Tambahkan `vercel.ts` (@vercel/config) sebagai konfigurasi project
- [ ] `vercel link` ke project baru; aktifkan Vercel Deployment Protection dengan mode Vercel Authentication (gratis di semua plan; Password Protection tidak dipakai karena butuh plan Pro + add-on)
- [ ] Pasang integrasi Neon Postgres via Vercel Marketplace (menyediakan `DATABASE_URL`)
- [ ] Buat Vercel Blob store (menyediakan `BLOB_READ_WRITE_TOKEN`)
- [ ] Buat `AI_GATEWAY_API_KEY` di dashboard Vercel AI Gateway dan set `OPENAI_API_KEY` di env project
- [ ] `vercel env pull .env.development.local` dan pastikan keempat env var terisi
- [ ] Deploy pertama ke production

**Definition of done:**

- URL production Vercel bisa dibuka dan meminta login akun Vercel (Deployment Protection mode Vercel Authentication aktif).
- `vercel env pull .env.development.local` menghasilkan file berisi `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `AI_GATEWAY_API_KEY`, `OPENAI_API_KEY`.
- `pnpm build` lulus lokal tanpa error TypeScript.

### Fase 1 — Catatan tulisan (MVP)

**Scope:** skema database lengkap + migrasi, lalu CRUD meeting tulisan (F1) dengan empat halaman meeting. Skema mengikuti [03-data-model.md](03-data-model.md) persis — termasuk tabel yang baru dipakai fase berikutnya (`recordings`, `transcripts`, `summaries`, `action_items`), agar migrasi tidak perlu dicicil.

**Dependensi:** Fase 0 (repo ter-deploy, `DATABASE_URL` tersedia).

**Tugas utama:**

- [ ] Definisikan skema Drizzle untuk `meetings`, `tags`, `meeting_tags`, `recordings`, `transcripts`, `summaries`, `action_items` sesuai 03-data-model.md
- [ ] Implementasi `getDb()` lazy initialization biasa (fungsi, bukan Proxy) dengan `@neondatabase/serverless` + `drizzle-orm/neon-http`
- [ ] Jalankan migrasi dengan drizzle-kit via dotenv-cli: `npx dotenv -e .env.development.local -- npx drizzle-kit migrate` (drizzle-kit tidak memuat `.env.local` otomatis)
- [ ] Tambahkan kolom generated tsvector `search` (konfigurasi `'simple'`) + GIN index di `meetings` dan `transcripts`, serta ekstensi `pg_trgm`, lewat migrasi SQL
- [ ] Server Actions: `createMeeting`, `updateMeeting`, `deleteMeeting`, `addTag`, `removeTag`, `deleteTag` — semua input divalidasi Zod
- [ ] Halaman `/meetings` (daftar + filter), `/meetings/new`, `/meetings/[id]` (detail dengan tab Catatan | Rekaman & Transkrip | Ringkasan | Action Items — tab selain Catatan boleh berupa keadaan kosong), `/meetings/[id]/edit`
- [ ] Halaman `/settings` bagian kelola tag (tambah/hapus tag)

**Definition of done:**

- Di production: bisa membuat meeting dengan judul, tanggal, peserta, agenda, catatan markdown, dan tag; mengeditnya; menghapusnya; daftar di `/meetings` ter-update.
- `participants` tersimpan sebagai array JSON string; catatan markdown ter-render di tab Catatan.
- Menghapus meeting ikut menghapus baris `meeting_tags` terkait (ON DELETE CASCADE terverifikasi).
- Semua tabel dari 03-data-model.md sudah ada di Neon (dicek via drizzle-kit atau SQL editor Neon).

### Fase 2 — Rekaman & transkripsi

**Scope:** halaman `/record` + pipeline upload Blob dan transkripsi (F2, F3). Alur lengkap ada di [05-pipeline-audio.md](05-pipeline-audio.md).

**Dependensi:** Fase 1 (tabel `recordings` dan `transcripts` sudah ada; meeting bisa dibuat untuk menampung rekaman).

**Tugas utama:**

- [ ] Komponen perekam MediaRecorder (`audio/webm;codecs=opus`) dengan indikator durasi dan tombol stop
- [ ] Halaman `/record` — otomatis membuat meeting draft berjudul "Rekaman \<tanggal\>" lalu merekam
- [ ] Route `POST /api/recordings/upload` — `handleUpload` dari `@vercel/blob/client` untuk token client upload; `onUploadCompleted` membuat row `recordings` berstatus `uploaded`; pathname `recordings/{meetingId}/{timestamp}.webm`; Blob `access: 'private'`
- [ ] Client upload dari browser memakai fungsi `upload` dengan `handleUploadUrl` (file besar tidak melewati function)
- [ ] Route `POST /api/recordings/[id]/transcribe` — `export const maxDuration = 300`; idempoten (409 jika status `transcribing`/`transcribed`); transisi status `uploaded -> transcribing -> transcribed | failed` dengan `error_message` saat gagal; transkripsi via `experimental_transcribe` (Vercel AI SDK v6) model `whisper-1` `@ai-sdk/openai`, `language 'id'`; simpan row `transcripts` (text penuh + `segments` `{start, end, text}` dalam detik)
- [ ] Route `GET /api/recordings/[id]` — status untuk polling client (tiap 3 detik selama `transcribing`)
- [ ] Route `GET /api/recordings/[id]/audio` — stream audio dari Blob private via `get()` dari `@vercel/blob` untuk playback
- [ ] Tab "Rekaman & Transkrip" di `/meetings/[id]`: daftar rekaman, player audio, teks transkrip dengan segmen bertimestamp
- [ ] Opsi bahasa transkripsi default di `/settings`

**Definition of done:**

- Di production: rekam suara 1–2 menit di `/record`, file muncul di Blob dengan pathname sesuai konvensi, row `recordings` berstatus `uploaded` tercipta otomatis.
- Memicu transkripsi mengubah status ke `transcribing` lalu `transcribed`; UI polling menunjukkan progres tanpa reload manual.
- Transkrip Bahasa Indonesia tampil lengkap dengan segmen bertimestamp; audio bisa diputar dari tab Rekaman & Transkrip.
- Memanggil transcribe dua kali pada rekaman yang sama mengembalikan 409 pada panggilan kedua.
- Kegagalan (mis. `OPENAI_API_KEY` salah) menghasilkan status `failed` dengan `error_message` terisi, bukan hang.

### Fase 3 — Kecerdasan

**Scope:** ringkasan AI + ekstraksi action items (F4) dan tracker action items lintas meeting (F5). Detail prompt dan skema output ada di [05-pipeline-audio.md](05-pipeline-audio.md).

**Dependensi:** Fase 2 (transkrip tersedia sebagai bahan ringkasan; tabel `summaries` dan `action_items` sudah ada sejak Fase 1).

**Tugas utama:**

- [ ] Route `POST /api/meetings/[id]/summarize` — `generateObject` via Vercel AI Gateway, model `"anthropic/claude-sonnet-5"` (env `AI_GATEWAY_API_KEY`); output: `summary_md`, `decisions` (array string), daftar action items
- [ ] Upsert `summaries` (satu per meeting — kolom `meeting_id` UNIQUE); menimpa ringkasan lama untuk meeting itu
- [ ] Insert rows `action_items` hasil AI dengan `source` `'ai'`, `status` default `'open'`
- [ ] Server Action `updateSummary` — edit manual ringkasan dan decisions setelah digenerate
- [ ] Server Actions `createActionItem`, `updateActionItem`, `deleteActionItem` — kelola action items manual (`source` `'manual'`) maupun hasil AI: deskripsi, `assignee`, `due_date`, toggle `open`/`done`
- [ ] Tab "Ringkasan" dan "Action Items" di `/meetings/[id]` berfungsi penuh
- [ ] Daftar action items lintas meeting (dipakai penuh di dashboard Fase 4) dengan filter status `open`/`done`

**Definition of done:**

- Di production: dari meeting yang punya transkrip, satu klik menghasilkan ringkasan markdown, daftar keputusan, dan action items dengan `assignee`/`due_date` bila tersebut di transkrip.
- Menjalankan summarize ulang menimpa ringkasan lama (tetap satu row `summaries` per meeting), bukan menduplikasi.
- Ringkasan, decisions, dan setiap action item bisa diedit manual; perubahan tersimpan.
- Action item bisa ditandai `done` dan dikembalikan ke `open`; nilai `source` membedakan item `manual` dan `ai`.
- Meeting tanpa transkrip tetap bisa diringkas dari `notes_md` bila ada isinya.

### Fase 4 — Temu-balik

**Scope:** pencarian full-text (F6) dan dashboard (F7). Kontrak endpoint search ada di [04-api-spec.md](04-api-spec.md) bagian search.

**Dependensi:** Fase 1–3 (ada konten meetings, transcripts, dan action items untuk dicari dan dirangkum; kolom `search` + GIN index sudah dibuat sejak Fase 1).

**Tugas utama:**

- [ ] Route `GET /api/search?q=&tag=&from=&to=` — query tsvector kolom `search` (konfigurasi `'simple'`) di `meetings` dan `transcripts`, pelengkap `pg_trgm` + ILIKE untuk substring match; hasil gabungan dari kedua sumber
- [ ] Filter tanggal (`from`/`to` terhadap `meeting_date`) dan filter `tag`
- [ ] Halaman `/search` — input query, filter, hasil dengan cuplikan (highlight kata yang cocok) dan link ke `/meetings/[id]`
- [ ] Dashboard `/` — meeting terbaru, daftar action items `open` lintas meeting, statistik ringan (jumlah meeting, jumlah rekaman, action items open vs done)
- [ ] Filter di `/meetings` (tanggal dan tag) memakai logika query yang sama

**Definition of done:**

- Di production: mencari kata yang hanya muncul di transkrip (bukan di judul/catatan) tetap menemukan meeting-nya; begitu pula kata yang hanya ada di `notes_md`.
- Kombinasi `q` + `tag` + `from`/`to` mempersempit hasil dengan benar; parameter kosong berarti tanpa filter itu.
- Substring parsial (mis. "transkr") tetap menemukan hasil lewat jalur pg_trgm/ILIKE.
- Dashboard `/` memuat dalam satu layar: meeting terbaru, action items `open`, dan statistik — tanpa query N+1 yang terasa lambat.

### Fase 5 — Pematangan

**Scope:** export, auth multi-user, dan PWA polish (F8). Fase ini mengubah Mitu dari alat pribadi menjadi aplikasi yang bisa dipakai lebih dari satu orang.

**Dependensi:** Fase 1–4 (semua fitur inti stabil di production; export dan auth menyentuh hampir semua entitas).

**Tugas utama:**

- [ ] Export per meeting ke Markdown (judul, metadata, catatan, transkrip, ringkasan, action items dalam satu file `.md`)
- [ ] Export per meeting ke PDF dari konten yang sama
- [ ] Integrasi Clerk: sign-in/sign-up, proteksi semua halaman dan route API, kolom kepemilikan data per user + migrasi data single-user yang ada
- [ ] Nonaktifkan Vercel Deployment Protection setelah Clerk aktif (digantikan auth aplikasi)
- [ ] PWA polish: manifest, ikon, installable di mobile/desktop
- [ ] Review aksesibilitas dan tampilan mobile untuk semua halaman

**Definition of done:**

- Di production: tombol export menghasilkan file Markdown dan PDF yang isinya lengkap dan terbaca.
- Pengguna kedua bisa mendaftar via Clerk dan hanya melihat data miliknya sendiri; pengguna tanpa login tidak bisa mengakses data apa pun.
- Aplikasi bisa di-install sebagai PWA dari browser dan terbuka dengan ikon serta nama "Mitu".

## 4. Backlog (tidak dijadwalkan)

Ide berikut sengaja di luar Fase 0–5. Baru dipertimbangkan setelah Fase 5 selesai, dan tidak boleh menyela fase berjalan:

| Ide | Catatan singkat |
|---|---|
| Speaker diarization | Memisahkan transkrip per pembicara; menunggu dukungan model/API yang matang |
| Integrasi kalender (Google Calendar) | Auto-buat meeting dari event kalender |
| Export ke Notion | Kirim ringkasan + action items ke halaman Notion |
| Share link read-only per meeting | Bagikan satu meeting tanpa akun |
| PWA offline recording | Rekam saat offline, upload otomatis saat online kembali |
| Cron pengingat action items jatuh tempo | Notifikasi untuk action items `open` yang mendekati `due_date` |
| Aplikasi mobile | Aplikasi native/wrapper setelah PWA terbukti kurang |

## 5. Risiko Jadwal & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Fitur audio paling kompleks (MediaRecorder, client upload Blob, transkripsi long-running) | Fase molor, debugging lintas komponen | Dipecah menjadi 2 fase: Fase 2 hanya rekam+upload+transkripsi, Fase 3 baru kecerdasan AI — tiap langkah diverifikasi terpisah di production |
| Ketergantungan API eksternal (OpenAI whisper-1, AI Gateway) — outage, rate limit, perubahan API | Transkripsi/ringkasan gagal | Status `failed` + `error_message` + tombol coba ulang; fallback manual: transkrip dan ringkasan selalu bisa ditulis/diedit tangan, action items bisa dibuat via `createActionItem` tanpa AI |
| Transkripsi melebihi batas durasi function | Rekaman panjang gagal ditranskripsi | `maxDuration = 300` di route transcribe (Fluid Compute); jika masih kurang, batasi durasi rekaman per file di UI dan pecah rekaman panjang |
| Migrasi skema salah arah di tengah jalan | Rework Fase 2–4 | Seluruh skema (termasuk tabel audio/AI) dibuat final sejak Fase 1 mengikuti 03-data-model.md |
| AI Gateway belum mendukung transkripsi audio | Dua kredensial harus dirawat (`OPENAI_API_KEY` + `AI_GATEWAY_API_KEY`) | Jalan dengan `OPENAI_API_KEY` dulu; migrasi ke Gateway (satu kredensial) begitu transkripsi didukung — perubahan terisolasi di route transcribe |
| Migrasi single-user ke multi-user (Fase 5) menyentuh semua tabel | Regresi luas | Tunda penambahan kolom kepemilikan sampai Fase 5; uji migrasi di preview deployment sebelum production |
