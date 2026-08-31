# Deployment

Dokumen ini menjelaskan cara men-deploy Mitu ke Vercel: alur deploy pertama, konfigurasi project (`vercel.ts`), pengaturan function, environment variables per environment, prosedur migrasi database saat rilis, proteksi akses, observabilitas, rollback, dan catatan biaya plan Hobby. Skema database yang dimigrasikan dirinci di 03-data-model.md.

## 1. Model deployment Vercel

Vercel membedakan dua jenis deployment:

| Jenis | Kapan dibuat | URL | Fungsi |
|---|---|---|---|
| Preview | Setiap `vercel deploy` tanpa flag, atau setiap push ke branch non-production (jika repo GitHub terhubung) | URL unik per deploy (`mitu-<hash>-<scope>.vercel.app`) | Uji perubahan sebelum rilis |
| Production | `vercel deploy --prod`, atau push ke branch production (default `main`) | Domain production project (`mitu.vercel.app` atau custom domain) | Aplikasi yang dipakai sehari-hari |

Setiap deployment bersifat immutable: URL preview lama tetap hidup dan bisa dibuka kembali, yang juga menjadi dasar mekanisme rollback (bagian 9).

Semua route berjalan sebagai Vercel Functions dengan **Fluid Compute**, yang aktif secara default untuk project baru. Runtime yang dipakai adalah Node.js (sesuai Node.js 24 LTS di `package.json`), bukan Edge runtime. Fluid Compute penting untuk Mitu karena:

- Satu instance function dapat melayani beberapa request bersamaan, sehingga polling status transkripsi (`GET /api/recordings/[id]` tiap 3 detik) tidak memboroskan invocation.
- Durasi maksimum function default 300 detik, cukup untuk route transkripsi (bagian 4).

## 2. Deploy pertama

Prasyarat: langkah Fase 0 — Fondasi sudah dijalankan (`git init`, scaffold Next.js, `vercel link`, integrasi Neon + Blob terpasang, kunci AI terisi).

```bash
# 1. Pastikan project sudah ter-link ke Vercel
vercel link

# 2. Deploy preview
vercel deploy

# 3. Buka URL preview yang dicetak, verifikasi:
#    - halaman / (dashboard) dan /meetings terbuka tanpa error
#    - koneksi DB jalan (daftar meeting tampil, meski kosong)
#    - tidak ada error env var di vercel logs

# 4. Jika beres, promote ke production
vercel deploy --prod
```

Alternatif yang disarankan setelah deploy pertama sukses: hubungkan repo GitHub dari dashboard Vercel (Project → Settings → Git). Setelah terhubung:

- Setiap push ke branch apa pun otomatis membuat preview deployment.
- Setiap push/merge ke `main` otomatis deploy ke production.
- `vercel deploy` manual tetap bisa dipakai kapan saja, misalnya untuk menguji perubahan lokal yang belum di-commit.

Karena Mitu single-user pada MVP, alur Git sederhana sudah cukup: kerjakan fitur di branch, verifikasi lewat URL preview, merge ke `main` untuk rilis.

## 3. Konfigurasi project: vercel.ts

Konfigurasi project ditulis di `vercel.ts` pada root repo memakai `@vercel/config` (pengganti `vercel.json` yang type-safe):

```ts
// vercel.ts
import { defineConfig } from '@vercel/config';

export default defineConfig({
  framework: 'nextjs',
  // Belum ada cron pada MVP. Rencana fase lanjut: cron harian yang
  // mengirim pengingat action_items berstatus 'open' yang due_date-nya
  // sudah lewat / mendekat, mis.:
  // crons: [{ path: '/api/cron/action-items-reminder', schedule: '0 7 * * 1-5' }]
  crons: [],
});
```

Prinsip yang dipegang untuk Mitu:

- `vercel.ts` sengaja minimal. Next.js sudah terdeteksi otomatis; konfigurasi build (install command, output) tidak perlu di-override.
- Konfigurasi per-route (timeout, runtime) **tidak** ditaruh di sini, melainkan lewat route segment config di file route masing-masing (bagian 4). Ini menjaga konfigurasi berdekatan dengan kode yang membutuhkannya.

## 4. Konfigurasi function: maxDuration untuk transkripsi

Route `POST /api/recordings/[id]/transcribe` memanggil `experimental_transcribe` (whisper-1) untuk rekaman yang bisa berdurasi puluhan menit, sehingga butuh batas waktu function maksimal. Deklarasikan di file route-nya, **bukan** di `vercel.ts`:

```ts
// app/api/recordings/[id]/transcribe/route.ts
export const maxDuration = 300; // detik — batas maksimum plan Hobby (Fluid Compute)

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  // ... jalankan transkripsi, update status recordings, simpan transcripts
}
```

Catatan:

- Dengan Fluid Compute, durasi maksimum default sudah 300 detik, jadi nilai ini sekaligus dokumentasi eksplisit bahwa route tersebut memang long-running. 300 detik memadai untuk transkripsi rekaman meeting tipikal (audio/webm opus berukuran belasan MB).
- Route lain (`/api/recordings/upload`, `/api/recordings/[id]`, `/api/recordings/[id]/audio`, `/api/meetings/[id]/summarize`, `/api/search`) tidak perlu `maxDuration` khusus — default sudah lebih dari cukup.
- Jangan menurunkan `maxDuration` route lain secara agresif; biarkan default agar streaming audio playback (`GET /api/recordings/[id]/audio`) tidak terpotong untuk file besar.

## 5. Environment variables per environment

Vercel memisahkan env var per environment: **production**, **preview**, dan **development**. Empat variabel yang dipakai Mitu:

| Env var | Sumber | Production | Preview | Development | Cara terisi |
|---|---|---|---|---|---|
| `DATABASE_URL` | Integrasi Neon (Vercel Marketplace) | Ya | Ya | Ya | Otomatis oleh integrasi |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob store | Ya | Ya | Ya | Otomatis saat store dibuat & di-connect |
| `AI_GATEWAY_API_KEY` | Dashboard Vercel AI Gateway | Opsional | Opsional | Opsional | Tambah manual; hanya dipakai bila kunci provider langsung kosong |
| `OPENAI_API_KEY` | Dashboard OpenAI | Ya | Ya | Ya | Tambah manual; transkripsi `whisper-1` |
| `ANTHROPIC_API_KEY` | console.anthropic.com | Opsional | Opsional | Opsional | Tambah manual; ringkasan tanpa AI Gateway |

> Deployment ke Vercel memakai driver penyimpanan `vercel-blob` (`BLOB_READ_WRITE_TOKEN` terisi). Driver `local` menulis ke filesystem dan **tidak cocok untuk Vercel** — filesystem function bersifat ephemeral, rekaman akan hilang di antara invocation. Pakai `local` hanya untuk dev atau self-host dengan disk permanen.

Menambah env var manual lewat CLI (diulang per environment yang butuh):

```bash
vercel env add AI_GATEWAY_API_KEY production
vercel env add AI_GATEWAY_API_KEY preview
vercel env add AI_GATEWAY_API_KEY development

vercel env add OPENAI_API_KEY production
vercel env add OPENAI_API_KEY preview
vercel env add OPENAI_API_KEY development
```

Menarik env var ke lokal untuk development:

```bash
vercel env pull .env.development.local
```

Aturan wajib:

- **Jangan pernah commit file `.env*`** — pastikan `.env*` ada di `.gitignore` sejak Fase 0. Semua nilai rahasia hidup di Vercel; lokal hanya memakai hasil `vercel env pull`.
- Ingat bahwa `drizzle-kit`/`tsx` tidak otomatis memuat `.env.local` — perintah migrasi lokal selalu lewat dotenv-cli: `npx dotenv -e .env.development.local -- npx drizzle-kit ...`.
- Setelah mengubah env var di Vercel, deployment yang sudah jalan **tidak** ikut berubah — redeploy agar nilai baru terpakai.

## 6. Migrasi database saat rilis

Migrasi Drizzle **tidak** dijalankan otomatis di build Vercel. Prosedurnya manual dan eksplisit: jalankan `drizzle-kit migrate` terhadap `DATABASE_URL` production **sebelum** mem-promote deploy yang membutuhkan skema baru. Urutan ini menjamin kode lama tetap jalan selama jendela rilis (perubahan skema dibuat additive/backward-compatible).

```bash
# 1. Tarik env production ke file lokal terpisah (jangan tertukar dengan development)
vercel env pull .env.production.local --environment=production

# 2. Jalankan migrasi terhadap database production
npx dotenv -e .env.production.local -- npx drizzle-kit migrate

# 3. Baru promote deploy yang memakai skema baru
vercel deploy --prod
```

```mermaid
flowchart LR
    A[Merge fitur + file migrasi ke main] --> B[drizzle-kit migrate ke DATABASE_URL production]
    B --> C{Migrasi sukses?}
    C -- ya --> D[vercel deploy --prod / auto-deploy main]
    C -- tidak --> E[Perbaiki migrasi, ulangi - production masih memakai deploy lama]
```

Catatan:

- Deploy yang **tidak** mengubah skema tidak butuh langkah migrasi — langsung promote.
- File migrasi (`drizzle/*.sql`) di-commit ke repo, sehingga riwayat skema terlacak bersama kode.
- **Opsi Neon branching untuk preview** (belum dipakai di MVP): Neon mendukung database branch per preview deployment, sehingga tiap preview bisa menguji migrasi terhadap salinan data tanpa menyentuh production. Untuk MVP single-user ini berlebihan; preview memakai database yang sama dan migrasi diuji lebih dulu di development lokal.

## 7. Proteksi akses

Mitu berisi data meeting yang sensitif (catatan, rekaman suara, transkrip), sehingga deployment **tidak boleh** terbuka untuk publik meski aplikasinya "hanya" untuk pribadi.

Untuk MVP, aktifkan **Vercel Deployment Protection** dari dashboard: Project → Settings → Deployment Protection.

