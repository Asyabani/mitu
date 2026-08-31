# UI/UX — Mitu

Dokumen ini menetapkan prinsip UX, peta navigasi, layout global, spesifikasi tiap halaman, interaksi kunci, aksesibilitas, dan copywriting UI untuk Mitu. Referensi terkait: struktur data di 03-data-model.md, kontrak API di 04-api-spec.md, dan urutan pengerjaan di 09-roadmap.md.

## 1. Prinsip UX

1. **Tercepat untuk mencatat.** Dari halaman mana pun, maksimal 2 klik untuk mulai menulis (`Meeting Baru` → form `/meetings/new`) atau mulai merekam (`Rekam` → `/record`). Kedua tombol aksi cepat selalu terlihat di layout global.
2. **Ramah mobile.** Skenario utama F2 adalah merekam dari HP saat meeting tatap muka: layout mobile-first, kontrol recorder besar di jempol, bottom-nav, dan tidak ada interaksi yang bergantung pada hover.
3. **Seluruh UI berbahasa Indonesia.** Semua label, pesan, empty state, dan konfirmasi memakai Bahasa Indonesia (lihat bagian 7). Identifier kode tetap bahasa Inggris.
4. **Status selalu jelas.** Proses async (upload, transkripsi status `uploaded | transcribing | transcribed | failed`, generate ringkasan) selalu punya indikator visual — badge status, progress, atau skeleton — tidak pernah layar diam tanpa kabar.
5. **Hasil AI bisa diedit.** Ringkasan, decisions, dan action items hasil AI (F4) selalu bisa diubah manual; UI tidak memperlakukan output AI sebagai final.

## 2. Peta Navigasi

```mermaid
flowchart TD
    home["/ (dashboard)"]
    meetings["/meetings"]
    meetingNew["/meetings/new"]
    meetingDetail["/meetings/[id]"]
    meetingEdit["/meetings/[id]/edit"]
    record["/record"]
    search["/search"]
    settings["/settings"]

    home -->|"Meeting Baru"| meetingNew
    home -->|"Rekam"| record
    home -->|"kartu meeting terbaru"| meetingDetail
    home -->|"lihat semua"| meetings
    home -->|"action item"| meetingDetail

    meetings -->|"klik baris"| meetingDetail
    meetings -->|"Meeting Baru"| meetingNew
    meetingNew -->|"simpan (createMeeting)"| meetingDetail
    meetingDetail -->|"Edit"| meetingEdit
    meetingEdit -->|"simpan (updateMeeting)"| meetingDetail
    meetingDetail -->|"hapus (deleteMeeting)"| meetings

    record -->|"selesai → meeting draft"| meetingDetail
    search -->|"klik hasil"| meetingDetail

    home --- search
    home --- settings
```

Sidebar/bottom-nav menautkan langsung ke `/`, `/meetings`, `/record`, `/search`, `/settings`. Halaman `/meetings/new`, `/meetings/[id]`, dan `/meetings/[id]/edit` dicapai dari konteks (tombol aksi atau klik item), bukan dari navigasi utama.

## 3. Layout Global

| Elemen | Desktop (≥ 1024px) | Mobile (< 1024px) |
|---|---|---|
| Navigasi | Sidebar kiri tetap (ikon + label): Dashboard, Meeting, Rekam, Cari, Pengaturan | Bottom-nav 5 ikon dengan label yang sama |
| Aksi cepat | Dua tombol di atas sidebar: `Meeting Baru` (variant default) dan `Rekam` (variant destructive, ikon mic) | FAB `Rekam` di kanan bawah (di atas bottom-nav) + tombol `Meeting Baru` di header halaman |
| Header konten | Judul halaman + breadcrumb sederhana + aksi kontekstual | Judul halaman + aksi kontekstual |
| Notifikasi | Toast (shadcn/ui `sonner`) di kanan bawah | Toast di atas bottom-nav |

