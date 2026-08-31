# Mitu

Aplikasi web pribadi untuk mencatat meeting kerja: catatan tulisan (markdown) dan rekaman suara yang otomatis ditranskripsi lalu diringkas AI.

**Status saat ini: Fase 1–4 sudah diimplementasi** (semua halaman, Server Actions, dan Route Handlers ada dan hijau di `typecheck`/`lint`/`build`). Sebelum menulis kode, baca dokumen desain di `docs/` — semua keputusan produk dan teknis sudah final di sana.

Belum tertaut ke Vercel (pembuatan project masih gagal dengan error 402), jadi dev lokal memakai Postgres Docker: `pnpm db:up && pnpm db:migrate && pnpm dev`. Rekaman audio, transkripsi, dan ringkasan AI tetap butuh kredensial Vercel/OpenAI.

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
- Audio: Vercel Blob `access: 'private'`, client upload (`@vercel/blob/client`); playback hanya via `GET /api/recordings/[id]/audio`.
- AI: transkripsi `experimental_transcribe` whisper-1 (`@ai-sdk/openai`, `language: 'id'`); ringkasan `generateObject` via AI Gateway model `anthropic/claude-sonnet-5`.
- Proteksi MVP: Vercel Deployment Protection mode **Vercel Authentication** (gratis semua plan); Clerk baru di Fase 5.
- Route transkripsi: `export const maxDuration = 300`.

## Konvensi

- Dokumen, UI, dan copywriting berbahasa Indonesia; identifier kode/DB/API berbahasa Inggris.
- Jangan menambah tabel, route, halaman, atau Server Action di luar daftar final di `docs/03` dan `docs/04` tanpa memperbarui dokumennya lebih dulu.
- `docs/CLAUDE.md` dikelola otomatis oleh claude-mem — jangan diedit manual.
