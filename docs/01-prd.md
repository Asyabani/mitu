# PRD — Mitu (Product Requirements Document)

Dokumen ini mendefinisikan kebutuhan produk **Mitu**, aplikasi web pribadi untuk mencatat meeting kerja dalam dua bentuk: tulisan (catatan teks) dan lisan (rekaman suara yang otomatis ditranskripsi lalu diringkas AI). Detail skema data ada di [03-data-model.md](03-data-model.md).

## 1. Latar Belakang & Pernyataan Masalah

Catatan meeting sering hilang atau tidak konsisten karena tersebar di banyak tempat: notes app, chat, kertas, atau hanya di ingatan. Akibatnya:

- Keputusan yang sudah disepakati sulit dilacak kembali — "kapan kita memutuskan ini, dan siapa yang setuju?"
- Action items menguap begitu meeting selesai karena tidak ada satu tempat untuk memantau statusnya lintas meeting.
- Saat meeting berjalan cepat atau pengguna menjadi peserta aktif, tidak sempat mengetik — momen penting lewat begitu saja tanpa terdokumentasi.
- Mencari "meeting yang pernah membahas X" hampir mustahil kalau isi pembicaraan tidak pernah tertulis.

**Pernyataan masalah:** pengguna membutuhkan satu aplikasi yang (a) menjadi rumah tunggal untuk semua catatan meeting tertulis, dan (b) menerima rekaman suara ketika mengetik tidak memungkinkan, lalu mengubah rekaman itu menjadi teks yang bisa dicari dan ringkasan yang bisa ditindaklanjuti — tanpa proses manual.

## 2. Tujuan Produk & Non-Tujuan

### Tujuan

1. **Satu sumber kebenaran** — semua meeting terdokumentasi di satu aplikasi: judul, tanggal, peserta, agenda, catatan markdown, dan tag.
2. **Mencatat tanpa mengetik** — rekam audio langsung dari browser, unggah, transkripsi otomatis dalam Bahasa Indonesia, tersimpan sebagai teks penuh + segmen bertimestamp.
3. **Dari rekaman menjadi tindakan** — AI menghasilkan ringkasan, daftar keputusan, dan action items yang dapat diedit manual dan dipantau lintas meeting.
4. **Temu-balik cepat** — pencarian full-text atas judul, catatan, dan transkrip, plus filter tanggal dan tag.
5. **Sederhana untuk satu orang** — MVP single-user (pemilik), dilindungi Vercel Deployment Protection (Vercel Authentication); multi-user dengan Clerk menyusul di Fase 5.

### Non-Tujuan (Out of Scope)

| Non-tujuan | Alasan |
|---|---|
| Bot yang otomatis join video meeting (Zoom/Meet/Teams) | Kompleksitas integrasi tinggi; rekaman manual via browser sudah memenuhi kebutuhan |
| Kolaborasi real-time multi-user di MVP | Target MVP adalah single-user; multi-user (Clerk) baru di Fase 5 |
| Aplikasi native iOS/Android | Web responsif cukup; PWA polish direncanakan di Fase 5 (F8) |
| Transkripsi real-time saat meeting berlangsung | Pipeline batch (rekam → upload → transkripsi) lebih sederhana dan andal |
| Manajemen proyek penuh (Gantt, sprint, dsb.) | Fokus hanya pada action items berstatus open/done |

## 3. Persona & Konteks Penggunaan

**Persona utama — "Pekerja dengan meeting rutin"**

- Bekerja hybrid; mengikuti 3–10 meeting per minggu, campuran online dan tatap muka.
- Bahasa meeting: Bahasa Indonesia dengan istilah teknis Inggris tercampur.
- Nyaman dengan markdown untuk catatan tertulis.
- Satu-satunya pengguna aplikasi pada MVP (pemilik deployment).

**Konteks penggunaan**