Aturan: tombol `Meeting Baru` dan `Rekam` selalu terlihat tanpa scroll di semua halaman — inilah jaminan "2 klik" pada Prinsip 1.

## 4. Spesifikasi per Halaman

### 4.1 `/` — Dashboard (F7)

- **Tujuan:** ringkasan cepat: apa meeting terakhir, apa yang harus dikerjakan.
- **Konten utama:** 3 kartu statistik (jumlah meeting bulan ini, action items `open`, total jam rekaman), daftar 5 meeting terbaru, daftar action items `open` lintas meeting (F5) dengan checkbox toggle.
- **Komponen shadcn/ui:** `card`, `button`, `badge` (tag & status), `checkbox`, `separator`, `skeleton`.
- **Empty state:** ilustrasi ringan + "Belum ada meeting. Mulai dengan menulis catatan atau merekam." + dua tombol `Meeting Baru` dan `Rekam`.
- **Loading state:** `skeleton` untuk 3 kartu statistik dan 5 baris daftar.
- **Error state:** `alert` variant destructive "Gagal memuat dashboard." + tombol `Coba Lagi`.

```text
+------------------------------------------------------------+
| Mitu           [ + Meeting Baru ]  [ ● Rekam ]             |
|------------------------------------------------------------|
| [ 4 meeting   ] [ 7 action item ] [ 2,5 jam    ]           |
| [ bulan ini   ] [ open          ] [ rekaman    ]           |
|------------------------------------------------------------|
| Meeting Terbaru              | Action Items Open           |
| > Sprint Planning  21 Agu    | [ ] Kirim laporan — Andi    |
| > 1-on-1 Budi      20 Agu    | [ ] Update deck  — saya     |
| > Rekaman 19 Agu   19 Agu    | [ ] Review PR    — Sari     |
| (Lihat semua ->)             | (Lihat semua ->)            |
+------------------------------------------------------------+
```

### 4.2 `/meetings` — Daftar Meeting

- **Tujuan:** menelusuri semua meeting, dengan filter cepat.
- **Konten utama:** tabel/daftar meeting (judul, `meeting_date`, jumlah peserta, tag, indikator ada-rekaman); filter tag (`select` multi) dan rentang tanggal (`popover` + `calendar` mode range); urut default `meeting_date` terbaru.
- **Aksi per baris:** tombol `⋮` di ujung kanan tiap baris membuka menu berisi `Buka`, `Edit`, dan `Hapus`. `Hapus` memunculkan `alert-dialog` konfirmasi yang menyebut judul meeting, lalu memanggil `deleteMeeting` dan memuat ulang daftar **tanpa pindah halaman**. Pada kartu mobile, tombol `⋮` dirender di luar `Link` pembungkus kartu agar mengkliknya tidak ikut membuka meeting.
- **Komponen shadcn/ui:** `table` (desktop) / `card` list (mobile), `badge`, `select`, `popover`, `calendar`, `button`, `input` (filter judul cepat), `skeleton`, `dropdown-menu` + `alert-dialog` (aksi per baris).
- **Empty state:** tanpa filter → "Belum ada meeting." + tombol `Meeting Baru`; dengan filter aktif → "Tidak ada meeting yang cocok dengan filter." + tombol `Hapus Filter`.
- **Loading state:** `skeleton` 8 baris tabel.
- **Error state:** `alert` "Gagal memuat daftar meeting." + `Coba Lagi`.

```text
+------------------------------------------------------------+
| Meeting                          [ + Meeting Baru ]        |
| [cari judul...] [Tag v] [Tanggal v]                        |
|------------------------------------------------------------|
| Judul              | Tanggal   | Tag         | Rekaman     |
| Sprint Planning    | 21 Agu    | (sprint)    |  ♪          |
| 1-on-1 Budi        | 20 Agu    | (1on1)      |             |
| Rekaman 19 Agu     | 19 Agu    | (draft)     |  ♪          |
+------------------------------------------------------------+
```

### 4.3 `/meetings/new` — Form Meeting Baru (F1)

- **Tujuan:** membuat meeting tulisan secepat mungkin; hanya `title` dan `meeting_date` yang wajib.
- **Konten utama:** form — judul (`input`), tanggal & jam (`popover` + `calendar` + input jam), lokasi (`input`), peserta (input chip → `participants` array string), agenda (`textarea`), catatan markdown (editor bagian 5b), tag (combobox `command` + `badge`, bisa buat tag baru via `addTag`). Submit memanggil Server Action `createMeeting`, lalu redirect ke `/meetings/[id]`.
- **Komponen shadcn/ui:** `input`, `textarea`, `calendar`, `popover`, `command`, `badge`, `button`, `form` (react-hook-form + Zod), `sonner`.
- **Empty state:** tidak relevan (form).
- **Loading state:** tombol simpan berstatus pending ("Menyimpan…", disabled) selama Server Action berjalan.
- **Error state:** error validasi Zod inline per field; error server → toast "Gagal menyimpan meeting." (input tidak hilang).

### 4.4 `/meetings/[id]` — Detail Meeting

- **Tujuan:** pusat kerja satu meeting: baca/lengkapi catatan, kelola rekaman, ringkasan, action items.
- **Konten utama:** header (judul, `meeting_date`, lokasi, peserta sebagai `badge`, tag, tombol `Edit` dan tombol `Hapus Meeting`), lalu `tabs` dengan 4 tab: **Catatan | Rekaman & Transkrip | Ringkasan | Action Items** (detail interaksi di bagian 5c–5e).
- **Komponen shadcn/ui:** `tabs`, `card`, `badge`, `button`, `alert-dialog` (konfirmasi hapus → `deleteMeeting`), `checkbox`, `table` (action items), `dialog` (tambah/edit action item), `progress`, `skeleton`, `sonner`.
- **Empty state per tab:** Catatan → "Belum ada catatan." + tombol `Tulis Catatan`; Rekaman → "Belum ada rekaman." + tombol `Rekam untuk Meeting Ini` (ke `/record` dengan konteks meeting); Ringkasan → "Belum ada ringkasan." + tombol `Buat Ringkasan AI` (disabled + keterangan bila belum ada catatan maupun transkrip); Action Items → "Belum ada action item." + tombol `Tambah Action Item`.
- **Loading state:** `skeleton` header + isi tab; saat transkripsi berjalan, badge `Ditranskripsi…` + `progress` indeterminate.
- **Error state:** meeting tidak ditemukan → halaman 404 "Meeting tidak ditemukan." + tautan kembali ke `/meetings`; kegagalan aksi → toast; `status = 'failed'` pada recording → `alert` destructive berisi `error_message` + tombol `Coba Transkripsi Ulang` (POST `/api/recordings/[id]/transcribe`).

> Spesifikasi ini semula menaruh `Hapus` di dalam menu `⋮`, dan implementasinya bahkan menaruhnya hanya di halaman edit — sehingga menghapus meeting butuh tiga langkah dan terbaca seolah fiturnya belum ada. Sekarang `Hapus Meeting` menjadi tombol yang terlihat langsung di header, memakai varian `outline` dengan teks `destructive` agar tegas tanpa mendominasi halaman yang paling sering dibuka.

```text
+------------------------------------------------------------+
| Sprint Planning              [ Edit ] [ ⋮ ]                |
| 21 Agu 2026 10:00 · Ruang A · (Andi)(Budi)(Sari)  #sprint  |
|------------------------------------------------------------|
| [Catatan] [Rekaman & Transkrip] [Ringkasan] [Action Items] |
|------------------------------------------------------------|
|  ▶ 00:00 ──●───────────── 32:10        [Transkrip selesai] |
|                                                            |
|  [00:12] Budi: Kita mulai dari review sprint kemarin...    |
|  [01:45] Sari: Backlog item pertama adalah...              |
|  [03:20] Andi: Saya usul kita prioritaskan...              |
+------------------------------------------------------------+
```

