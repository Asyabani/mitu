import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { recordings } from "@/db/schema";

// Streaming audio dari Blob private (docs/04 bagian 3.4) — browser tidak bisa
// mengakses blob_url langsung; elemen <audio> menunjuk ke route ini.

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

    // Header Range diteruskan ke Blob store (docs/04 bagian 3.4) agar seek
    // pada player audio bekerja. get() mengembalikan statusCode 200 untuk
    // semua respons OK — deteksi partial content lewat header Content-Range.
    const range = request.headers.get("range");
    const result = await get(recording.blobPathname, {
      access: "private",
      ...(range ? { headers: { Range: range } } : {}),
    });
    if (!result || result.statusCode !== 200) {
      return jsonError(
        404,
        "NOT_FOUND",
        "File audio sudah tidak ada di penyimpanan",
      );
    }

    const headers = new Headers({
      "Content-Type":
        result.blob.contentType || recording.mimeType || "audio/webm",
      "Cache-Control": "private, max-age=3600",
      "Accept-Ranges": "bytes",
    });
    const contentRange = result.headers.get("content-range");
    if (range && contentRange) {
      headers.set("Content-Range", contentRange);
      const partLength = result.headers.get("content-length");
      if (partLength) headers.set("Content-Length", partLength);
      return new Response(result.stream, { status: 206, headers });
    }
    headers.set("Content-Length", String(result.blob.size));
    return new Response(result.stream, { status: 200, headers });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal mengambil file audio";
    return jsonError(500, "INTERNAL_ERROR", message);
  }
}
