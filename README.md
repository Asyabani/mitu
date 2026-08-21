# Mitu

Aplikasi web pribadi untuk mencatat meeting kerja — tulis catatannya, atau rekam suaranya dan biarkan AI yang mentranskripsi serta meringkas.

## Deskripsi

Mencatat meeting sering kali terpecah dua: ada momen di mana mengetik catatan lebih cepat, dan ada momen di mana merekam pembicaraan jauh lebih praktis. Mitu menyatukan keduanya dalam satu aplikasi:

- **Tulisan** — catatan meeting terstruktur (judul, tanggal, peserta, agenda, catatan markdown, tag) dengan CRUD penuh.
- **Lisan** — rekam audio langsung di browser, unggah ke penyimpanan privat, lalu otomatis ditranskripsi (dengan segmen bertimestamp) dan diringkas AI menjadi ringkasan, daftar keputusan, dan action items yang bisa ditindaklanjuti lintas meeting.

Mitu dirancang **single-user** (pemilik) untuk MVP; dukungan multi-user dengan auth Clerk menyusul di Fase 5.

## Fitur Utama

### MVP (Fase 1–4)

- **F1 — CRUD meeting tulisan**: judul, tanggal, peserta, agenda, catatan (markdown), tag.
- **F2 — Rekam audio di browser**: MediaRecorder (`audio/webm;codecs=opus`), upload langsung ke Vercel Blob (client upload), ter-attach ke meeting.
- **F3 — Transkripsi otomatis**: teks penuh + segmen bertimestamp, bahasa default Indonesia.
- **F4 — Ringkasan AI per meeting**: ringkasan markdown, daftar keputusan, action items (deskripsi, assignee, due date) — semuanya bisa diedit manual setelah digenerate.
- **F5 — Action items tracker** lintas meeting (status `open`/`done`).
- **F6 — Pencarian full-text** (judul, catatan, transkrip) + filter tanggal dan tag.
- **F7 — Dashboard**: meeting terbaru, action items open, statistik ringan.

### Lanjutan (Fase 5)

- **F8**: export Markdown/PDF, Clerk auth multi-user, PWA.

## Tech Stack

| Lapisan | Teknologi |
|---|---|
| Framework | Next.js 16 (App Router) + TypeScript strict |
| UI | Tailwind CSS v4 + shadcn/ui |
| Runtime & package manager | Node.js 24 LTS + pnpm |
| Database | Neon Postgres (Vercel Marketplace) — driver `@neondatabase/serverless`, `drizzle-orm/neon-http` |
| ORM & migrasi | Drizzle ORM + drizzle-kit |
| Penyimpanan audio | Vercel Blob (`access: 'private'`, client upload via `@vercel/blob/client`) |
| AI — transkripsi | Vercel AI SDK v6 `experimental_transcribe`, model `whisper-1` via `@ai-sdk/openai` |
| AI — ringkasan | Vercel AI SDK v6 `generateObject` via Vercel AI Gateway, model `anthropic/claude-sonnet-5` |
| Validasi | Zod |
| Deployment | Vercel (Fluid Compute; route transkripsi `maxDuration = 300`) |
| Proteksi MVP | Vercel Deployment Protection (Vercel Authentication — gratis di semua plan); Fase 5: Clerk |
| Konfigurasi project | `vercel.ts` (`@vercel/config`) |

## Struktur Dokumentasi

Semua dokumen perancangan berada di direktori `docs/`:

| Dokumen | Isi |
|---|---|
| [docs/01-prd.md](docs/01-prd.md) | Product Requirements Document: masalah, target pengguna, dan rincian fitur F1–F8. |
| [docs/02-arsitektur.md](docs/02-arsitektur.md) | Arsitektur sistem: komponen, alur data upload–transkripsi–ringkasan, dan keputusan teknis. |
| [docs/03-data-model.md](docs/03-data-model.md) | Skema Postgres: tabel `meetings`, `tags`, `meeting_tags`, `recordings`, `transcripts`, `summaries`, `action_items`, plus strategi full-text search. |
| [docs/04-api-spec.md](docs/04-api-spec.md) | Kontrak API: Server Actions untuk CRUD dan Route Handlers untuk upload, transkripsi, playback, ringkasan, dan pencarian. |
| [docs/05-pipeline-audio.md](docs/05-pipeline-audio.md) | Pipeline audio: rekam di browser, client upload ke Vercel Blob, transkripsi `whisper-1`, ringkasan `generateObject` via AI Gateway, dan penanganan status/error. |
| [docs/06-ui-ux.md](docs/06-ui-ux.md) | UI/UX: peta halaman App Router dari dashboard `/` sampai `/settings`, spesifikasi tiap halaman, interaksi kunci, dan copywriting UI. |
| [docs/07-setup-development.md](docs/07-setup-development.md) | Panduan setup development lokal langkah demi langkah, termasuk integrasi Neon, Blob, dan env vars. |
| [docs/08-deployment.md](docs/08-deployment.md) | Deployment ke Vercel: konfigurasi project, Deployment Protection, dan `maxDuration` untuk transkripsi. |
| [docs/09-roadmap.md](docs/09-roadmap.md) | Roadmap Fase 0–5 beserta cakupan fitur per fase. |

## Quick Start

Ringkasan untuk yang sudah familiar dengan ekosistem Vercel — detail lengkap ada di [docs/07-setup-development.md](docs/07-setup-development.md).

1. **Prasyarat**: Node.js 24 LTS, pnpm, dan akun Vercel.
2. Install Vercel CLI:

   ```bash
   pnpm add -g vercel
   ```

3. Clone repo, install dependency, lalu hubungkan ke project Vercel:

   ```bash
   pnpm install
   vercel link
   ```

4. Pasang integrasi dari dashboard Vercel: **Neon Postgres** (Marketplace) dan **Vercel Blob**, lalu isi kunci AI (`AI_GATEWAY_API_KEY` dari dashboard Vercel AI Gateway, `OPENAI_API_KEY` untuk transkripsi `whisper-1`).
5. Tarik environment variables ke lokal:

   ```bash
   vercel env pull .env.development.local
   ```

6. Jalankan migrasi database (drizzle-kit tidak otomatis memuat `.env.local`, jadi pakai dotenv-cli):

   ```bash
   npx dotenv -e .env.development.local -- npx drizzle-kit migrate
   ```

7. Jalankan dev server:

   ```bash
   pnpm dev
   ```

Environment variables yang dipakai: `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `AI_GATEWAY_API_KEY`, `OPENAI_API_KEY`.

## Status Proyek

**Fase 0 — Fondasi.** Dokumentasi perancangan selesai; kode aplikasi belum ada (repo baru berisi dokumentasi). Urutan pengerjaan selanjutnya mengikuti [docs/09-roadmap.md](docs/09-roadmap.md): Fase 1 (catatan tulisan/MVP), Fase 2 (rekaman & transkripsi), Fase 3 (kecerdasan), Fase 4 (temu-balik), Fase 5 (pematangan).

## Catatan

Mitu adalah proyek pribadi. Bahasa UI dan dokumentasi adalah Bahasa Indonesia; identifier kode, database, dan API memakai bahasa Inggris.
