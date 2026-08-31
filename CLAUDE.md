# Mitu

Aplikasi web pribadi untuk mencatat meeting kerja: catatan tulisan (markdown) dan rekaman suara yang otomatis ditranskripsi lalu diringkas AI.

**Status saat ini: Fase 1–4 sudah diimplementasi** (semua halaman, Server Actions, dan Route Handlers ada dan hijau di `typecheck`/`lint`/`build`). Sebelum menulis kode, baca dokumen desain di `docs/` — semua keputusan produk dan teknis sudah final di sana.

**Mitu bisa jalan penuh tanpa Vercel.** Tim Vercel milik pemilik proyek berstatus `blocked` sejak 21 Agustus 2023, sehingga semua pembuatan resource (project maupun Blob store) gagal 402 — jadi jalur non-Vercel bukan sekadar fallback, itu jalur utama saat ini:

```bash
pnpm db:up && pnpm db:migrate && pnpm dev
```

Yang **wajib** hanya `DATABASE_URL` (Postgres Docker). Tanpa kunci AI apa pun, rekaman disimpan ke disk lokal, transkripsi memakai whisper lokal (`uv` + faster-whisper), dan ringkasan memakai Claude Code CLI yang sudah login. Kunci API hanya mempercepat, bukan syarat.

Catatan yang mudah salah: **langganan Claude Max/Pro bukan akses API** — `ANTHROPIC_API_KEY` ditagih terpisah. Dan Claude tidak bisa memproses audio sama sekali, jadi transkripsi selalu butuh whisper, lokal atau API.

## Peta dokumentasi

| Dokumen | Isi |
|---|---|
| `docs/01-prd.md` | Kebutuhan produk, user stories + acceptance criteria, prioritas |
| `docs/02-arsitektur.md` | Arsitektur sistem, ADR, struktur folder yang direncanakan |
| `docs/03-data-model.md` | Skema Postgres/Drizzle final (nama tabel & kolom WAJIB diikuti persis) |
| `docs/04-api-spec.md` | Server Actions + Route Handlers final (nama & path WAJIB diikuti persis) |
| `docs/05-pipeline-audio.md` | Pipeline rekam → upload Blob → transkripsi → ringkasan AI |
| `docs/06-ui-ux.md` | Spesifikasi halaman, komponen, interaksi, copywriting |
| `docs/07-setup-development.md` | Setup dev dari nol (scaffold, integrasi, env, migrasi) |
| `docs/08-deployment.md` | Deploy ke Vercel, env per environment, proteksi, rollback |
| `docs/09-roadmap.md` | Fase 0–5 dengan checklist tugas & definition of done |

## Keputusan kunci (ringkas)

- Next.js 16 App Router + TypeScript strict + Tailwind v4 + shadcn/ui; package manager **pnpm**.
- DB: Neon Postgres (Vercel Marketplace) + Drizzle ORM; koneksi via `getDb()` lazy biasa (fungsi, **bukan** Proxy); migrasi drizzle-kit dijalankan lewat dotenv-cli (drizzle-kit tidak memuat `.env.local`). `getDb()` memilih driver dari host `DATABASE_URL`: `*.neon.tech` → `neon-http` (produksi), host lain → `node-postgres` (dev lokal). Tipe `Db` tetap `NeonHttpDatabase` supaya kode aplikasi tidak memakai API di luar kemampuan produksi (mis. transaksi interaktif).
- Audio: dua driver penyimpanan berkontrak sama di `lib/storage.ts`, dipilih otomatis oleh `storageDriver()` — ada `BLOB_READ_WRITE_TOKEN` → `vercel-blob` (client upload `@vercel/blob/client`, `access: 'private'`), tanpa itu → `local` (di-stream ke `.data/`). Kolom `blob_pathname` tetap kunci objek di kedua driver, jadi tabel dan daftar route tidak berubah. Playback selalu via `GET /api/recordings/[id]/audio`, tidak pernah static file.
- AI: tiap tugas memilih backend lewat urutan yang sama — env eksplisit → kunci provider langsung → AI Gateway → jalur tanpa biaya tambahan. Transkripsi: `TRANSCRIPTION_BACKEND` → `OPENAI_API_KEY` → `AI_GATEWAY_API_KEY` → `local` (faster-whisper via `uv`, `scripts/transcribe_local.py`). Ringkasan: `SUMMARY_BACKEND` → `ANTHROPIC_API_KEY` → `AI_GATEWAY_API_KEY` → `claude-cli` (`claude -p` headless, memakai langganan Claude Code).
- `claude-cli` bukan structured output: keluarannya teks, jadi `lib/summarize-claude-cli.ts` mengekstrak JSON terluar, memvalidasinya dengan `meetingSummaryAiSchema`, dan mencoba ulang sekali dengan menyebut kesalahan validasinya. Jalur ini hanya bekerja di mesin yang CLI-nya sudah login — jangan diandalkan bila kelak di-deploy.
- Batas transkripsi ≠ batas unggah, dan bergantung backend: whisper-1 lewat API menolak berkas > 25 MB (≈ 25 menit), sedangkan whisper lokal tanpa batas (`transcriptionMaxBytes()` → `null`). Unggahan sendiri diizinkan sampai `RECORDING_MAX_SIZE_BYTES` (500 MB); rekaman panjang selalu bisa disimpan dan diputar.
- Proteksi MVP: Vercel Deployment Protection mode **Vercel Authentication** (gratis semua plan); Clerk baru di Fase 5.
- Route transkripsi: `export const maxDuration = 300`.

## Konvensi

- Dokumen, UI, dan copywriting berbahasa Indonesia; identifier kode/DB/API berbahasa Inggris.
- Jangan menambah tabel, route, halaman, atau Server Action di luar daftar final di `docs/03` dan `docs/04` tanpa memperbarui dokumennya lebih dulu.
- `docs/CLAUDE.md` dikelola otomatis oleh claude-mem — jangan diedit manual.
