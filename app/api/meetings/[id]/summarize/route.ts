import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { actionItems, meetings, recordings, summaries, transcripts } from "@/db/schema";
import { summarizeMeeting, summaryModelLabel } from "@/lib/ai";

export const maxDuration = 120;

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

// POST /api/meetings/[id]/summarize — docs/04 bagian 3.5.
// Generate ringkasan AI dari notes_md + transkrip semua rekaman meeting,
// upsert `summaries`, lalu ganti action items ber-source 'ai'.
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return errorResponse(400, "VALIDATION_ERROR", "id meeting bukan UUID valid");
  }

  const db = getDb();

  let meeting;
  try {
    meeting = await db.query.meetings.findFirst({
      where: eq(meetings.id, id),
    });
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "Query database gagal");
  }
  if (!meeting) {
    return errorResponse(404, "NOT_FOUND", "Meeting tidak ditemukan");
  }

  let transcriptText: string | null = null;
  try {
    const transcriptRows = await db
      .select({ text: transcripts.text })
      .from(transcripts)
      .innerJoin(recordings, eq(transcripts.recordingId, recordings.id))
      .where(eq(recordings.meetingId, id))
      .orderBy(asc(recordings.createdAt));
    const joined = transcriptRows
      .map((r) => r.text.trim())
      .filter((t) => t.length > 0)
      .join("\n\n");
    transcriptText = joined.length > 0 ? joined : null;
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "Query database gagal");
  }

  const notesMd =
    meeting.notesMd && meeting.notesMd.trim().length > 0
      ? meeting.notesMd
      : null;
  if (!notesMd && !transcriptText) {
    return errorResponse(
      409,
      "CONFLICT",
      "Meeting belum punya transkrip maupun catatan — tidak ada bahan untuk diringkas",
    );
  }

  try {
    const summary = await summarizeMeeting({
      title: meeting.title,
      meetingDate: meeting.meetingDate.toISOString(),
      participants: meeting.participants,
      agenda: meeting.agenda,
      notesMd,
      transcriptText,
    });

    // Upsert summaries: satu meeting satu ringkasan (meeting_id UNIQUE).
    await db
      .insert(summaries)
      .values({
        meetingId: id,
        summaryMd: summary.summaryMd,
        decisions: summary.decisions,
        model: summaryModelLabel(),
      })
      .onConflictDoUpdate({
        target: summaries.meetingId,
        set: {
          summaryMd: summary.summaryMd,
          decisions: summary.decisions,
          model: summaryModelLabel(),
          updatedAt: new Date(),
        },
      });

    // Ganti action items hasil AI; rows manual tidak disentuh.
    await db
      .delete(actionItems)
      .where(and(eq(actionItems.meetingId, id), eq(actionItems.source, "ai")));

    let insertedActionItems: (typeof actionItems.$inferSelect)[] = [];
    if (summary.actionItems.length > 0) {
      insertedActionItems = await db
        .insert(actionItems)
        .values(
          summary.actionItems.map((item) => ({
            meetingId: id,
            description: item.description,
            assignee: item.assignee ?? null,
            dueDate: item.dueDate ?? null,
            status: "open" as const,
            source: "ai" as const,
          })),
        )
        .returning();
    }

    return NextResponse.json({
      meetingId: id,
      summary: {
        summaryMd: summary.summaryMd,
        decisions: summary.decisions,
        actionItems: summary.actionItems,
        model: summaryModelLabel(),
      },
      actionItems: insertedActionItems.map((row) => ({
        id: row.id,
        description: row.description,
        assignee: row.assignee,
        dueDate: row.dueDate,
        status: row.status,
        source: row.source,
      })),
    });
  } catch {
    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "Pembuatan ringkasan AI atau penulisan database gagal",
    );
  }
}
