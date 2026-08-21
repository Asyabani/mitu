import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { recordings } from "@/db/schema";
import type { RecordingStatusPayload } from "@/hooks/use-recording-status";

// Payload status untuk polling client tiap 3 detik (docs/04 bagian 3.3).
// Bentuk response PERSIS RecordingStatusPayload di hooks/use-recording-status.ts.

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return jsonError(400, "VALIDATION_ERROR", "ID recording bukan UUID valid");
  }

  try {
    const db = getDb();
    const recording = await db.query.recordings.findFirst({
      where: eq(recordings.id, id),
      with: { transcript: { columns: { id: true } } },
    });
    if (!recording) {
      return jsonError(404, "NOT_FOUND", "Recording tidak ditemukan");
    }

    const payload: RecordingStatusPayload = {
      id: recording.id,
      status: recording.status,
      errorMessage: recording.errorMessage,
      durationSeconds: recording.durationSeconds,
      hasTranscript: recording.transcript != null,
    };
    return NextResponse.json(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Query status recording gagal";
    return jsonError(500, "INTERNAL_ERROR", message);
  }
}
