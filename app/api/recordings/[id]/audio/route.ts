import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { recordings } from "@/db/schema";
import { StoragePathError, getRecording } from "@/lib/storage";

// Streaming audio dari penyimpanan privat (docs/04 bagian 3.4) — berkasnya
// tidak pernah bisa diakses browser langsung; elemen <audio> menunjuk ke route
// ini, apa pun driver penyimpanan yang aktif.

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function GET(
  request: Request,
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
    });
    if (!recording) {
      return jsonError(404, "NOT_FOUND", "Recording tidak ditemukan");
    }

    // Header Range diteruskan ke penyimpanan (docs/04 bagian 3.4) agar seek
    // pada player audio bekerja.
    const range = request.headers.get("range");
    const result = await getRecording(recording.blobPathname, range);
    if (!result) {
      return jsonError(
        404,
        "NOT_FOUND",
        "File audio sudah tidak ada di penyimpanan",
      );
    }

    const headers = new Headers({
      "Content-Type":
        result.contentType || recording.mimeType || "audio/webm",
      "Cache-Control": "private, max-age=3600",
      "Accept-Ranges": "bytes",
      "Content-Length": String(result.contentLength),
    });
    if (result.contentRange) {
      headers.set("Content-Range", result.contentRange);
      return new Response(result.stream, { status: 206, headers });
    }
    return new Response(result.stream, { status: 200, headers });
  } catch (error) {
    // Pathname cacat berasal dari data, bukan dari kegagalan server.
    if (error instanceof StoragePathError) {
      return jsonError(
        404,
        "NOT_FOUND",
        "File audio sudah tidak ada di penyimpanan",
      );
    }
    const message =
      error instanceof Error ? error.message : "Gagal mengambil file audio";
    return jsonError(500, "INTERNAL_ERROR", message);
  }
}
