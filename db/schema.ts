import { relations, sql, type SQL } from "drizzle-orm";
import {
  bigint,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export const RECORDING_STATUSES = [
  "uploaded",
  "transcribing",
  "transcribed",
  "failed",
] as const;
export type RecordingStatus = (typeof RECORDING_STATUSES)[number];

export const ACTION_ITEM_STATUSES = ["open", "done"] as const;
export type ActionItemStatus = (typeof ACTION_ITEM_STATUSES)[number];

export const ACTION_ITEM_SOURCES = ["manual", "ai"] as const;
export type ActionItemSource = (typeof ACTION_ITEM_SOURCES)[number];

export type TranscriptSegment = { start: number; end: number; text: string };

export const meetings = pgTable(
  "meetings",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    title: text("title").notNull(),
    meetingDate: timestamp("meeting_date", { withTimezone: true }).notNull(),
    location: text("location"),
    participants: jsonb("participants")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    agenda: text("agenda"),
    notesMd: text("notes_md"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`to_tsvector('simple', coalesce(${meetings.title}, '') || ' ' || coalesce(${meetings.notesMd}, ''))`,
    ),
  },
  (t) => [
    index("meetings_search_idx").using("gin", t.search),
    index("meetings_meeting_date_idx").on(t.meetingDate),
  ],
);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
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
  (t) => [primaryKey({ columns: [t.meetingId, t.tagId] })],
);

export const recordings = pgTable(
  "recordings",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    blobUrl: text("blob_url").notNull(),
    // UNIQUE: idempotensi jalur ganda onUploadCompleted vs /api/recordings/confirm.
    blobPathname: text("blob_pathname").notNull().unique(),
    mimeType: text("mime_type"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    durationSeconds: integer("duration_seconds"),
    status: text("status", { enum: RECORDING_STATUSES })
      .notNull()
      .default("uploaded"),
    // Diisi saat klaim transkripsi; dipakai untuk merebut kembali status
    // 'transcribing' yang basi (function mati sebelum sempat update status).
    transcribingStartedAt: timestamp("transcribing_started_at", {
      withTimezone: true,
    }),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("recordings_meeting_id_idx").on(t.meetingId)],
);

export const transcripts = pgTable(
  "transcripts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    recordingId: uuid("recording_id")
      .notNull()
      .unique()
      .references(() => recordings.id, { onDelete: "cascade" }),
    language: text("language").notNull().default("id"),
    text: text("text").notNull(),
    segments: jsonb("segments").$type<TranscriptSegment[]>(),
    model: text("model"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    search: tsvector("search").generatedAlwaysAs(
      (): SQL => sql`to_tsvector('simple', ${transcripts.text})`,
    ),
  },
  (t) => [index("transcripts_search_idx").using("gin", t.search)],
);

export const summaries = pgTable("summaries", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  meetingId: uuid("meeting_id")
    .notNull()
    .unique()
    .references(() => meetings.id, { onDelete: "cascade" }),
  summaryMd: text("summary_md").notNull(),
  decisions: jsonb("decisions")
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  model: text("model"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
});

export const actionItems = pgTable(
  "action_items",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    assignee: text("assignee"),
    dueDate: date("due_date"),
    status: text("status", { enum: ACTION_ITEM_STATUSES })
      .notNull()
      .default("open"),
    source: text("source", { enum: ACTION_ITEM_SOURCES })
      .notNull()
      .default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (t) => [
    index("action_items_meeting_id_idx").on(t.meetingId),
    index("action_items_status_idx").on(t.status),
  ],
);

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

export type Meeting = typeof meetings.$inferSelect;
export type NewMeeting = typeof meetings.$inferInsert;
export type Tag = typeof tags.$inferSelect;
export type Recording = typeof recordings.$inferSelect;
export type Transcript = typeof transcripts.$inferSelect;
export type Summary = typeof summaries.$inferSelect;
export type ActionItem = typeof actionItems.$inferSelect;