| Konteks | Perangkat | Perilaku |
|---|---|---|
| Meeting online (video call) | Laptop | Membuka `/meetings/new` atau `/meetings/[id]`, mengetik catatan langsung di tab Catatan sambil meeting berjalan |
| Meeting tatap muka | HP (browser mobile) | Membuka `/record`, menekan tombol rekam sekali — meeting draft berjudul "Rekaman \<tanggal\>" otomatis dibuat; melengkapi judul/peserta belakangan |
| Setelah meeting | Laptop/HP | Memicu transkripsi & ringkasan AI, mengoreksi hasil, menandai action items |
| Persiapan meeting berikutnya | Laptop | Mencari meeting lama via `/search`, memeriksa action items open di dashboard `/` |

## 4. User Stories & Acceptance Criteria

### F1 — CRUD Meeting Tulisan

> Sebagai pengguna, saya ingin membuat, melihat, mengubah, dan menghapus catatan meeting tertulis (judul, tanggal, peserta, agenda, catatan markdown, tag) agar semua meeting terdokumentasi rapi di satu tempat.

Acceptance criteria:

- [ ] Form `/meetings/new` menyimpan meeting via Server Action `createMeeting` ke tabel `meetings` dengan kolom `title`, `meeting_date`, `location`, `participants`, `agenda`, `notes_md`; `title` dan `meeting_date` wajib diisi (validasi Zod).
- [ ] `/meetings` menampilkan daftar semua meeting terurut `meeting_date` menurun, dengan filter.
- [ ] `/meetings/[id]` menampilkan detail meeting dengan tab: Catatan | Rekaman & Transkrip | Ringkasan | Action Items; kolom `notes_md` dirender sebagai markdown.
- [ ] `/meetings/[id]/edit` mengubah meeting via `updateMeeting`; kolom `updated_at` terisi setiap perubahan.
- [ ] `deleteMeeting` menghapus meeting beserta seluruh turunannya (recordings, transcripts, summaries, action_items, meeting_tags) via `ON DELETE CASCADE` — tidak ada row yatim tersisa.
- [ ] Tag dapat ditambahkan/dilepas via `addTag`/`removeTag`; nama tag unik (constraint `UNIQUE` di `tags.name`); relasi tersimpan di `meeting_tags`.

### F2 — Rekam Audio di Browser

> Sebagai pengguna, saya ingin merekam suara meeting langsung dari browser dan melampirkannya ke meeting agar saya tetap punya dokumentasi saat tidak sempat mengetik.

Acceptance criteria:

- [ ] Perekaman memakai MediaRecorder dengan format `audio/webm;codecs=opus`, berfungsi di Chrome desktop dan Chrome/Safari mobile.
- [ ] Upload memakai client upload `@vercel/blob/client` (fungsi `upload` dengan `handleUploadUrl` menunjuk ke `POST /api/recordings/upload`) — file audio tidak melewati serverless function.
- [ ] File tersimpan di Vercel Blob dengan `access: 'private'` dan pathname berpola `recordings/{meetingId}/{timestamp}.webm`.
- [ ] Callback `onUploadCompleted` membuat row `recordings` berstatus `uploaded` dengan `blob_url`, `blob_pathname`, `mime_type`, `size_bytes`, `duration_seconds` terisi.
- [ ] Halaman `/record` otomatis membuat meeting draft berjudul "Rekaman \<tanggal\>" lalu memulai alur rekam tanpa langkah tambahan.
- [ ] Playback berjalan melalui `GET /api/recordings/[id]/audio` yang men-stream file dari Blob private (server memakai `get()` dari `@vercel/blob`) — `blob_url` privat tidak pernah diekspos langsung ke browser.

### F3 — Transkripsi Otomatis

> Sebagai pengguna, saya ingin rekaman otomatis ditranskripsi menjadi teks bertimestamp agar isi pembicaraan bisa dibaca dan dicari.

Acceptance criteria:

- [ ] `POST /api/recordings/[id]/transcribe` menjalankan `experimental_transcribe` (Vercel AI SDK v6) dengan model `whisper-1` via `@ai-sdk/openai`, `language: 'id'`; route mendeklarasikan `export const maxDuration = 300`.
- [ ] Status di `recordings.status` bertransisi `uploaded` → `transcribing` → `transcribed`, atau `failed` dengan `error_message` terisi bila gagal.
- [ ] Endpoint idempoten: request saat status `transcribing` atau `transcribed` dibalas HTTP 409, tanpa transkripsi ganda.
- [ ] Hasil tersimpan sebagai satu row `transcripts` per rekaman (constraint `UNIQUE` di `recording_id`): `text` (teks penuh), `segments` (array objek `{start, end, text}` dalam detik), `language`, `model`.
- [ ] Selama status `transcribing`, client melakukan polling `GET /api/recordings/[id]` tiap 3 detik dan UI menampilkan progres; polling berhenti saat status final.
- [ ] Segmen bertimestamp ditampilkan di tab Rekaman & Transkrip dan dapat diklik untuk melompat ke posisi audio terkait.

### F4 — Ringkasan AI per Meeting

> Sebagai pengguna, saya ingin AI meringkas meeting dan mengekstrak keputusan serta action items agar saya tidak perlu menulis notulen manual.

Acceptance criteria:

- [ ] `POST /api/meetings/[id]/summarize` memakai `generateObject` (Vercel AI SDK v6) via Vercel AI Gateway dengan string model `"anthropic/claude-sonnet-5"`, input dari `notes_md` dan/atau teks transkrip.
- [ ] Hasil tersimpan di `summaries` (`summary_md` markdown, `decisions` array string, `model`) — satu row per meeting (constraint `UNIQUE` di `meeting_id`); pemanggilan ulang menimpa ringkasan lama (upsert).
- [ ] Action items hasil AI tersimpan sebagai rows `action_items` dengan `source` = `ai`, lengkap dengan `description`, `assignee`, `due_date` bila terdeteksi.
- [ ] Seluruh hasil dapat diedit manual setelah digenerate: ringkasan & keputusan via `updateSummary`, action items via `updateActionItem`; suntingan manual tersimpan dan tidak hilang di-refresh.
- [ ] Ringkasan tampil di tab Ringkasan pada `/meetings/[id]` dalam waktu wajar (target < 60 detik untuk transkrip meeting 1 jam).

### F5 — Action Items Tracker Lintas Meeting

> Sebagai pengguna, saya ingin melihat dan mengelola semua action items dari seluruh meeting di satu tempat agar tidak ada tindak lanjut yang terlewat.

Acceptance criteria:

- [ ] Action item dapat dibuat manual (`createActionItem`, `source` = `manual`), diubah (`updateActionItem`), dan dihapus (`deleteActionItem`).
- [ ] Setiap action item memiliki `description` (wajib), `assignee`, `due_date`, dan `status` bernilai `open` atau `done` (default `open`).
- [ ] Status dapat di-toggle open ↔ done dari tab Action Items di `/meetings/[id]` maupun dari dashboard `/` dalam satu klik.
- [ ] Dashboard `/` menampilkan daftar gabungan action items berstatus `open` lintas semua meeting, terurut `due_date`, masing-masing menaut ke meeting asalnya.
- [ ] Action item hasil AI (`source` = `ai`) dan manual (`source` = `manual`) dapat dibedakan secara visual.

### F6 — Pencarian Full-Text

> Sebagai pengguna, saya ingin mencari meeting berdasarkan judul, isi catatan, atau isi transkrip, dengan filter tanggal dan tag, agar saya bisa menemukan kembali pembahasan lama dalam hitungan detik.

Acceptance criteria:

- [ ] `GET /api/search?q=&tag=&from=&to=` mengembalikan hasil gabungan dari `meetings` dan `transcripts`; setiap hasil menaut ke `/meetings/[id]` terkait.
- [ ] Pencarian memakai kolom generated tsvector bernama `search` (konfigurasi `'simple'`) di `meetings` (dari `title` + `notes_md`) dan `transcripts` (dari `text`), didukung GIN index; substring match dilengkapi `pg_trgm` + `ILIKE`.
- [ ] Kata kunci yang hanya muncul di transkrip (tidak di judul/catatan) tetap menemukan meeting-nya.
- [ ] Filter `tag`, `from`, `to` dapat dikombinasikan dengan `q` dan mempersempit hasil dengan benar.
- [ ] Halaman `/search` menampilkan hasil dengan cuplikan (snippet) yang menyorot kata kunci; respons < 1 detik untuk ratusan meeting.

