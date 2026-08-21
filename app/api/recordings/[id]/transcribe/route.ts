import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { recordings, transcripts } from "@/db/schema";
import { transcribeAudio } from "@/lib/ai";

// Menjalankan transkripsi rekaman (docs/04 bagian 3.2, docs/05 bagian 4).
// Idempoten: hanya boleh berjalan dari status 'uploaded' atau 'failed' (retry);
// 'transcribing'/'transcribed' mengembalikan 409 tanpa efek apa pun.

export const maxDuration = 300;

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

const transcribeBodySchema = z
  .object({ language: z.string().min(2).max(16) })
  .partial();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return jsonError(400, "VALIDATION_ERROR", "ID recording bukan UUID valid");
  }

  // Body opsional { language } — preferensi dari /settings; default 'id'.
  let language: string | undefined;
  try {
    const parsed = transcribeBodySchema.safeParse(await request.json());
    if (parsed.success) language = parsed.data.language;
  } catch {
    // Tanpa body/bukan JSON — pakai bahasa default.
  }

  const db = getDb();

  let recording;
  try {
    recording = await db.query.recordings.findFirst({
      where: eq(recordings.id, id),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Query recording gagal";
    return jsonError(500, "INTERNAL_ERROR", message);
  }

  if (!recording) {
    return jsonError(404, "NOT_FOUND", "Recording tidak ditemukan");
  }
  if (recording.status === "transcribing") {
    return jsonError(409, "CONFLICT", "Transkripsi sedang berjalan");
  }
  if (recording.status === "transcribed") {
    return jsonError(409, "CONFLICT", "Rekaman ini sudah ditranskripsi");
  }

  try {
    await db
      .update(recordings)
      .set({ status: "transcribing", errorMessage: null })
      .where(eq(recordings.id, id));

    const blob = await get(recording.blobPathname, { access: "private" });
    if (!blob || blob.statusCode !== 200) {
      throw new Error("File audio tidak ditemukan di penyimpanan Blob");
    }

    const audio = await new Response(blob.stream).arrayBuffer();
    const result = await transcribeAudio(audio, language);

    const [transcript] = await db
      .insert(transcripts)
      .values({
        recordingId: id,
        text: result.text,
        segments: result.segments,
        language: result.language,
        model: result.model,
      })
      .returning({ id: transcripts.id });

    await db
      .update(recordings)
      .set({
        status: "transcribed",
        // duration_seconds diisi dari hasil transkripsi bila belum ada.
        durationSeconds: recording.durationSeconds ?? result.durationSeconds,
      })
      .where(eq(recordings.id, id));

    return NextResponse.json({
      recordingId: id,
      status: "transcribed",
      transcript: {
        id: transcript.id,
        language: result.language,
        model: result.model,
        textLength: result.text.length,
        segmentCount: result.segments.length,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Transkripsi gagal karena kesalahan tak terduga";
    try {
      await db
        .update(recordings)
        .set({ status: "failed", errorMessage: message })
        .where(eq(recordings.id, id));
    } catch {
      // DB tidak bisa diperbarui — biarkan; response 500 tetap dikirim.
    }
    return jsonError(500, "INTERNAL_ERROR", message);
  }
}
