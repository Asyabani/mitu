import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { meetings, recordings } from "@/db/schema";
import {
  isRecordingPathname,
  isRecordingPathnameForMeeting,
} from "@/lib/blob";
import { uploadClientPayloadSchema } from "@/lib/validators";

// Konfirmasi eksplisit dari client setelah upload() resolve (docs/04 bagian 3.1b).
// Fallback untuk lingkungan tempat callback onUploadCompleted tidak sampai
// (terutama pengembangan lokal). Idempoten terhadap blob_pathname.

const confirmBodySchema = uploadClientPayloadSchema.extend({
  url: z.string().min(1),
  pathname: z.string().min(1),
  sizeBytes: z.number().int().positive().optional(),
  mimeType: z.string().max(100).optional(),
});

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, "VALIDATION_ERROR", "Body request bukan JSON valid");
  }

  const parsed = confirmBodySchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
      .join("; ");
    return jsonError(400, "VALIDATION_ERROR", detail);
  }

  const { meetingId, url, pathname, sizeBytes, durationSeconds, mimeType } =
    parsed.data;
  if (!isRecordingPathnameForMeeting(pathname, meetingId)) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      `Pathname harus berprefix recordings/${meetingId}/`,
    );
  }
  // Cek prefix saja lolos untuk bentuk seperti `recordings/<id>/../../etc/passwd`.
  // Driver penyimpanan menolaknya saat dibaca, tetapi barisnya jangan sampai
  // masuk database lebih dulu.
  if (!isRecordingPathname(pathname)) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      "Pathname bukan bentuk pathname rekaman yang sah",
    );
  }

  try {
    const db = getDb();

    const meeting = await db.query.meetings.findFirst({
      columns: { id: true },
      where: eq(meetings.id, meetingId),
    });
    if (!meeting) {
      return jsonError(404, "NOT_FOUND", "Meeting tidak ditemukan");
    }

    // Idempoten: bila row sudah dibuat onUploadCompleted, kembalikan row itu —
    // sambil melengkapi metadata yang belum terisi dari payload konfirmasi.
    const existing = await db.query.recordings.findFirst({
      where: eq(recordings.blobPathname, pathname),
    });
    if (existing) {
      const fill: { sizeBytes?: number; durationSeconds?: number } = {};
      if (existing.sizeBytes == null && sizeBytes != null) {
        fill.sizeBytes = sizeBytes;
      }
      if (existing.durationSeconds == null && durationSeconds != null) {
        fill.durationSeconds = durationSeconds;
      }
      if (Object.keys(fill).length > 0) {
        await db
          .update(recordings)
          .set(fill)
          .where(eq(recordings.id, existing.id));
      }
      return NextResponse.json({ id: existing.id, status: existing.status });
    }

    // onConflictDoNothing + UNIQUE(blob_pathname): dua jalur (route ini vs
    // webhook onUploadCompleted) bisa berlomba; hanya satu row yang tercipta.
    const inserted = await db
      .insert(recordings)
      .values({
        meetingId,
        blobUrl: url,
        blobPathname: pathname,
        mimeType: mimeType ?? "audio/webm",
        sizeBytes,
        durationSeconds,
        status: "uploaded",
      })
      .onConflictDoNothing({ target: recordings.blobPathname })
      .returning({ id: recordings.id, status: recordings.status });

    if (inserted.length > 0) {
      return NextResponse.json({
        id: inserted[0].id,
        status: inserted[0].status,
      });
    }

    // Kalah lomba dengan onUploadCompleted — ambil row yang menang.
    const raced = await db.query.recordings.findFirst({
      columns: { id: true, status: true },
      where: eq(recordings.blobPathname, pathname),
    });
    if (!raced) {
      return jsonError(
        500,
        "INTERNAL_ERROR",
        "Row recordings tidak ditemukan setelah konflik insert",
      );
    }
    return NextResponse.json({ id: raced.id, status: raced.status });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Kegagalan tak terduga saat konfirmasi upload";
    return jsonError(500, "INTERNAL_ERROR", message);
  }
}
