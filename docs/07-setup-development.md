# Setup Development

Panduan langkah demi langkah menyiapkan lingkungan pengembangan Mitu dari nol sampai `pnpm dev` berjalan dengan database, Blob storage, dan kunci AI yang siap dipakai. Semua perintah dijalankan dari direktori proyek `/home/egdev/Asyabani/mitu`.

Dokumen terkait: arsitektur di 02-arsitektur.md, skema database di 03-data-model.md, spesifikasi API di 04-api-spec.md, roadmap di 09-roadmap.md.

## Prasyarat

| Kebutuhan | Versi / Keterangan | Cek |
|---|---|---|
| Node.js | 24 LTS | `node --version` |
| pnpm | terbaru (via corepack atau instal global) | `pnpm --version` |
| git | versi apa pun yang modern | `git --version` |
| Akun Vercel | gratis (Hobby) sudah cukup untuk MVP | login di vercel.com |
| Vercel CLI | **wajib** — belum terpasang di mesin ini | `vercel --version` |

Instal Vercel CLI lalu login:

```bash
npm i -g vercel
vercel login
```

Setelah `vercel login` berhasil, seluruh perintah `vercel ...` di langkah-langkah berikut memakai kredensial akun tersebut.

## Langkah 1 — Inisialisasi Git

Repo saat ini hanya berisi dokumentasi (`docs/`, `README.md`). Inisialisasi git dan buat `.gitignore` sebelum scaffold agar file hasil generate tidak ikut ter-commit.

```bash
cd /home/egdev/Asyabani/mitu
git init
```

Buat `.gitignore` minimal:

```gitignore
node_modules
.next
.env*
.vercel
```

Catatan: pola `.env*` mencakup `.env.development.local` hasil `vercel env pull` (Langkah 8) — file ini berisi rahasia dan tidak boleh masuk repo.

```bash
git add .gitignore docs README.md
git commit -m "chore: init repo dengan dokumentasi"
```

## Langkah 2 — Scaffold Next.js 16

Scaffold langsung di direktori proyek (perhatikan titik `.` di akhir):

```bash
pnpm create next-app@latest . --typescript --tailwind --app --eslint --no-src-dir --import-alias "@/*" --yes
```

Flag di atas menghasilkan konfigurasi yang dipakai Mitu: TypeScript strict, Tailwind CSS v4, App Router, tanpa direktori `src/`, alias impor `@/*`.

**Menangani direktori tidak kosong.** `create-next-app` menolak direktori berisi file yang berpotensi konflik. File yang sudah ada (`docs/`, `.gitignore`, `.git/`) umumnya tidak konflik; `README.md` bisa ditimpa atau memicu penolakan tergantung versi CLI. Jika scaffold ditolak:

```bash
# scaffold di direktori sementara, lalu pindahkan isinya
pnpm create next-app@latest /tmp/mitu-scaffold --typescript --tailwind --app --eslint --no-src-dir --import-alias "@/*" --yes
cp -rn /tmp/mitu-scaffold/. /home/egdev/Asyabani/mitu/
rm -rf /tmp/mitu-scaffold
```

Opsi `-n` pada `cp` mencegah menimpa file yang sudah ada (README dan .gitignore milik kita dipertahankan). Verifikasi hasil scaffold:

```bash
pnpm dev
# buka http://localhost:3000 — halaman default Next.js tampil, lalu hentikan (Ctrl+C)
```

## Langkah 3 — shadcn/ui

Inisialisasi shadcn/ui lalu tambahkan komponen awal yang dipakai halaman-halaman Mitu (daftar meeting, tab detail, form, notifikasi):

```bash
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add button card tabs dialog badge table input textarea dropdown-menu sonner
```

Komponen masuk ke `components/ui/` dan bisa dimodifikasi bebas karena berupa source code, bukan dependency.

## Langkah 4 — vercel link

Tautkan direktori lokal ke project Vercel bernama `mitu` (dibuat otomatis jika belum ada):

```bash
vercel link
```

Jawab prompt: pilih scope akun, pilih **create a new project** dengan nama `mitu` (atau tautkan ke project `mitu` yang sudah ada). Hasilnya folder `.vercel/` berisi `project.json` — sudah tercakup `.gitignore`.