### 4.5 `/meetings/[id]/edit` — Edit Meeting

- **Tujuan:** mengubah metadata & catatan meeting yang ada.
- **Konten utama:** form identik dengan `/meetings/new`, terisi nilai saat ini; submit memanggil `updateMeeting` lalu kembali ke `/meetings/[id]`. Tag dikelola dengan `addTag` / `removeTag`.
- **Komponen shadcn/ui:** sama dengan 4.3 + `alert-dialog` bila keluar dengan perubahan belum tersimpan ("Perubahan belum disimpan. Keluar?").
- **Empty state:** tidak relevan.
- **Loading state:** `skeleton` form saat memuat data; tombol pending saat menyimpan.
- **Error state:** validasi inline; error server → toast "Gagal menyimpan perubahan."

### 4.6 `/record` — Rekam Cepat (F2)

- **Tujuan:** dari niat ke merekam dalam hitungan detik; otomatis membuat meeting draft berjudul "Rekaman <tanggal>".
- **Konten utama:** satu kartu recorder besar di tengah: tombol rekam, timer, visualisasi level; setelah selesai → progres upload → status transkripsi (detail alur di bagian 5a).
- **Komponen shadcn/ui:** `card`, `button` (ukuran besar), `progress`, `badge`, `alert`, `sonner`.
- **Empty state:** kondisi awal adalah tombol `Mulai Rekam` besar + teks "Rekaman akan dilampirkan ke meeting draft baru."
- **Loading state:** progres upload (`progress` determinate dari client upload) lalu badge status transkripsi.
- **Error state:** izin mic ditolak → `alert` dengan panduan mengaktifkan izin di browser; upload gagal → toast + tombol `Unggah Ulang` (audio masih di memori browser); transkripsi gagal → badge `Gagal` + `error_message` + `Coba Transkripsi Ulang`.

```text
+------------------------------------------+
|              Rekam Meeting               |
|                                          |
|                 12:34                    |
|          ▁▃▅▇▅▃▁▂▄▆▄▂▁  (level mic)      |
|                                          |
|      [ ⏸ Jeda ]      [ ■ Selesai ]       |
|                                          |
|  Rekaman dilampirkan ke meeting draft:   |
|  "Rekaman 21 Agu 2026"                   |
+------------------------------------------+
```

### 4.7 `/search` — Pencarian (F6)

- **Tujuan:** menemukan kembali informasi di judul, catatan, dan transkrip.
- **Konten utama:** input pencarian besar (autofocus), filter tag dan rentang tanggal; hasil memanggil `GET /api/search?q=&tag=&from=&to=` — daftar kartu hasil gabungan dari meetings dan transcripts, tiap kartu menampilkan judul meeting, tanggal, sumber kecocokan (`badge` "Catatan" / "Transkrip"), dan cuplikan dengan kata kunci di-highlight (`<mark>`).
- **Komponen shadcn/ui:** `input`, `select`, `popover`, `calendar`, `card`, `badge`, `skeleton`, `button`.
- **Empty state:** sebelum mengetik → "Cari di judul, catatan, dan transkrip."; tanpa hasil → "Tidak ada hasil untuk \"<kueri>\"." + saran melonggarkan filter.
- **Loading state:** `skeleton` 5 kartu hasil (query di-debounce 300 ms).
- **Error state:** `alert` "Pencarian gagal. Coba lagi." + tombol `Coba Lagi`.

### 4.8 `/settings` — Pengaturan

- **Tujuan:** mengatur preferensi ringan dan merapikan tag.
- **Konten utama:** dua seksi `card` — (1) Bahasa transkripsi default (`select`, default `id`, tersimpan sebagai preferensi); (2) Kelola tag: daftar `tags` (`table`: nama + jumlah meeting), ganti nama inline, hapus tag dengan `alert-dialog` via `deleteTag` (baris `meeting_tags` terkait ikut terhapus oleh cascade).
- **Komponen shadcn/ui:** `card`, `select`, `table`, `input`, `button`, `alert-dialog`, `sonner`.
- **Empty state:** seksi tag → "Belum ada tag. Tag dibuat dari form meeting."
- **Loading state:** `skeleton` daftar tag.
- **Error state:** toast per aksi, mis. "Gagal menghapus tag."

