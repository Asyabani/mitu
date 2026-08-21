# Model Data Mitu

Dokumen ini mendefinisikan skema database Mitu di Neon Postgres, diakses lewat Drizzle ORM (driver `@neondatabase/serverless` + `drizzle-orm/neon-http`). Model berpusat pada tabel `meetings`: satu meeting punya banyak `recordings` (rekaman audio), setiap rekaman punya paling banyak satu `transcripts`, satu meeting punya paling banyak satu `summaries` (ringkasan AI) dan banyak `action_items`. Tag bersifat many-to-many lewat tabel penghubung `meeting_tags`. Semua relasi anak memakai `ON DELETE CASCADE` sehingga menghapus meeting membersihkan seluruh turunannya. Pencarian full-text ditangani kolom generated `tsvector` bernama `search` di `meetings` dan `transcripts`.

```mermaid
erDiagram
    meetings ||--o{ meeting_tags : "punya"
    tags ||--o{ meeting_tags : "dipakai"
    meetings ||--o{ recordings : "punya"
    recordings ||--o| transcripts : "menghasilkan"
    meetings ||--o| summaries : "diringkas"
    meetings ||--o{ action_items : "punya"

    meetings {
        uuid id PK
        text title
        timestamptz meeting_date
        text location
        jsonb participants
        text agenda
        text notes_md
        tsvector search "generated"
        timestamptz created_at
        timestamptz updated_at
    }
    tags {
        uuid id PK
        text name UK
    }
    meeting_tags {
        uuid meeting_id PK, FK
        uuid tag_id PK, FK
    }
    recordings {
        uuid id PK
        uuid meeting_id FK
        text blob_url
        text blob_pathname
        text mime_type
        bigint size_bytes
        integer duration_seconds
        text status
        text error_message
        timestamptz created_at
    }
    transcripts {
        uuid id PK
        uuid recording_id FK, UK
        text language
        text text
        jsonb segments
        text model
        tsvector search "generated"
        timestamptz created_at
    }
    summaries {
        uuid id PK
        uuid meeting_id FK, UK
        text summary_md
        jsonb decisions
        text model
        timestamptz created_at
        timestamptz updated_at
    }
    action_items {
        uuid id PK
        uuid meeting_id FK
        text description
        text assignee
        date due_date
        text status
        text source
        timestamptz created_at
        timestamptz updated_at
    }
```

## Definisi tabel

### meetings

Entitas inti: satu baris per meeting, baik yang dibuat manual lewat `/meetings/new` maupun draft otomatis dari `/record` (judul "Rekaman <tanggal>").

| Kolom | Tipe | Constraint / Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `title` | `text` | NOT NULL | Judul meeting |
| `meeting_date` | `timestamptz` | NOT NULL | Waktu meeting berlangsung |
| `location` | `text` | nullable | Lokasi/ruang/link call |
| `participants` | `jsonb` | default `'[]'` | Array string nama peserta |
| `agenda` | `text` | nullable | Agenda meeting |
| `notes_md` | `text` | nullable | Catatan dalam markdown (F1) |
| `search` | `tsvector` | GENERATED ALWAYS AS ... STORED | Dari `title` + `notes_md`, konfigurasi `'simple'`; GIN index |
| `created_at` | `timestamptz` | default `now()` | |
| `updated_at` | `timestamptz` | nullable | Di-set aplikasi saat update |

### tags

Master tag; dikelola di halaman `/settings`.

| Kolom | Tipe | Constraint / Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `name` | `text` | UNIQUE, NOT NULL | Nama tag, unik global |

### meeting_tags

Tabel penghubung many-to-many meeting–tag.

| Kolom | Tipe | Constraint / Default | Keterangan |
|---|---|---|---|
| `meeting_id` | `uuid` | FK → `meetings.id` ON DELETE CASCADE, bagian PK | |
| `tag_id` | `uuid` | FK → `tags.id` ON DELETE CASCADE, bagian PK | |
| — | — | PRIMARY KEY (`meeting_id`, `tag_id`) | Mencegah duplikasi pasangan |

### recordings

Metadata file audio di Vercel Blob (access `private`). Baris dibuat oleh callback `onUploadCompleted` di `POST /api/recordings/upload` dengan status `uploaded`.