- **Vercel Authentication** — pengunjung harus login dengan akun Vercel yang punya akses ke project. Tersedia di semua plan (termasuk Hobby) dan merupakan pilihan default untuk MVP.
- **Password Protection** — pengunjung memasukkan password. Fitur berbayar (plan Pro dengan add-on Advanced Deployment Protection); gunakan hanya jika Vercel Authentication terasa merepotkan di perangkat tertentu.

Aktifkan proteksi untuk **production dan preview** sekaligus — URL preview berisi data yang sama sensitifnya.

Di Fase 5 — Pematangan, proteksi platform ini digantikan oleh auth multi-user dengan Clerk di level aplikasi; setelah Clerk aktif, Deployment Protection boleh dilonggarkan atau dipertahankan sebagai lapisan tambahan untuk preview.

Perlu diingat: file audio di Vercel Blob sudah `access: 'private'` dan hanya bisa diputar lewat `GET /api/recordings/[id]/audio`, jadi proteksi deployment otomatis melindungi playback audio juga.

## 8. Observabilitas

Sumber utama saat men-debug:

```bash
# Log runtime deployment production terbaru (follow)
vercel logs mitu.vercel.app

# Log deployment tertentu (URL preview juga bisa)
vercel logs <deployment-url>
```

Yang perlu dipantau rutin:

- **Dashboard → Functions/Logs**: error pada `POST /api/recordings/[id]/transcribe` adalah kandidat masalah paling sering (file audio korup, timeout, kunci `OPENAI_API_KEY` habis kuota). Row `recordings` yang berstatus `failed` menyimpan detail di kolom `error_message` — cocokkan dengan log function untuk akar masalahnya.
- **Durasi function transcribe**: jika durasi mendekati 300 detik untuk rekaman panjang, itu sinyal perlu memecah audio atau meninjau ulang pipeline — jangan tunggu sampai timeout terjadi di produksi.
- **AI Gateway usage** (dashboard Vercel AI Gateway): cek ketika (a) `POST /api/meetings/[id]/summarize` mulai lambat atau gagal — bisa jadi kuota/kredit habis, (b) akhir bulan untuk melihat biaya pemakaian `anthropic/claude-sonnet-5`, dan (c) setelah mengaktifkan fitur baru yang menambah volume pemanggilan AI.
- **Penggunaan OpenAI** (dashboard OpenAI): biaya whisper-1 per menit audio; cek bersamaan dengan review bulanan AI Gateway.

## 9. Rollback

Karena setiap deployment immutable, rollback berarti mengarahkan domain production kembali ke deployment lama — instan, tanpa build ulang.

Dua cara:

1. **Dashboard**: Project → Deployments → pilih deployment production sebelumnya yang sehat → "Instant Rollback" (atau "Promote to Production").
2. **CLI**:

```bash
# Rollback ke deployment production sebelumnya
vercel rollback

# Atau ke deployment spesifik
vercel rollback <deployment-url>
```

Peringatan penting terkait migrasi: rollback **kode** tidak me-rollback **skema database**. Karena itu semua migrasi Mitu dibuat additive (tambah tabel/kolom, tidak drop atau rename kolom yang masih dipakai) sehingga kode versi sebelumnya tetap kompatibel dengan skema terbaru. Jika suatu migrasi terlanjur merusak, perbaiki maju (migrasi baru yang mengoreksi), bukan mundur.

## 10. Catatan biaya: plan Hobby

Mitu MVP dirancang muat di plan Hobby (gratis). Batas yang relevan:

| Aspek | Kondisi di Hobby | Implikasi untuk Mitu |
|---|---|---|
| Durasi function (Fluid Compute) | Maksimum 300 detik | Cukup — `maxDuration = 300` pada route transcribe tepat di batas ini |
| Vercel Blob | Kuota gratis untuk storage & data transfer; pemakaian di atasnya butuh upgrade | Rekaman meeting (webm/opus) relatif kecil; pantau Dashboard → Usage → Blob seiring bertambahnya rekaman |
| Neon Postgres (Marketplace) | Free tier Neon: kuota storage & compute terbatas, autosuspend saat idle | Data teks meeting sangat kecil; autosuspend menambah cold start sesaat pada request pertama — bisa diterima untuk aplikasi pribadi |
| Deployment Protection | Vercel Authentication gratis; Password Protection butuh Pro + add-on | MVP pakai Vercel Authentication (bagian 7) |
| Biaya AI | Tidak termasuk plan Vercel | whisper-1 ditagih ke akun OpenAI per menit audio; `anthropic/claude-sonnet-5` ditagih lewat kredit AI Gateway — dua-duanya berbayar terpisah sejak hari pertama |

Kapan perlu upgrade ke Pro:

- Volume rekaman membuat pemakaian Blob (storage atau data transfer) melewati kuota Hobby.
- Butuh Password Protection alih-alih Vercel Authentication.
- Fase 5 menjadikan Mitu multi-user dengan trafik nyata, atau butuh retensi log lebih panjang dan limit function lebih tinggi (Pro menaikkan durasi maksimum function di atas 300 detik).

Selama masih single-user, komponen biaya riil yang pasti muncul hanyalah pemakaian AI (OpenAI + AI Gateway) — pantau keduanya sesuai bagian 8.