### F7 — Dashboard

> Sebagai pengguna, saya ingin melihat ringkasan aktivitas — meeting terbaru, action items open, dan statistik ringan — begitu membuka aplikasi, agar langsung tahu apa yang perlu ditindaklanjuti.

Acceptance criteria:

- [ ] Halaman `/` menampilkan daftar meeting terbaru (menaut ke `/meetings/[id]`), daftar action items berstatus `open`, dan statistik ringan (mis. jumlah meeting bulan ini, jumlah action items open, total durasi rekaman).
- [ ] Tersedia shortcut ke `/meetings/new` dan `/record` maksimal satu klik dari dashboard.
- [ ] Dashboard memuat < 2 detik pada koneksi normal.

### F8 — Fitur Lanjutan (Fase 5)

> Sebagai pengguna, saya ingin mengekspor meeting ke Markdown/PDF, membuka akses multi-user dengan login, dan memasang aplikasi seperti app native, agar Mitu matang untuk pemakaian jangka panjang.

Acceptance criteria:

- [ ] Export satu meeting (catatan + transkrip + ringkasan + action items) ke file Markdown dan PDF yang utuh dan rapi.
- [ ] Autentikasi Clerk menggantikan Vercel Deployment Protection; setiap data terikat ke user pemiliknya dan tidak bocor antar akun.
- [ ] PWA: aplikasi dapat di-install ke home screen dan shell UI tetap terbuka saat offline.

## 5. Prioritas MoSCoW & Pemetaan ke Roadmap

### Prioritas MoSCoW

| Prioritas | Fitur | Alasan |
|---|---|---|
| **Must have** | F1, F2, F3 | Inti nilai produk: dua bentuk pencatatan (tulisan + lisan yang ditranskripsi). Tanpa ini Mitu tidak menyelesaikan masalah utamanya |
| **Should have** | F4, F5 | Mengubah transkrip mentah menjadi ringkasan dan tindak lanjut — pembeda utama dari sekadar recorder |
| **Could have** | F6, F7 | Temu-balik dan overview; sangat bernilai setelah data menumpuk, tetapi aplikasi tetap berguna tanpanya di minggu-minggu awal |
| **Won't have (rilis ini)** | F8 | Export, Clerk auth multi-user, dan PWA ditunda ke Fase 5 — tidak menghalangi pemakaian single-user |

### Pemetaan Fitur → Fase Roadmap

| Fase | Nama | Fitur | Cakupan singkat |
|---|---|---|---|
| Fase 0 | Fondasi | — | git init, scaffold Next.js, vercel link, integrasi Neon + Blob + kunci AI, deploy pertama |
| Fase 1 | Catatan tulisan (MVP) | F1 | Skema DB + migrasi, CRUD meeting, halaman `/meetings`, `/meetings/new`, `/meetings/[id]`, `/meetings/[id]/edit` |
| Fase 2 | Rekaman & transkripsi | F2, F3 | `/record`, pipeline upload Blob + transkripsi |
| Fase 3 | Kecerdasan | F4, F5 | Ringkasan AI + action items |
| Fase 4 | Temu-balik | F6, F7 | Pencarian `/search` + dashboard `/` |
| Fase 5 | Pematangan | F8 | Export, Clerk auth, PWA polish |

## 6. Metrik Keberhasilan