Konfigurasi project memakai `vercel.ts` (`@vercel/config`) sesuai 02-arsitektur.md; pengaturan khusus route (mis. `maxDuration`) dideklarasikan per-route di kode, bukan di sini.

## Langkah 5 — Database: Neon Postgres

Pasang integrasi Neon dari Vercel Marketplace via CLI:

```bash
vercel integration add neon
```

Ikuti prompt untuk membuat database baru dan menghubungkannya ke project `mitu`. Alternatif via dashboard: buka project `mitu` di vercel.com → tab **Storage** → **Create Database** → pilih **Neon** (Marketplace).

Hasil: env var `DATABASE_URL` otomatis ter-set di project Vercel untuk semua environment. Tidak perlu menyalin connection string manual.

### Alternatif: Postgres lokal via Docker

Kalau Langkah 4 belum bisa dijalankan (mis. pembuatan project Vercel masih terblokir), development tetap bisa berjalan penuh dengan Postgres lokal:

```bash
pnpm db:up        # menjalankan container postgres:17-alpine di port 55432
pnpm db:migrate   # menerapkan drizzle/0000–0002
pnpm dev
```

Isi `.env.development.local` cukup satu baris:

```
DATABASE_URL=postgres://mitu:mitu@127.0.0.1:55432/mitu
```

`db/index.ts` memilih driver berdasarkan host `DATABASE_URL`: host `*.neon.tech` memakai `drizzle-orm/neon-http` (produksi), host lain memakai `drizzle-orm/node-postgres` (dev lokal). Driver neon-http hanya bisa bicara ke endpoint HTTP Neon, jadi ia tidak bisa dipakai untuk Postgres biasa. Tipe `Db` sengaja tetap `NeonHttpDatabase` supaya kode aplikasi hanya memakai API yang juga didukung produksi — mis. transaksi interaktif tetap terlarang.

Yang tetap butuh kredensial Vercel: upload rekaman (Blob), transkripsi, dan ringkasan AI. Halaman dan CRUD catatan tulisan berjalan normal tanpa itu.

Hentikan dan hapus datanya dengan `pnpm db:down`.

## Langkah 6 — Vercel Blob

Blob store dibuat dari dashboard: buka project `mitu` di vercel.com → tab **Storage** → **Create** → **Blob** → beri nama store (mis. `mitu-recordings`) → **Connect** ke project.

Hasil: env var `BLOB_READ_WRITE_TOKEN` otomatis ter-set di project. Store ini menyimpan file rekaman audio dengan `access: 'private'` pada pathname `recordings/{meetingId}/{timestamp}.webm` (detail di 04-api-spec.md).

### Alternatif: penyimpanan lokal di disk

Langkah ini boleh dilewati sepenuhnya. Tanpa `BLOB_READ_WRITE_TOKEN`, aplikasi otomatis memakai driver `local` dan menulis rekaman ke `.data/` di root proyek (di-gitignore). Rekam, putar ulang, dan hapus berjalan penuh tanpa akun Vercel; yang berbeda hanya lokasi berkasnya. Set `RECORDING_STORAGE=local` bila ingin memaksanya walau token ada, atau `RECORDING_STORAGE_DIR` untuk memindahkan direktorinya.

Karena driver lokal tidak memakai webhook, `onUploadCompleted` tidak relevan — jadi tidak perlu tunnel untuk menguji alur unggah di `localhost`.

## Langkah 7 — AI: transkripsi & ringkasan

Keduanya memilih backend sendiri menurut urutan yang sama: pilihan eksplisit lewat env → kunci provider langsung → AI Gateway → **jalur tanpa biaya tambahan**. Artinya langkah ini boleh dilewati sepenuhnya; tanpa kunci apa pun, keduanya tetap bekerja.

### Jalur tanpa biaya tambahan (default)