## 5. Interaksi Kunci

### 5a. Recorder di `/record`

1. Klik `Mulai Rekam` → minta izin mic (`getUserMedia`). Ditolak → `alert` panduan izin; tombol berubah `Coba Lagi`.
2. Merekam via MediaRecorder (`audio/webm;codecs=opus`): timer `mm:ss` berjalan, visualisasi level dari `AnalyserNode` (bar sederhana), tombol `Jeda`/`Lanjut` (pause/resume MediaRecorder), tombol `Selesai`.
3. Klik `Selesai` → buat meeting draft "Rekaman <tanggal>" (bila belum ada) → client upload ke Vercel Blob via `POST /api/recordings/upload` (pathname `recordings/{meetingId}/{timestamp}.webm`); tampilkan `progress` upload.
4. Upload selesai (row `recordings` berstatus `uploaded`) → otomatis `POST /api/recordings/[id]/transcribe` → UI polling `GET /api/recordings/[id]` tiap 3 detik selama status `transcribing`.
5. Badge status mengikuti kolom `status`: `uploaded` → badge abu "Terunggah"; `transcribing` → badge biru "Ditranskripsi…" (+ spinner); `transcribed` → badge hijau "Transkrip selesai" + tombol `Buka Meeting` ke `/meetings/[id]`; `failed` → badge merah "Gagal" + `error_message` + `Coba Transkripsi Ulang`.
6. Pengguna boleh meninggalkan halaman setelah upload selesai; status tetap terlihat di tab Rekaman & Transkrip meeting terkait.

### 5b. Editor Catatan Markdown

- `textarea` monospace dengan toggle dua mode (`tabs` kecil): **Tulis | Pratinjau**. Pratinjau merender `notes_md` sebagai markdown (heading, list, checkbox, tabel).
- Toolbar minimal: bold, italic, heading, list — menyisipkan sintaks markdown di posisi kursor.
- Di `/meetings/[id]` tab Catatan: tampilan baca (markdown ter-render) + tombol `Edit Catatan` yang membuka editor inline; simpan via `updateMeeting`.

### 5c. Tab di `/meetings/[id]`

Empat tab: **Catatan | Rekaman & Transkrip | Ringkasan | Action Items** (komponen `tabs`, state tab di query string agar bisa ditautkan).

Tab **Rekaman & Transkrip**: per recording — player `<audio>` dengan `src` `GET /api/recordings/[id]/audio` (stream dari Blob private), badge status, durasi, dan ukuran file. Di bawahnya transkrip dari `transcripts.text` yang dirender per segmen `segments` (`{start, end, text}`); tiap timestamp `[mm:ss]` adalah tombol — klik → `audio.currentTime = start` lalu play. Segmen yang sedang diputar di-highlight mengikuti `timeupdate`.

### 5d. Tombol "Buat Ringkasan AI" (tab Ringkasan)

- Klik → `POST /api/meetings/[id]/summarize`; tombol pending "Membuat ringkasan…" + `skeleton` area hasil.
- Selesai → tampilkan `summary_md` (markdown), daftar `decisions`, dan action items baru (`source = 'ai'`, ditandai badge "AI") di tab Action Items.
- Jika `summaries` untuk meeting ini sudah ada, tombol berbunyi `Buat Ulang Ringkasan` dan memunculkan `alert-dialog`: "Ringkasan lama akan ditimpa. Lanjutkan?" (perilaku upsert).
- Ringkasan & decisions bisa diedit manual (tombol `Edit` → editor markdown + daftar decisions; simpan via `updateSummary`).

### 5e. Checklist Action Items

- Daftar action item (tab Action Items dan dashboard): `checkbox` per baris toggle `status` `open` ⇄ `done` via `updateActionItem`, optimistic update + rollback bila gagal (toast).
- Baris menampilkan `description`, `assignee`, `due_date` (merah bila lewat dan masih `open`), badge sumber "AI"/"Manual".
- `dialog` tambah/edit (deskripsi, assignee, due date via `calendar`) memakai `createActionItem`/`updateActionItem`; hapus via menu baris → `deleteActionItem` dengan `alert-dialog`.

## 6. Aksesibilitas & Responsive

- **Target sentuh ≥ 44×44 px** untuk semua kontrol interaktif; kontrol recorder utama minimal 64 px.
- **Kontras** memenuhi WCAG AA (≥ 4,5:1 teks normal); status tidak mengandalkan warna saja — badge selalu berlabel teks ("Gagal", bukan hanya merah).
- **Keyboard & screen reader:** semua aksi bisa diakses Tab/Enter dengan focus ring terlihat (default shadcn/ui dipertahankan); timer & perubahan status transkripsi diumumkan via `aria-live="polite"`; timestamp transkrip adalah `<button>` dengan `aria-label` "Lompat ke menit X"; dialog memakai focus-trap bawaan Radix.
- **Breakpoint utama (Tailwind):** `< 640px` satu kolom + bottom-nav + tabel jadi kartu; `640–1023px` satu kolom lebar + bottom-nav; `≥ 1024px` sidebar + konten maks 2 kolom (dashboard); `≥ 1280px` lebar konten maksimum 1200 px.
- **Preferensi gerak:** hormati `prefers-reduced-motion` — visualisasi level mic diganti indikator statis "Merekam…".

## 7. Copywriting UI

| Konteks | Teks Bahasa Indonesia |
|---|---|
| Tombol aksi cepat | `Meeting Baru`, `Rekam` |
| Tombol simpan / batal | `Simpan`, `Batal` |
| Tombol form pending | `Menyimpan…` |
| Recorder | `Mulai Rekam`, `Jeda`, `Lanjut`, `Selesai` |
| Konfirmasi hapus meeting | "Hapus meeting ini? Rekaman, transkrip, ringkasan, dan action items ikut terhapus. Tindakan ini tidak bisa dibatalkan." — `Hapus` / `Batal` |
| Konfirmasi timpa ringkasan | "Ringkasan lama akan ditimpa. Lanjutkan?" — `Buat Ulang` / `Batal` |
| Status rekaman (`status`) | `uploaded` → "Terunggah"; `transcribing` → "Ditranskripsi…"; `transcribed` → "Transkrip selesai"; `failed` → "Gagal" |
| Error transkripsi gagal | "Transkripsi gagal: <error_message>. Coba lagi atau periksa file rekaman." + tombol `Coba Transkripsi Ulang` |
| Error izin mic | "Mitu butuh akses mikrofon untuk merekam. Izinkan akses mic di pengaturan browser, lalu coba lagi." |
| Error upload | "Unggahan gagal. Periksa koneksi lalu coba lagi." + tombol `Unggah Ulang` |
| Empty state dashboard | "Belum ada meeting. Mulai dengan menulis catatan atau merekam." |
| Empty state daftar meeting | "Belum ada meeting." / "Tidak ada meeting yang cocok dengan filter." |
| Empty state catatan | "Belum ada catatan." |
| Empty state rekaman | "Belum ada rekaman." |
| Empty state ringkasan | "Belum ada ringkasan." |
| Empty state action items | "Belum ada action item." |
| Empty state pencarian | "Tidak ada hasil untuk \"<kueri>\"." |
| Toast sukses | "Meeting disimpan.", "Ringkasan dibuat.", "Action item diperbarui." |
| Toast gagal generik | "Terjadi kesalahan. Coba lagi." |

Aturan gaya: kalimat pendek, kata kerja di depan untuk tombol, tanpa tanda seru pada pesan error, istilah produk konsisten ("meeting", "rekaman", "transkrip", "ringkasan", "action item", "tag").