| Metrik | Target | Cara mengukur |
|---|---|---|
| Cakupan dokumentasi | 100% meeting kerja pengguna tercatat di Mitu (tulisan, rekaman, atau keduanya) | Bandingkan jumlah row `meetings` per minggu dengan kalender pengguna |
| Kecepatan transkripsi | Transkrip tersedia < 5 menit setelah upload selesai untuk rekaman berdurasi 1 jam | Selisih `transcripts.created_at` − `recordings.created_at` |
| Keandalan pipeline | ≥ 95% rekaman berakhir berstatus `transcribed` (bukan `failed`) tanpa intervensi | Rasio status di tabel `recordings` |
| Kecepatan ringkasan | Ringkasan + action items tersedia < 60 detik setelah dipicu | Waktu respons `POST /api/meetings/[id]/summarize` |
| Efektivitas pencarian | Kata kunci yang hanya ada di transkrip menemukan meeting terkait pada halaman pertama hasil | Uji sampel kueri di `/search` |
| Tindak lanjut | ≥ 80% action items berpindah ke `done` atau diperbarui dalam 14 hari sejak dibuat | Kueri `action_items` berdasarkan `status` dan `updated_at` |
| Gesekan input lisan | Dari membuka `/record` sampai rekaman mulai berjalan ≤ 2 interaksi (izin mikrofon + tombol rekam) | Uji manual alur `/record` |

## 7. Risiko Produk & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Akurasi transkripsi menurun pada Bahasa Indonesia campur Inggris (code-switching), istilah teknis, atau audio berisik | Transkrip sulit dibaca; pencarian meleset | Set `language: 'id'` pada `whisper-1`; simpan segmen bertimestamp agar mudah diverifikasi terhadap audio; pencarian dilengkapi `pg_trgm` + `ILIKE` yang toleran terhadap salah eja; ringkasan AI dapat diedit manual (F4) sehingga kesalahan transkrip tidak menjalar ke notulen final |
| Privasi rekaman — suara peserta lain terekam | Masalah etika/hukum jika direkam tanpa izin | Kebijakan pemakaian: selalu minta izin peserta sebelum merekam; file audio disimpan `access: 'private'` di Vercel Blob dan hanya dapat diputar via route server `GET /api/recordings/[id]/audio`; aplikasi dilindungi Vercel Deployment Protection (Vercel Authentication) pada MVP; `deleteMeeting` menghapus data turunan via cascade |
| Biaya API AI (transkripsi per menit audio + ringkasan per token) membengkak | Biaya bulanan tidak terkendali | Transkripsi dan ringkasan hanya berjalan on-demand (dipicu eksplisit, bukan otomatis massal); endpoint transkripsi idempoten (409 bila sudah `transcribing`/`transcribed`) mencegah pemrosesan ganda; ringkasan per meeting di-upsert, bukan menumpuk; single-user membuat volume terprediksi |
| Ketergantungan provider AI (OpenAI untuk transkripsi, Anthropic via Gateway untuk ringkasan) | Perubahan harga/ketersediaan model mengganggu fitur inti | Abstraksi Vercel AI SDK v6 membuat model mudah ditukar; ringkasan sudah lewat Vercel AI Gateway (ganti string model tanpa ubah kode); rencana migrasi transkripsi ke Gateway begitu Gateway mendukung transkripsi audio, sehingga cukup satu kredensial; kolom `model` di `transcripts` dan `summaries` mencatat model yang dipakai untuk audit |
| Durasi transkripsi melebihi batas eksekusi function untuk rekaman panjang | Transkripsi gagal di tengah jalan | `export const maxDuration = 300` pada route transkripsi (Fluid Compute); status `failed` + `error_message` tersimpan sehingga pengguna bisa memicu ulang; ukuran file tidak membebani function karena upload memakai client upload langsung ke Blob |
| Kehilangan rekaman karena gagal upload dari browser (koneksi mobile putus) | Momen meeting hilang permanen | Client upload `@vercel/blob/client` dengan `handleUploadUrl` meminimalkan titik gagal server; row `recordings` baru dibuat pada `onUploadCompleted` sehingga tidak ada row menggantung tanpa file; UI menampilkan status upload dan menahan rekaman di memori browser sampai upload dikonfirmasi |