| Kolom | Tipe | Constraint / Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `meeting_id` | `uuid` | FK → `meetings.id` ON DELETE CASCADE, NOT NULL | Meeting pemilik rekaman |
| `blob_url` | `text` | NOT NULL | URL Blob (private, tidak bisa diakses langsung dari browser) |
| `blob_pathname` | `text` | NOT NULL, **UNIQUE** | Konvensi: `recordings/{meetingId}/{timestamp}.{ext}` (webm/m4a/ogg sesuai mime); dipakai untuk `del()`. UNIQUE menjamin idempotensi jalur ganda `onUploadCompleted` vs `POST /api/recordings/confirm` |
| `mime_type` | `text` | nullable | Umumnya `audio/webm;codecs=opus`; Safari menghasilkan `audio/mp4` |
| `size_bytes` | `bigint` | nullable | Ukuran file |
| `duration_seconds` | `integer` | nullable | Durasi rekaman |
| `status` | `text` | NOT NULL, default `'uploaded'` | `uploaded` \| `transcribing` \| `transcribed` \| `failed` |
| `transcribing_started_at` | `timestamptz` | nullable | Diisi saat klaim transkripsi; klaim `transcribing` basi (> 10 menit) boleh direbut ulang |
| `error_message` | `text` | nullable | Diisi saat status `failed` |
| `created_at` | `timestamptz` | default `now()` | |

### transcripts

Hasil transkripsi satu rekaman (whisper-1 via `experimental_transcribe`). Relasi 1:1 ke `recordings` dijaga oleh UNIQUE pada `recording_id`.

| Kolom | Tipe | Constraint / Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `recording_id` | `uuid` | FK → `recordings.id` ON DELETE CASCADE, UNIQUE, NOT NULL | Satu transkrip per rekaman |
| `language` | `text` | default `'id'` | Bahasa transkripsi |
| `text` | `text` | NOT NULL | Teks transkrip penuh |
| `segments` | `jsonb` | nullable | Array objek `{start, end, text}`, satuan detik |
| `model` | `text` | nullable | Model yang dipakai, mis. `whisper-1` |
| `search` | `tsvector` | GENERATED ALWAYS AS ... STORED | Dari `text`, konfigurasi `'simple'`; GIN index |
| `created_at` | `timestamptz` | default `now()` | |

### summaries

Ringkasan AI per meeting (`generateObject`, model `anthropic/claude-sonnet-5`). `POST /api/meetings/[id]/summarize` melakukan upsert (menimpa ringkasan lama); UNIQUE pada `meeting_id` menjamin satu ringkasan per meeting. Bisa diedit manual lewat Server Action `updateSummary`.

| Kolom | Tipe | Constraint / Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `meeting_id` | `uuid` | FK → `meetings.id` ON DELETE CASCADE, UNIQUE, NOT NULL | Satu ringkasan per meeting |
| `summary_md` | `text` | NOT NULL | Ringkasan dalam markdown |
| `decisions` | `jsonb` | default `'[]'` | Array string keputusan |
| `model` | `text` | nullable | Model yang menghasilkan ringkasan |
| `created_at` | `timestamptz` | default `now()` | |
| `updated_at` | `timestamptz` | nullable | Di-set saat edit manual / regenerate |

### action_items

Item tindak lanjut, dibuat manual (Server Action `createActionItem`) atau oleh AI saat summarize (`source = 'ai'`). Ditampilkan lintas meeting di tracker (F5) dan dashboard (F7).

| Kolom | Tipe | Constraint / Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `meeting_id` | `uuid` | FK → `meetings.id` ON DELETE CASCADE, NOT NULL | Meeting asal item |
| `description` | `text` | NOT NULL | Deskripsi tugas |
| `assignee` | `text` | nullable | Nama penanggung jawab (teks bebas, MVP single-user) |
| `due_date` | `date` | nullable | Tenggat |
| `status` | `text` | NOT NULL, default `'open'` | `open` \| `done` |
| `source` | `text` | NOT NULL, default `'manual'` | `manual` \| `ai` |
| `created_at` | `timestamptz` | default `now()` | |
| `updated_at` | `timestamptz` | nullable | Di-set saat update |

## Nilai enum dan lifecycle

Semua enum disimpan sebagai `text` (bukan tipe `enum` Postgres) agar migrasi penambahan nilai tidak perlu `ALTER TYPE`; validasi nilai dilakukan di aplikasi dengan Zod dan di level TypeScript lewat opsi `enum` pada kolom Drizzle.

### recordings.status

| Nilai | Arti | Transisi keluar |
|---|---|---|
| `uploaded` | File sudah di Blob, baris dibuat oleh `onUploadCompleted` | → `transcribing` |
| `transcribing` | `POST /api/recordings/[id]/transcribe` sedang berjalan; client polling `GET /api/recordings/[id]` tiap 3 detik | → `transcribed` \| `failed` |
| `transcribed` | Transkripsi sukses, baris `transcripts` tersimpan | terminal |
| `failed` | Transkripsi gagal, detail di `error_message` | → `transcribing` (retry) |

