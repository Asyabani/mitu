import { z } from "zod";

export const createMeetingSchema = z.object({
  title: z.string().min(1).max(200),
  meetingDate: z.iso.datetime({ offset: true }),
  location: z.string().max(200).optional(),
  participants: z.array(z.string().min(1)).default([]),
  agenda: z.string().optional(),
  notesMd: z.string().optional(),
  tagIds: z.array(z.uuid()).default([]),
});

export const updateMeetingSchema = createMeetingSchema
  .partial()
  .extend({
    id: z.uuid(),
    // .partial() TIDAK menonaktifkan .default() di Zod v4 — tanpa override ini
    // field yang absen tetap ter-parse menjadi [] dan menghapus data yang ada
    // (tag/participants terhapus diam-diam pada setiap edit).
    participants: z.array(z.string().min(1)).optional(),
    tagIds: z.array(z.uuid()).optional(),
  });

export const deleteMeetingSchema = z.object({ id: z.uuid() });

export const addTagSchema = z.object({
  meetingId: z.uuid(),
  name: z.string().min(1).max(50),
});

export const removeTagSchema = z.object({
  meetingId: z.uuid(),
  tagId: z.uuid(),
});

export const deleteTagSchema = z.object({ tagId: z.uuid() });

export const createActionItemSchema = z.object({
  meetingId: z.uuid(),
  description: z.string().min(1),
  assignee: z.string().max(100).optional(),
  dueDate: z.iso.date().optional(),
});

export const updateActionItemSchema = z.object({
  id: z.uuid(),
  description: z.string().min(1).optional(),
  assignee: z.string().max(100).nullable().optional(),
  dueDate: z.iso.date().nullable().optional(),
  status: z.enum(["open", "done"]).optional(),
});

export const deleteActionItemSchema = z.object({ id: z.uuid() });

export const updateSummarySchema = z.object({
  meetingId: z.uuid(),
  summaryMd: z.string().min(1),
  decisions: z.array(z.string()).default([]),
});

export const uploadClientPayloadSchema = z.object({
  meetingId: z.uuid(),
  durationSeconds: z.number().int().positive().optional(),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1),
  tag: z.string().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

// Skema output generateObject untuk ringkasan AI (docs/05 bagian 5).
export const meetingSummaryAiSchema = z.object({
  summaryMd: z.string(),
  decisions: z.array(z.string()),
  actionItems: z.array(
    z.object({
      description: z.string(),
      // nullish, bukan optional: model kerap mengirim null eksplisit alih-alih
      // menghilangkan key — tanpa ini seluruh ringkasan gagal divalidasi.
      assignee: z.string().nullish(),
      dueDate: z.iso.date().nullish(),
    }),
  ),
});
export type MeetingSummaryAi = z.infer<typeof meetingSummaryAiSchema>;

// Bentuk nilai kembali seragam Server Action (docs/04 bagian 1.5).
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };
