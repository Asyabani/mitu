import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { meetings, recordings } from "@/db/schema";
import {
  RECORDING_ALLOWED_CONTENT_TYPES,
  RECORDING_MAX_SIZE_BYTES,
  isRecordingPathnameForMeeting,
} from "@/lib/blob";
import { uploadClientPayloadSchema } from "@/lib/validators";

// Endpoint tunggal protokol client upload Vercel Blob (docs/04 bagian 3.1):
// 1. Token generation — validasi clientPayload + cross-check pathname.
// 2. Callback onUploadCompleted — buat row `recordings` berstatus 'uploaded'.

// Error bertipe agar status HTTP tetap terpetakan setelah handleUpload melempar
// ulang exception dari onBeforeGenerateToken.
class UploadRouteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "UploadRouteError";
  }
}

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request): Promise<Response> {
  // Tanpa guard ini, handleUpload melempar pesan SDK berbahasa Inggris sebagai
  // 500 — dan @vercel/blob/client membuang body respons, sehingga perekam hanya
  // melihat "Failed to retrieve the client token" tanpa sebabnya.
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return jsonError(
      503,
      "BLOB_NOT_CONFIGURED",
      "Penyimpanan rekaman belum dikonfigurasi: BLOB_READ_WRITE_TOKEN kosong. " +
        "Hubungkan Vercel Blob store lalu jalankan `vercel env pull .env.development.local`. " +
        "Mengulang unggahan tidak akan berhasil sampai itu beres.",
    );
  }

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return jsonError(400, "VALIDATION_ERROR", "Body request bukan JSON valid");
  }

  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        let raw: unknown;
        try {
          raw = clientPayload ? JSON.parse(clientPayload) : undefined;
        } catch {
          throw new UploadRouteError(
            400,
            "VALIDATION_ERROR",
            "clientPayload bukan JSON valid",
          );
        }

        const parsed = uploadClientPayloadSchema.safeParse(raw);
        if (!parsed.success) {
          throw new UploadRouteError(
            400,
            "VALIDATION_ERROR",
            "clientPayload tidak valid: wajib berisi meetingId (UUID), durationSeconds opsional (bilangan bulat positif)",
          );
        }

        const { meetingId } = parsed.data;
        if (!isRecordingPathnameForMeeting(pathname, meetingId)) {
          throw new UploadRouteError(
            400,
            "VALIDATION_ERROR",
            `Pathname upload harus berprefix recordings/${meetingId}/`,
          );
        }

        const db = getDb();
        const meeting = await db.query.meetings.findFirst({
          columns: { id: true },
          where: eq(meetings.id, meetingId),
        });
        if (!meeting) {
          throw new UploadRouteError(
            404,
            "NOT_FOUND",
            "Meeting tidak ditemukan",
          );
        }

        return {
          allowedContentTypes: RECORDING_ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: RECORDING_MAX_SIZE_BYTES,
          tokenPayload: JSON.stringify(parsed.data),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const payload = uploadClientPayloadSchema.parse(
          JSON.parse(tokenPayload ?? "null"),
        );
        if (!isRecordingPathnameForMeeting(blob.pathname, payload.meetingId)) {
          throw new Error(
            "Pathname blob tidak sesuai dengan meeting pada token",
          );
        }

        const db = getDb();
        // Idempoten terhadap blob_pathname — POST /api/recordings/confirm
        // mungkin sudah membuat row yang sama lebih dulu.
        const existing = await db.query.recordings.findFirst({
          columns: { id: true },
          where: eq(recordings.blobPathname, blob.pathname),
        });
        if (existing) return;

        // onConflictDoNothing: POST /api/recordings/confirm bisa insert
        // bersamaan; UNIQUE(blob_pathname) memastikan hanya satu row.
        await db
          .insert(recordings)
          .values({
            meetingId: payload.meetingId,
            blobUrl: blob.url,
            blobPathname: blob.pathname,
            mimeType: blob.contentType,
            durationSeconds: payload.durationSeconds,
            status: "uploaded",
          })
          .onConflictDoNothing({ target: recordings.blobPathname });
      },
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof UploadRouteError) {
      return jsonError(error.status, error.code, error.message);
    }
    const message =
      error instanceof Error
        ? error.message
        : "Kegagalan tak terduga saat memproses upload";
    return jsonError(500, "INTERNAL_ERROR", message);
  }
}