```mermaid
stateDiagram-v2
    [*] --> uploaded : onUploadCompleted
    uploaded --> transcribing : POST transcribe
    transcribing --> transcribed : sukses
    transcribing --> failed : error
    failed --> transcribing : retry
    transcribed --> [*]
```

Route transcribe bersifat idempoten: request saat status `transcribing` atau `transcribed` dibalas `409` tanpa memulai proses baru. Retry hanya diizinkan dari status `failed` (dan `uploaded` untuk percobaan pertama).

### action_items.status

| Nilai | Arti |
|---|---|
| `open` | Belum selesai; tampil di tracker dan dashboard |
| `done` | Selesai; toggle bolak-balik lewat `updateActionItem` |

### action_items.source

| Nilai | Arti |
|---|---|
| `manual` | Dibuat pengguna lewat `createActionItem` |
| `ai` | Dihasilkan `POST /api/meetings/[id]/summarize`; tetap bisa diedit/dihapus manual |

## Skema Drizzle

File `db/schema.ts` — sumber kebenaran skema, dipakai `drizzle-kit generate` untuk membuat migrasi SQL.

```ts
// db/schema.ts
import { sql, relations, type SQL } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  bigint,
  integer,
  date,
  primaryKey,
  index,
  customType,
} from "drizzle-orm/pg-core";

// Tipe tsvector tidak built-in di Drizzle — didefinisikan sebagai custom type.
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export type TranscriptSegment = { start: number; end: number; text: string };

export const meetings = pgTable(
  "meetings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    meetingDate: timestamp("meeting_date", { withTimezone: true }).notNull(),
    location: text("location"),
    participants: jsonb("participants").$type<string[]>().default([]),
    agenda: text("agenda"),
    notesMd: text("notes_md"),
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`to_tsvector('simple', coalesce(${meetings.title}, '') || ' ' || coalesce(${meetings.notesMd}, ''))`,
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).$onUpdate(
      () => new Date(),
    ),
  },
  (table) => [index("meetings_search_idx").using("gin", table.search)],
);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
});

export const meetingTags = pgTable(
  "meeting_tags",
  {
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.meetingId, table.tagId] })],
);

export const recordings = pgTable("recordings", {
  id: uuid("id").primaryKey().defaultRandom(),
  meetingId: uuid("meeting_id")
    .notNull()
    .references(() => meetings.id, { onDelete: "cascade" }),
  blobUrl: text("blob_url").notNull(),
  blobPathname: text("blob_pathname").notNull().unique(),
  mimeType: text("mime_type"),
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  durationSeconds: integer("duration_seconds"),
  status: text("status", {
    enum: ["uploaded", "transcribing", "transcribed", "failed"],
  })
    .notNull()
    .default("uploaded"),
  transcribingStartedAt: timestamp("transcribing_started_at", {
    withTimezone: true,
  }),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const transcripts = pgTable(
  "transcripts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recordingId: uuid("recording_id")
      .notNull()
      .unique()
      .references(() => recordings.id, { onDelete: "cascade" }),
    language: text("language").default("id"),
    text: text("text").notNull(),
    segments: jsonb("segments").$type<TranscriptSegment[]>(),
    model: text("model"),
    search: tsvector("search").generatedAlwaysAs(
      (): SQL => sql`to_tsvector('simple', ${transcripts.text})`,
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [index("transcripts_search_idx").using("gin", table.search)],
);

export const summaries = pgTable("summaries", {
  id: uuid("id").primaryKey().defaultRandom(),
  meetingId: uuid("meeting_id")
    .notNull()
    .unique()
    .references(() => meetings.id, { onDelete: "cascade" }),
  summaryMd: text("summary_md").notNull(),
  decisions: jsonb("decisions").$type<string[]>().default([]),
  model: text("model"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).$onUpdate(
    () => new Date(),
  ),
});

export const actionItems = pgTable("action_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  meetingId: uuid("meeting_id")
    .notNull()
    .references(() => meetings.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  assignee: text("assignee"),
  dueDate: date("due_date"),
  status: text("status", { enum: ["open", "done"] }).notNull().default("open"),
  source: text("source", { enum: ["manual", "ai"] })
    .notNull()
    .default("manual"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).$onUpdate(
    () => new Date(),
  ),
});

// Relations — untuk API query relasional Drizzle (db.query.*)
export const meetingsRelations = relations(meetings, ({ many, one }) => ({
  meetingTags: many(meetingTags),
  recordings: many(recordings),
  summary: one(summaries),
  actionItems: many(actionItems),
}));

export const tagsRelations = relations(tags, ({ many }) => ({
  meetingTags: many(meetingTags),
}));

export const meetingTagsRelations = relations(meetingTags, ({ one }) => ({
  meeting: one(meetings, {
    fields: [meetingTags.meetingId],
    references: [meetings.id],
  }),
  tag: one(tags, {
    fields: [meetingTags.tagId],
    references: [tags.id],
  }),
}));

export const recordingsRelations = relations(recordings, ({ one }) => ({
  meeting: one(meetings, {
    fields: [recordings.meetingId],
    references: [meetings.id],
  }),
  transcript: one(transcripts),
}));

export const transcriptsRelations = relations(transcripts, ({ one }) => ({
  recording: one(recordings, {
    fields: [transcripts.recordingId],
    references: [recordings.id],
  }),
}));

export const summariesRelations = relations(summaries, ({ one }) => ({
  meeting: one(meetings, {
    fields: [summaries.meetingId],
    references: [meetings.id],
  }),
}));

export const actionItemsRelations = relations(actionItems, ({ one }) => ({
  meeting: one(meetings, {
    fields: [actionItems.meetingId],
    references: [meetings.id],
  }),
}));
```

File `db/index.ts` — koneksi dengan lazy initialization `getDb()`. Wajib fungsi biasa, **bukan** JavaScript Proxy: koneksi baru dibuat saat pertama dipanggil di runtime, sehingga `next build` tidak gagal ketika `DATABASE_URL` belum tersedia di lingkungan build.

```ts
// db/index.ts
import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

let db: NeonHttpDatabase<typeof schema> | null = null;

export function getDb() {
  if (!db) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error(
        "DATABASE_URL belum di-set. Jalankan: vercel env pull .env.development.local",
      );
    }
    db = drizzle(neon(url), { schema });
  }
  return db;
}
```

Pemakaian di Server Action / Route Handler selalu lewat `const db = getDb();` — jangan mengekspor instance `db` di level modul.

## Full-text search

### Kolom generated `search`

Dua kolom `tsvector` GENERATED ALWAYS ... STORED dengan GIN index, sesuai skema Drizzle di atas. SQL hasil migrasi setara dengan:

```sql
ALTER TABLE meetings ADD COLUMN search tsvector
  GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(notes_md, ''))
  ) STORED;
CREATE INDEX meetings_search_idx ON meetings USING gin (search);

ALTER TABLE transcripts ADD COLUMN search tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', text)) STORED;
CREATE INDEX transcripts_search_idx ON transcripts USING gin (search);
```

### Kenapa konfigurasi `'simple'`

Postgres tidak menyediakan konfigurasi text search bahasa Indonesia bawaan (tidak ada stemmer atau daftar stopword `indonesian`). Konfigurasi `'simple'` hanya melakukan lowercase dan tokenisasi tanpa stemming — perilakunya bisa diprediksi untuk teks Indonesia, dan tidak salah memotong kata seperti yang akan terjadi jika memakai konfigurasi `'english'`. Konsekuensinya, pencarian bersifat exact-token ("rapat" tidak match "rapat-rapat" sebagai token berbeda); kekurangan ini ditambal dengan pg_trgm di bawah.

### Query pencarian gabungan

Dipakai `GET /api/search?q=&tag=&from=&to=` — hasil gabungan dari `meetings` dan `transcripts`, di-join balik ke meeting pemiliknya:

```sql
WITH q AS (
  SELECT websearch_to_tsquery('simple', $1) AS query
)
SELECT m.id AS meeting_id,
       m.title,
       m.meeting_date,
       'meeting' AS match_source,
       ts_rank(m.search, q.query) AS rank,
       ts_headline('simple', coalesce(m.notes_md, m.title), q.query) AS snippet
FROM meetings m, q
WHERE m.search @@ q.query

UNION ALL

SELECT m.id AS meeting_id,
       m.title,
       m.meeting_date,
       'transcript' AS match_source,
       ts_rank(t.search, q.query) AS rank,
       ts_headline('simple', t.text, q.query) AS snippet
FROM transcripts t
JOIN recordings r ON r.id = t.recording_id
JOIN meetings m ON m.id = r.meeting_id
CROSS JOIN q
WHERE t.search @@ q.query

ORDER BY rank DESC
LIMIT 20;
```

