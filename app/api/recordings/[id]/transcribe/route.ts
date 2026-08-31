import { NextResponse } from "next/server";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { recordings, transcripts } from "@/db/schema";
import { transcribeAudio, transcriptionMaxBytes } from "@/lib/ai";
import { recordingExtensionForMime } from "@/lib/blob";
import { getRecording } from "@/lib/storage";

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

  // Klaim status secara ATOMIK: dua request bersamaan tidak boleh sama-sama
  // lolos (transkripsi ganda = biaya dobel + unique violation transcripts).
  // Status 'transcribing' yang basi (> 10 menit — function mati tanpa sempat
  // menulis status akhir) boleh direbut kembali.
  const claimed = await db
    .update(recordings)
    .set({
      status: "transcribing",
      errorMessage: null,
      transcribingStartedAt: sql`now()`,
    })
    .where(
      and(
        eq(recordings.id, id),
        or(
          inArray(recordings.status, ["uploaded", "failed"]),
          and(
            eq(recordings.status, "transcribing"),
            lt(
              recordings.transcribingStartedAt,
              sql`now() - interval '10 minutes'`,
            ),
          ),
        ),
      ),
    )
    .returning({ id: recordings.id });

  if (claimed.length === 0) {
    if (recording.status === "transcribed") {
      return jsonError(409, "CONFLICT", "Rekaman ini sudah ditranskripsi");
    }
    return jsonError(409, "CONFLICT", "Transkripsi sedang berjalan");
  }

  try {

    const stored = await getRecording(recording.blobPathname);
    if (!stored) {
      throw new Error("File audio tidak ditemukan di penyimpanan");
    }

    // whisper-1 lewat API menolak berkas di atas 25 MB. Dicegat di sini supaya
    // pesannya menjelaskan sebab dan jalan keluarnya, bukan error mentah dari
    // provider — rekamannya sendiri tetap tersimpan dan bisa diputar. Backend
    // lokal tidak punya batas ini, jadi limitnya null di sana.
    const maxBytes = transcriptionMaxBytes();
    if (maxBytes != null && stored.totalSize > maxBytes) {
      const mb = (stored.totalSize / 1024 / 1024).toFixed(1);
      const maxMb = Math.round(maxBytes / 1024 / 1024);
      throw new Error(
        `Rekaman ${mb} MB melebihi batas ${maxMb} MB milik whisper-1 versi API, jadi tidak bisa ditranskripsi. ` +
          "Rekam dalam potongan lebih pendek (sekitar 25 menit), atau pakai transkripsi lokal yang tanpa batas ukuran.",
      );
    }

    const audio = await new Response(stored.stream).arrayBuffer();
    const result = await transcribeAudio(
      audio,
      language,
      recordingExtensionForMime(recording.mimeType ?? "audio/webm"),
    );

    // Upsert: bila race pernah menyisakan transkrip lama, timpa — jangan
    // gagal di unique violation (yang membuat status 'failed' permanen).
    const [transcript] = await db
      .insert(transcripts)
      .values({
        recordingId: id,
        text: result.text,
        segments: result.segments,
        language: result.language,
        model: result.model,
      })
      .onConflictDoUpdate({
        target: transcripts.recordingId,
        set: {
          text: result.text,
          segments: result.segments,
          language: result.language,
          model: result.model,
        },
      })
      .returning({ id: transcripts.id });

    await db
      .update(recordings)
      .set({
        status: "transcribed",
        transcribingStartedAt: null,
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
        .set({
          status: "failed",
          errorMessage: message,
          transcribingStartedAt: null,
        })
        .where(eq(recordings.id, id));
    } catch {
      // DB tidak bisa diperbarui — biarkan; response 500 tetap dikirim.
    }
    return jsonError(500, "INTERNAL_ERROR", message);
  }
}
