"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { ZodError, type z } from "zod";
import { getDb } from "@/db";
import {
  actionItems,
  meetings,
  meetingTags,
  recordings,
  summaries,
  tags,
} from "@/db/schema";
import { deleteRecordings } from "@/lib/storage";
import {
  addTagSchema,
  createActionItemSchema,
  createMeetingSchema,
  deleteActionItemSchema,
  deleteMeetingSchema,
  deleteTagSchema,
  removeTagSchema,
  updateActionItemSchema,
  updateMeetingSchema,
  updateSummarySchema,
  type ActionResult,
} from "@/lib/validators";

// ---------------------------------------------------------------------------
// Util internal
// ---------------------------------------------------------------------------

function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

function failure(code: string, message: string): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

async function runAction<T>(
  fn: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ZodError) {
      return failure("VALIDATION_ERROR", formatZodError(error));
    }
    console.error("[actions] unexpected error:", error);
    return failure("INTERNAL_ERROR", "Terjadi kesalahan. Coba lagi.");
  }
}

// ---------------------------------------------------------------------------
// 2.1 createMeeting
// ---------------------------------------------------------------------------

export async function createMeeting(
  input: z.input<typeof createMeetingSchema>,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const parsed = createMeetingSchema.parse(input);
    const db = getDb();

    const [meeting] = await db
      .insert(meetings)
      .values({
        title: parsed.title,
        meetingDate: new Date(parsed.meetingDate),
        location: parsed.location,
        participants: parsed.participants,
        agenda: parsed.agenda,
        notesMd: parsed.notesMd,
      })
      .returning({ id: meetings.id });

    if (parsed.tagIds.length > 0) {
      await db
        .insert(meetingTags)
        .values(parsed.tagIds.map((tagId) => ({ meetingId: meeting.id, tagId })))
        .onConflictDoNothing();
    }

    revalidatePath("/meetings");
    revalidatePath("/");
    return { ok: true, data: { id: meeting.id } };
  });
}

// ---------------------------------------------------------------------------
// 2.2 updateMeeting
// ---------------------------------------------------------------------------

export async function updateMeeting(
  input: z.input<typeof updateMeetingSchema>,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const parsed = updateMeetingSchema.parse(input);
    const db = getDb();

    const changes: Partial<typeof meetings.$inferInsert> = {};
    if (parsed.title !== undefined) changes.title = parsed.title;
    if (parsed.meetingDate !== undefined) {
      changes.meetingDate = new Date(parsed.meetingDate);
    }
    if (parsed.location !== undefined) changes.location = parsed.location;
    if (parsed.participants !== undefined) {
      changes.participants = parsed.participants;
    }
    if (parsed.agenda !== undefined) changes.agenda = parsed.agenda;
    if (parsed.notesMd !== undefined) changes.notesMd = parsed.notesMd;

    if (Object.keys(changes).length === 0 && parsed.tagIds === undefined) {
      return failure(
        "VALIDATION_ERROR",
        "Minimal satu field harus diubah.",
      );
    }

    const [updated] = await db
      .update(meetings)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(meetings.id, parsed.id))
      .returning({ id: meetings.id });

    if (!updated) {
      return failure("NOT_FOUND", "Meeting tidak ditemukan.");
    }

    if (parsed.tagIds !== undefined) {
      await db.delete(meetingTags).where(eq(meetingTags.meetingId, parsed.id));
      if (parsed.tagIds.length > 0) {
        await db
          .insert(meetingTags)
          .values(parsed.tagIds.map((tagId) => ({ meetingId: parsed.id, tagId })))
          .onConflictDoNothing();
      }
    }

    revalidatePath("/meetings");
    revalidatePath(`/meetings/${parsed.id}`);
    return { ok: true, data: { id: updated.id } };
  });
}

// ---------------------------------------------------------------------------
// 2.3 deleteMeeting
// ---------------------------------------------------------------------------

export async function deleteMeeting(
  input: z.input<typeof deleteMeetingSchema>,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const parsed = deleteMeetingSchema.parse(input);
    const db = getDb();

    // Ambil pathname blob SEBELUM delete — ON DELETE CASCADE menghapus rows recordings.
    const rows = await db
      .select({ blobPathname: recordings.blobPathname })
      .from(recordings)
      .where(eq(recordings.meetingId, parsed.id));
    const pathnames = rows.map((row) => row.blobPathname);

    await db.delete(meetings).where(eq(meetings.id, parsed.id));

    if (pathnames.length > 0) {
      try {
        await deleteRecordings(pathnames);
      } catch (error) {
        // Kegagalan hapus berkas tidak menggagalkan aksi — data DB sudah bersih.
        console.error(
          "[actions] deleteMeeting: gagal menghapus berkas rekaman:",
          error,
        );
      }
    }

    revalidatePath("/meetings");
    revalidatePath("/");
    return { ok: true, data: { id: parsed.id } };
  });
}

// ---------------------------------------------------------------------------
// 2.4 addTag
// ---------------------------------------------------------------------------