Filter `tag`, `from`, `to` ditambahkan sebagai kondisi `WHERE` ekstra (join ke `meeting_tags`/`tags` dan rentang `meeting_date`). Di Drizzle, ekspresi `@@`, `ts_rank`, dan `ts_headline` ditulis dengan template `sql`.

### Pelengkap: pg_trgm + ILIKE

Untuk substring match (potongan kata, typo ringan, istilah yang tidak terpisah spasi), aktifkan ekstensi pg_trgm dan tambahkan index trigram — dijalankan sebagai migrasi custom:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX meetings_title_trgm_idx ON meetings USING gin (title gin_trgm_ops);
CREATE INDEX meetings_notes_trgm_idx ON meetings USING gin (notes_md gin_trgm_ops);
CREATE INDEX transcripts_text_trgm_idx ON transcripts USING gin (text gin_trgm_ops);
```

Route search memakai FTS sebagai jalur utama; jika hasil kosong, fallback ke `ILIKE '%' || $1 || '%'` yang tetap cepat berkat index trigram.

## Migrasi dengan drizzle-kit

Konfigurasi `drizzle.config.ts` di root project:

```ts
// drizzle.config.ts
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
```

Alur: ubah `db/schema.ts` → `generate` (membuat file SQL di `drizzle/`) → review SQL → `migrate` (menerapkan ke Neon). Penting: drizzle-kit dan tsx **tidak** otomatis memuat `.env.local`/`.env.development.local`, jadi semua perintah dibungkus dotenv-cli:

```bash
# Tarik env dari Vercel (sekali, atau setiap ada perubahan env)
vercel env pull .env.development.local

# Generate file migrasi dari perubahan skema
npx dotenv -e .env.development.local -- npx drizzle-kit generate --name init_schema

# Terapkan migrasi ke database
npx dotenv -e .env.development.local -- npx drizzle-kit migrate

# Inspeksi cepat isi database (opsional)
npx dotenv -e .env.development.local -- npx drizzle-kit studio
```

Konvensi penamaan migrasi: selalu beri `--name` deskriptif dalam snake_case; drizzle-kit menambahkan prefix nomor urut otomatis. Contoh urutan file di `drizzle/`:

| File | Isi |
|---|---|
| `0000_init_schema.sql` | Semua tabel Fase 1 + kolom `search` + GIN index |
| `0001_enable_pg_trgm.sql` | Migrasi custom (`drizzle-kit generate --custom`): ekstensi pg_trgm + index trigram |

Folder `drizzle/` (termasuk `drizzle/meta/`) di-commit ke git. Migrasi dijalankan manual dari lokal terhadap database Neon — tidak dijalankan saat build Vercel.

## Kebijakan data

### Cascade delete

Semua FK anak memakai `ON DELETE CASCADE`, jadi `deleteMeeting` cukup menghapus satu baris `meetings` dan Postgres ikut menghapus `meeting_tags`, `recordings`, `transcripts` (lewat `recordings`), `summaries`, dan `action_items`. Yang **tidak** ikut terhapus otomatis adalah file audio di Vercel Blob — Server Action `deleteMeeting` wajib menghapusnya eksplisit sebelum menghapus baris meeting:

```ts
// urutan di dalam deleteMeeting(meetingId)
const db = getDb();
const rows = await db.query.recordings.findMany({
  where: eq(recordings.meetingId, meetingId),
  columns: { blobPathname: true },
});
if (rows.length > 0) {
  await del(rows.map((r) => r.blobPathname)); // @vercel/blob
}
await db.delete(meetings).where(eq(meetings.id, meetingId));
```

Baris `tags` tidak pernah terhapus oleh cascade penghapusan meeting (hanya baris `meeting_tags`); tag yatim dibersihkan manual dari `/settings` lewat Server Action `deleteTag`.

### Retensi audio

File audio disimpan di Vercel Blob (private) tanpa masa kedaluwarsa — tetap ada sampai dihapus manual, baik lewat penghapusan rekaman individual maupun cascade `deleteMeeting`. Tidak ada job pembersihan otomatis di MVP.

### Backup dan pemulihan

Backup database mengandalkan point-in-time restore bawaan Neon (restore branch ke timestamp tertentu lewat console Neon) — tidak ada mekanisme dump terjadwal sendiri di MVP. File Blob tidak tercakup point-in-time restore; penghapusan Blob bersifat permanen, sehingga `deleteMeeting` di UI harus selalu memakai dialog konfirmasi.