**Transkripsi — whisper lokal.** Model dijalankan di mesin sendiri lewat [uv](https://docs.astral.sh/uv/), tanpa API dan tanpa biaya per menit; audio tidak pernah meninggalkan mesin. Satu-satunya prasyarat adalah `uv` terpasang — `faster-whisper` membawa dekoder audionya sendiri, jadi `ffmpeg` sistem tidak diperlukan.

```bash
# unduh model sekali di depan (opsional; kalau tidak, terjadi saat transkripsi pertama)
uv run --with faster-whisper python -c "
from faster_whisper import WhisperModel
WhisperModel('small', device='cpu', compute_type='int8')"
```

Model `small` ≈ 480 MB. Pakai `WHISPER_MODEL=base` bila disk terbatas, atau `medium`/`large-v3` bila ingin lebih akurat dan sanggup menanggung waktunya. Bila unduhan macet di 0 byte, set `HF_HUB_DISABLE_XET=1` — backend Xet milik Hugging Face bisa menggantung di sebagian jaringan.

**Ringkasan — Claude Code CLI.** Memakai langganan Claude Code yang sudah ada, bukan API Anthropic yang ditagih terpisah. Prasyarat: `claude` terpasang dan sudah login. Rinciannya di 05-pipeline-audio.md bagian 5b, termasuk batasannya — jalur ini tidak akan bekerja di deployment.

### Jalur berbayar (opsional)

1. **OPENAI_API_KEY** — transkripsi `whisper-1` lewat API. Buat di platform.openai.com → **API keys**. Jauh lebih cepat dari model lokal, tetapi menolak berkas di atas 25 MB dan ditagih per menit audio.
2. **ANTHROPIC_API_KEY** — ringkasan lewat API Anthropic. Buat di console.anthropic.com. **Langganan Claude Max/Pro tidak memberikan akses API** — penagihannya terpisah.
3. **AI_GATEWAY_API_KEY** — alternatif untuk keduanya lewat Vercel AI Gateway. Buat di dashboard Vercel → **AI Gateway** → **API Keys**.

Bila sebuah backend dipilih eksplisit lewat `TRANSCRIPTION_BACKEND`/`SUMMARY_BACKEND` tetapi kuncinya kosong, permintaan gagal lebih awal dengan pesan yang menyebut variabel mana yang harus diisi — bukan error mentah dari SDK.

Tambahkan keduanya ke project (ulangi per environment saat diminta prompt — minimal development dan production):

```bash
vercel env add AI_GATEWAY_API_KEY
vercel env add OPENAI_API_KEY
```

## Langkah 8 — Tarik Env ke Lokal

```bash
vercel env pull .env.development.local
```

File `.env.development.local` kini berisi keempat env var (`DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `AI_GATEWAY_API_KEY`, `OPENAI_API_KEY`). Next.js (`pnpm dev`) memuat file ini otomatis. Ulangi perintah ini setiap kali ada perubahan env di Vercel.

## Langkah 9 — Dependensi & Database

Instal dependensi runtime dan dev:

```bash
pnpm add drizzle-orm @neondatabase/serverless @vercel/blob ai @ai-sdk/openai zod
pnpm add -D drizzle-kit dotenv-cli
```

Buat `drizzle.config.ts` di root proyek:

```typescript
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
```

Definisikan skema di `db/schema.ts` sesuai 03-data-model.md (tabel `meetings`, `tags`, `meeting_tags`, `recordings`, `transcripts`, `summaries`, `action_items`), lalu generate dan jalankan migrasi:

```bash
npx dotenv -e .env.development.local -- npx drizzle-kit generate
npx dotenv -e .env.development.local -- npx drizzle-kit migrate
```

**Kenapa harus dotenv-cli?** Next.js memuat `.env.development.local` otomatis, tetapi drizzle-kit (dan tsx) berjalan di luar Next.js dan **tidak** memuat file env tersebut sendiri. Tanpa `dotenv -e .env.development.local --`, `process.env.DATABASE_URL` kosong dan perintah gagal. Awali semua perintah drizzle-kit/tsx dengan prefix ini.

Kolom generated `search` (tsvector, konfigurasi `'simple'`) dan GIN index sudah tercakup skema Drizzle sehingga ikut file migrasi hasil generate; ekstensi `pg_trgm` + index trigram ditambahkan sebagai migrasi custom — detail lengkap di 03-data-model.md.

## Langkah 10 — Jalankan & Verifikasi

```bash
pnpm dev
```

Checklist verifikasi:

- [ ] `http://localhost:3000` terbuka tanpa error di terminal maupun konsol browser.
- [ ] **Koneksi DB**: halaman `/meetings` tampil (daftar kosong, bukan error koneksi); atau cek langsung — `npx dotenv -e .env.development.local -- npx drizzle-kit studio` membuka Drizzle Studio dan menampilkan ketujuh tabel.
- [ ] **Upload Blob percobaan**: dari `/record` atau tab Rekaman & Transkrip di `/meetings/[id]`, rekam beberapa detik audio; pastikan `POST /api/recordings/upload` mengembalikan token dan row `recordings` berstatus `uploaded` muncul.
- [ ] **Transcribe percobaan**: panggil `POST /api/recordings/[id]/transcribe` untuk rekaman pendek (< 30 detik); status berubah `uploaded` → `transcribing` → `transcribed` dan row `transcripts` terisi. Ini sekaligus memverifikasi `OPENAI_API_KEY`.

Dua item terakhir baru bisa dites setelah Fase 2 terimplementasi; saat setup awal (Fase 0), cukup dua item pertama plus memastikan keempat env var terisi di `.env.development.local`.

## Referensi Environment Variables

| Nama | Sumber | Dipakai untuk | Environment |
|---|---|---|---|
| `DATABASE_URL` | Integrasi Neon (Vercel Marketplace) — otomatis | Koneksi Postgres (drizzle-orm/neon-http, drizzle-kit) | dev, preview, prod |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob store — otomatis saat store di-connect | Upload & baca file audio rekaman (private). Kosong → driver penyimpanan `local` | dev, preview, prod |
| `RECORDING_STORAGE` | Diisi manual; opsional | Memaksa driver penyimpanan: `local` atau `vercel-blob`. Kosong → dipilih dari ada/tidaknya `BLOB_READ_WRITE_TOKEN` | dev |
| `RECORDING_STORAGE_DIR` | Diisi manual; opsional | Direktori driver `local`; default `.data` di root proyek | dev |
| `TRANSCRIPTION_BACKEND` | Diisi manual; opsional | Memaksa backend transkripsi: `openai`, `gateway`, atau `local` | dev |
| `OPENAI_API_KEY` | platform.openai.com | Transkripsi `whisper-1` lewat API, tanpa Gateway | dev, preview, prod |
| `WHISPER_MODEL` / `WHISPER_COMPUTE_TYPE` / `WHISPER_TIMEOUT_MS` / `UV_BIN` | Diisi manual; opsional | Penyetelan backend transkripsi `local` | dev |
| `SUMMARY_BACKEND` | Diisi manual; opsional | Memaksa backend ringkasan: `anthropic`, `gateway`, atau `claude-cli` | dev |
| `ANTHROPIC_API_KEY` | console.anthropic.com | Ringkasan & action items (`claude-sonnet-5`) lewat API, tanpa Gateway | dev, preview, prod |
| `CLAUDE_BIN` / `CLAUDE_CLI_MODEL` / `CLAUDE_CLI_TIMEOUT_MS` | Diisi manual; opsional | Penyetelan backend ringkasan `claude-cli` | dev |
| `AI_GATEWAY_API_KEY` | Dashboard Vercel → AI Gateway | Alternatif untuk transkripsi maupun ringkasan | dev, preview, prod |

Di setup Vercel, semua ditarik ke lokal dengan `vercel env pull .env.development.local`. Tanpa Vercel, tulis sendiri di `.env.development.local` — `.env.example` memuat daftar lengkapnya. Jangan menambah env var lain tanpa memperbarui dokumen ini dan 02-arsitektur.md.

**Menjalankan Mitu tanpa Vercel sama sekali** cukup dengan `DATABASE_URL` (Postgres Docker) — itu satu-satunya yang wajib. Penyimpanan rekaman jatuh ke driver `local`, transkripsi ke whisper lokal, dan ringkasan ke Claude Code CLI, semuanya dengan sendirinya. Prasyaratnya berpindah dari kunci API ke perkakas: `uv` untuk transkripsi dan `claude` yang sudah login untuk ringkasan.

## Troubleshooting Umum

### `DATABASE_URL` kosong saat build

Gejala: `next build` (lokal atau di Vercel) gagal dengan error koneksi/env kosong, padahal runtime normal. Penyebab: koneksi DB dibuat di module scope sehingga dievaluasi saat build, ketika env belum tentu tersedia. Solusi: pakai pola **lazy initialization `getDb()`** — fungsi biasa, **bukan** JavaScript Proxy:

```typescript
// db/index.ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

let db: ReturnType<typeof drizzle<typeof schema>> | undefined;

export function getDb() {
  if (!db) {
    db = drizzle(neon(process.env.DATABASE_URL!), { schema });
  }
  return db;
}
```

Panggil `getDb()` di dalam Server Action / Route Handler, jangan simpan hasilnya di module scope pemakai.

### Semua halaman error: "No database connection string was provided to `neon()`"

Gejala: setiap halaman yang membaca database gagal — `/record` dan `/settings` membalas HTTP 500, `/` dan `/search` menampilkan pesan gagal. Penyebab: `.env.development.local` belum ada sehingga `DATABASE_URL` kosong; `getDb()` melempar pada panggilan pertama di setiap request.

Solusi: sediakan database lebih dulu — `vercel env pull .env.development.local` bila project Vercel sudah tertaut, atau `pnpm db:up` untuk Postgres lokal (lihat Langkah 5). Lalu `pnpm db:migrate` dan restart `pnpm dev`; Next.js hanya membaca file env saat start.

### drizzle-kit tidak membaca env

Gejala: `drizzle-kit generate`/`migrate` error `DATABASE_URL is not defined`. Penyebab: drizzle-kit/tsx tidak memuat `.env.local` maupun `.env.development.local` secara otomatis. Solusi: selalu prefix dengan dotenv-cli:

```bash
npx dotenv -e .env.development.local -- npx drizzle-kit migrate
```

### Izin mikrofon ditolak / MediaRecorder tidak jalan

`getUserMedia` (dipakai halaman `/record`, format `audio/webm;codecs=opus`) hanya tersedia di **secure context**: `https://` atau `http://localhost`. Mengakses dev server lewat IP LAN (mis. `http://192.168.x.x:3000`) membuat browser memblokir mikrofon. Solusi: tes di `localhost`, atau pakai preview deployment Vercel (sudah HTTPS).

### Upload rekaman besar gagal

Pada driver `local`, rekaman mengalir ke route unggah sebagai stream sehingga tidak ditahan di memori; yang perlu dicek adalah `RECORDING_MAX_SIZE_BYTES` dan ruang disk. Ingat juga bahwa **berhasil diunggah tidak berarti bisa ditranskripsi**: whisper-1 menolak berkas di atas 25 MB (≈ 25 menit), dan route transkripsi menolaknya lebih dulu dengan pesan yang menjelaskan itu.

Pada driver `vercel-blob`, rekaman panjang (puluhan MB) tidak boleh dilewatkan lewat function biasa (batas body request). Arsitektur Mitu memang memakai **client upload** (`upload` dari `@vercel/blob/client` dengan `handleUploadUrl` ke `POST /api/recordings/upload`) sehingga file mengalir dari browser langsung ke Blob. Jika upload gagal: pastikan alurnya lewat client upload (bukan mengirim file ke route sendiri), `BLOB_READ_WRITE_TOKEN` terisi, dan callback `onUploadCompleted` di route upload tidak melempar error. Catatan lokal: `onUploadCompleted` dipanggil Vercel via webhook sehingga tidak berjalan di `localhost` tanpa tunnel — untuk dev, verifikasi row `recordings` lewat preview deployment atau buat row secara manual saat menguji.

### Transkripsi timeout

Route `POST /api/recordings/[id]/transcribe` harus mendeklarasikan `export const maxDuration = 300`. Tanpa itu, rekaman panjang terpotong oleh batas default durasi function.