export async function addTag(
  input: z.input<typeof addTagSchema>,
): Promise<ActionResult<{ tagId: string }>> {
  return runAction(async () => {
    const parsed = addTagSchema.parse(input);
    const db = getDb();

    // Upsert tags berdasarkan name (UNIQUE): insert DO NOTHING lalu select.
    const [inserted] = await db
      .insert(tags)
      .values({ name: parsed.name })
      .onConflictDoNothing()
      .returning({ id: tags.id });

    let tagId = inserted?.id;
    if (!tagId) {
      const [existing] = await db
        .select({ id: tags.id })
        .from(tags)
        .where(eq(tags.name, parsed.name));
      if (!existing) {
        throw new Error(`Tag "${parsed.name}" gagal dibuat maupun ditemukan`);
      }
      tagId = existing.id;
    }

    await db
      .insert(meetingTags)
      .values({ meetingId: parsed.meetingId, tagId })
      .onConflictDoNothing();

    revalidatePath(`/meetings/${parsed.meetingId}`);
    revalidatePath("/settings");
    return { ok: true, data: { tagId } };
  });
}

// ---------------------------------------------------------------------------
// 2.5 removeTag
// ---------------------------------------------------------------------------

export async function removeTag(
  input: z.input<typeof removeTagSchema>,
): Promise<ActionResult<{ tagId: string }>> {
  return runAction(async () => {
    const parsed = removeTagSchema.parse(input);
    const db = getDb();

    await db
      .delete(meetingTags)
      .where(
        and(
          eq(meetingTags.meetingId, parsed.meetingId),
          eq(meetingTags.tagId, parsed.tagId),
        ),
      );

    revalidatePath(`/meetings/${parsed.meetingId}`);
    return { ok: true, data: { tagId: parsed.tagId } };
  });
}

// ---------------------------------------------------------------------------
// 2.10 deleteTag
// ---------------------------------------------------------------------------

export async function deleteTag(
  input: z.input<typeof deleteTagSchema>,
): Promise<ActionResult<{ tagId: string }>> {
  return runAction(async () => {
    const parsed = deleteTagSchema.parse(input);
    const db = getDb();

    const [deleted] = await db
      .delete(tags)
      .where(eq(tags.id, parsed.tagId))
      .returning({ id: tags.id });

    if (!deleted) {
      return failure("NOT_FOUND", "Tag tidak ditemukan.");
    }

    revalidatePath("/settings");
    revalidatePath("/meetings");
    return { ok: true, data: { tagId: deleted.id } };
  });
}

// ---------------------------------------------------------------------------
// 2.6 createActionItem
// ---------------------------------------------------------------------------

export async function createActionItem(
  input: z.input<typeof createActionItemSchema>,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const parsed = createActionItemSchema.parse(input);
    const db = getDb();

    const [item] = await db
      .insert(actionItems)
      .values({
        meetingId: parsed.meetingId,
        description: parsed.description,
        assignee: parsed.assignee,
        dueDate: parsed.dueDate,
        status: "open",
        source: "manual",
      })
      .returning({ id: actionItems.id });

    revalidatePath(`/meetings/${parsed.meetingId}`);
    revalidatePath("/");
    return { ok: true, data: { id: item.id } };
  });
}

// ---------------------------------------------------------------------------
// 2.7 updateActionItem
// ---------------------------------------------------------------------------

export async function updateActionItem(
  input: z.input<typeof updateActionItemSchema>,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const parsed = updateActionItemSchema.parse(input);
    const db = getDb();

    const changes: Partial<typeof actionItems.$inferInsert> = {};
    if (parsed.description !== undefined) {
      changes.description = parsed.description;
    }
    if (parsed.assignee !== undefined) changes.assignee = parsed.assignee;
    if (parsed.dueDate !== undefined) changes.dueDate = parsed.dueDate;
    if (parsed.status !== undefined) changes.status = parsed.status;

    if (Object.keys(changes).length === 0) {
      return failure(
        "VALIDATION_ERROR",
        "Minimal satu field harus diubah.",
      );
    }

    const [updated] = await db
      .update(actionItems)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(actionItems.id, parsed.id))
      .returning({ id: actionItems.id, meetingId: actionItems.meetingId });

    if (!updated) {
      return failure("NOT_FOUND", "Action item tidak ditemukan.");
    }

    revalidatePath(`/meetings/${updated.meetingId}`);
    revalidatePath("/");
    return { ok: true, data: { id: updated.id } };
  });
}

// ---------------------------------------------------------------------------
// 2.8 deleteActionItem
// ---------------------------------------------------------------------------

export async function deleteActionItem(
  input: z.input<typeof deleteActionItemSchema>,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const parsed = deleteActionItemSchema.parse(input);
    const db = getDb();

    const [deleted] = await db
      .delete(actionItems)
      .where(eq(actionItems.id, parsed.id))
      .returning({ id: actionItems.id, meetingId: actionItems.meetingId });

    if (deleted) {
      revalidatePath(`/meetings/${deleted.meetingId}`);
    }
    revalidatePath("/");
    return { ok: true, data: { id: parsed.id } };
  });
}

// ---------------------------------------------------------------------------
// 2.9 updateSummary
// ---------------------------------------------------------------------------

export async function updateSummary(
  input: z.input<typeof updateSummarySchema>,
): Promise<ActionResult<{ meetingId: string }>> {
  return runAction(async () => {
    const parsed = updateSummarySchema.parse(input);
    const db = getDb();

    const [updated] = await db
      .update(summaries)
      .set({
        summaryMd: parsed.summaryMd,
        decisions: parsed.decisions,
        updatedAt: new Date(),
      })
      .where(eq(summaries.meetingId, parsed.meetingId))
      .returning({ meetingId: summaries.meetingId });

    if (!updated) {
      return failure(
        "NOT_FOUND",
        "Ringkasan belum dibuat untuk meeting ini. Generate ringkasan terlebih dahulu.",
      );
    }

    revalidatePath(`/meetings/${parsed.meetingId}`);
    return { ok: true, data: { meetingId: updated.meetingId } };
  });
}
