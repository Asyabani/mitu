import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { del as blobDel, get as blobGet } from "@vercel/blob";

import { isRecordingPathname } from "@/lib/blob";

// Lapisan penyimpanan rekaman (docs/05 bagian 3).
//
// Dua driver dengan kontrak yang sama:
//   'vercel-blob' — dipakai bila BLOB_READ_WRITE_TOKEN tersedia (produksi).
//   'local'       — menulis ke disk; dev/pemakaian pribadi tanpa akun Vercel.
//
// Nama tabel dan kolom tidak berubah: kolom `blob_pathname` tetap menjadi kunci
// objek pada kedua driver, sehingga sisa aplikasi tidak perlu tahu driver mana
// yang aktif.

export type StorageDriver = "vercel-blob" | "local";

export function storageDriver(): StorageDriver {
  const forced = process.env.RECORDING_STORAGE;
  if (forced === "local" || forced === "vercel-blob") return forced;
  return process.env.BLOB_READ_WRITE_TOKEN ? "vercel-blob" : "local";
}

export function localStorageRoot(): string {
  return (
    process.env.RECORDING_STORAGE_DIR ?? path.join(process.cwd(), ".data")
  );
}

export class StoragePathError extends Error {
  constructor(pathname: string) {
    super(`Pathname penyimpanan tidak valid: ${pathname}`);
    this.name = "StoragePathError";
  }
}

// Menolak traversal (../) dan bentuk pathname di luar konvensi sebelum menyentuh
// filesystem. Dipakai driver lokal saja; Vercel Blob memakai key, bukan path.
function resolveLocalPath(pathname: string): string {
  if (!isRecordingPathname(pathname)) throw new StoragePathError(pathname);
  const root = path.resolve(localStorageRoot());
  const full = path.resolve(root, pathname);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new StoragePathError(pathname);
  }
  return full;
}

export type PutResult = { url: string; size: number };

/**
 * Menyimpan satu objek rekaman. `body` di-stream sehingga rekaman besar tidak
 * pernah ditahan seluruhnya di memori. Melempar StorageLimitError bila melewati
 * `maxBytes`, setelah membuang berkas parsial.
 */
export class StorageLimitError extends Error {
  constructor(readonly maxBytes: number) {
    super(`Ukuran melebihi batas ${maxBytes} byte`);
    this.name = "StorageLimitError";
  }
}

export async function putRecording(
  pathname: string,
  body: ReadableStream<Uint8Array>,
  options: { contentType: string; maxBytes: number },
): Promise<PutResult> {
  const full = resolveLocalPath(pathname);
  await mkdir(path.dirname(full), { recursive: true });

  let size = 0;
  const counted = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > options.maxBytes) {
            throw new StorageLimitError(options.maxBytes);
          }
          controller.enqueue(value);
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      } finally {
        reader.releaseLock();
      }
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(counted as Parameters<typeof Readable.fromWeb>[0]),
      createWriteStream(full),
    );
  } catch (error) {
    await unlink(full).catch(() => {});
    throw error;
  }

  // Bukan URL yang bisa diambil browser: playback selalu lewat
  // GET /api/recordings/[id]/audio. Prefix menandai driver asal barisnya.
  return { url: `local:${pathname}`, size };
}

export type StoredObject = {
  stream: ReadableStream<Uint8Array>;
  contentType: string | null;
  totalSize: number;
  contentLength: number;
  contentRange: string | null;
};

function parseRange(
  range: string | null,
  totalSize: number,
): { start: number; end: number } | null {
  if (!range) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;

  // Bentuk sufiks "bytes=-N": N byte terakhir.
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, totalSize - suffix), end: totalSize - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd === "" ? totalSize - 1 : Number(rawEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start > end || start >= totalSize) return null;
  return { start, end: Math.min(end, totalSize - 1) };
}

/** Mengambil objek; mengembalikan null bila tidak ada. */
export async function getRecording(
  pathname: string,
  range: string | null = null,
): Promise<StoredObject | null> {
  if (storageDriver() === "vercel-blob") {
    const result = await blobGet(pathname, {
      access: "private",
      ...(range ? { headers: { Range: range } } : {}),
    });
    if (!result || result.statusCode !== 200) return null;
    const contentRange = result.headers.get("content-range");
    const partLength = result.headers.get("content-length");
    return {
      stream: result.stream as ReadableStream<Uint8Array>,
      contentType: result.blob.contentType ?? null,
      totalSize: result.blob.size,
      contentLength: partLength ? Number(partLength) : result.blob.size,
      contentRange: range && contentRange ? contentRange : null,
    };
  }

  const full = resolveLocalPath(pathname);
  let info;
  try {
    info = await stat(full);
  } catch {
    return null;
  }

  const totalSize = info.size;
  const parsed = parseRange(range, totalSize);
  const start = parsed?.start ?? 0;
  const end = parsed?.end ?? totalSize - 1;
  const node = createReadStream(full, { start, end });
  return {
    stream: Readable.toWeb(node) as ReadableStream<Uint8Array>,
    contentType: null, // pemanggil memakai mime_type dari database
    totalSize,
    contentLength: end - start + 1,
    contentRange: parsed ? `bytes ${start}-${end}/${totalSize}` : null,
  };
}

/** Menghapus objek; pathname yang sudah tidak ada diabaikan. */
export async function deleteRecordings(pathnames: string[]): Promise<void> {
  if (pathnames.length === 0) return;
  if (storageDriver() === "vercel-blob") {
    await blobDel(pathnames);
    return;
  }
  await Promise.all(
    pathnames.map(async (pathname) => {
      try {
        await unlink(resolveLocalPath(pathname));
      } catch {
        // Berkas sudah hilang atau pathname tidak valid — baris DB tetap dihapus.
      }
    }),
  );
}
