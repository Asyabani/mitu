import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { meetings, recordings } from "@/db/schema";
import {
  RECORDING_ALLOWED_CONTENT_TYPES,
  RECORDING_MAX_SIZE_BYTES,
  isRecordingPathnameForMeeting,
  recordingExtensionForMime,
  recordingPathname,
} from "@/lib/blob";
import {
  StorageLimitError,
  putRecording,
  storageDriver,
} from "@/lib/storage";
import { uploadClientPayloadSchema } from "@/lib/validators";

// Endpoint tunggal untuk menyiapkan penyimpanan rekaman (docs/04 bagian 3.1).
// Bentuknya mengikuti driver penyimpanan yang aktif:
//
// - Driver 'local': body request berisi audionya langsung, di-stream ke disk.
// - Driver 'vercel-blob': protokol client upload Vercel Blob, yaitu
//   1. token generation — validasi clientPayload + cross-check pathname, dan
//   2. callback onUploadCompleted — buat row `recordings` berstatus 'uploaded'.
//
// Keduanya mengembalikan { url, pathname } sehingga client bisa melanjutkan ke
// POST /api/recordings/confirm dengan cara yang sama.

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

function isAllowedContentType(contentType: string): boolean {
  const bare = contentType.split(";")[0]!.trim().toLowerCase();
  return RECORDING_ALLOWED_CONTENT_TYPES.some((allowed) => {
    const allowedBare = allowed.split(";")[0]!.trim().toLowerCase();
    if (allowedBare.endsWith("/*")) {
      return bare.startsWith(allowedBare.slice(0, -1));
    }
    return bare === allowedBare;
  });
}

// --- Driver lokal: audio dikirim langsung ke route ini ----------------------

async function handleLocalUpload(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const meetingId = url.searchParams.get("meetingId") ?? "";
  if (!z.uuid().safeParse(meetingId).success) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      "Query meetingId wajib berisi UUID valid",
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!isAllowedContentType(contentType)) {
    return jsonError(
      415,
      "VALIDATION_ERROR",
      `Tipe konten ${contentType || "(kosong)"} tidak didukung untuk rekaman`,
    );
  }

  // Content-Length hanya petunjuk awal; batas sebenarnya tetap ditegakkan
  // saat streaming, karena header bisa berbohong atau tidak dikirim.
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > RECORDING_MAX_SIZE_BYTES) {
    return jsonError(
      413,
      "VALIDATION_ERROR",
      `Ukuran rekaman melebihi batas ${Math.round(RECORDING_MAX_SIZE_BYTES / 1024 / 1024)} MB`,
    );
  }

  if (!request.body) {
    return jsonError(400, "VALIDATION_ERROR", "Body request kosong");
  }

  const db = getDb();
  const meeting = await db.query.meetings.findFirst({
    columns: { id: true },
    where: eq(meetings.id, meetingId),
  });
  if (!meeting) {
    return jsonError(404, "NOT_FOUND", "Meeting tidak ditemukan");
  }

  const pathname = recordingPathname(
    meetingId,
    recordingExtensionForMime(contentType),
  );

  try {
    const stored = await putRecording(pathname, request.body, {
      contentType,
      maxBytes: RECORDING_MAX_SIZE_BYTES,
    });
    return NextResponse.json({
      url: stored.url,
      pathname,
      size: stored.size,
      contentType,
    });
  } catch (error) {
    if (error instanceof StorageLimitError) {
      return jsonError(
        413,
        "VALIDATION_ERROR",
        `Ukuran rekaman melebihi batas ${Math.round(error.maxBytes / 1024 / 1024)} MB`,
      );
    }
    const message =
      error instanceof Error ? error.message : "Gagal menyimpan rekaman";
    return jsonError(500, "INTERNAL_ERROR", `Gagal menyimpan rekaman: ${message}`);
  }
}

// --- Driver Vercel Blob: protokol client upload -----------------------------

async function handleBlobUpload(request: Request): Promise<Response> {
  // Tanpa guard ini, handleUpload melempar pesan SDK berbahasa Inggris sebagai
  // 500 — dan @vercel/blob/client membuang body respons, sehingga perekam hanya
  // melihat "Failed to retrieve the client token" tanpa sebabnya.
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return jsonError(
      503,
      "BLOB_NOT_CONFIGURED",
      "Penyimpanan rekaman diset ke Vercel Blob tetapi BLOB_READ_WRITE_TOKEN kosong. " +
        "Isi token itu, atau set RECORDING_STORAGE=local untuk menyimpan rekaman di disk. " +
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

export async function POST(request: Request): Promise<Response> {
  return storageDriver() === "local"
    ? handleLocalUpload(request)
    : handleBlobUpload(request);
}
