import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Transkripsi lokal dengan faster-whisper (docs/05 bagian 4b).
//
// Dijalankan sebagai proses terpisah lewat `uv run`, bukan lewat AI SDK: tidak
// ada API yang dipanggil, tidak ada biaya per menit, dan berkas audio tidak
// pernah meninggalkan mesin ini. Model diunduh sekali lalu di-cache oleh uv +
// Hugging Face, sehingga panggilan berikutnya hanya menanggung waktu muat model.

const SCRIPT_RELATIVE = "scripts/transcribe_local.py";

// Rekaman panjang wajar makan waktu beberapa menit di CPU; batas ini hanya
// jaring pengaman supaya proses tidak menggantung selamanya.
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

export class LocalTranscriptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalTranscriptionError";
  }
}

export type LocalTranscriptionResult = {
  text: string;
  language: string;
  duration: number | null;
  model: string;
  segments: { start: number; end: number; text: string }[];
};

function runScript(
  audioPath: string,
  language: string,
): Promise<LocalTranscriptionResult> {
  const uv = process.env.UV_BIN ?? "uv";
  const timeoutMs = Number(
    process.env.WHISPER_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS,
  );

  return new Promise((resolve, reject) => {
    const child = spawn(
      uv,
      [
        "run",
        "--with",
        "faster-whisper",
        "python",
        path.join(process.cwd(), SCRIPT_RELATIVE),
        audioPath,
        language,
      ],
      { cwd: process.cwd(), env: process.env, stdio: ["ignore", "pipe", "pipe"] },
    );

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(
        new LocalTranscriptionError(
          `Transkripsi lokal melewati batas waktu ${Math.round(timeoutMs / 60000)} menit dan dihentikan.`,
        ),
      );
    }, timeoutMs);

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(
        new LocalTranscriptionError(
          `Gagal menjalankan '${uv}': ${error.message}. Pasang uv (https://docs.astral.sh/uv/) atau set UV_BIN ke path-nya.`,
        ),
      );
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        // Baris terakhir stderr biasanya memuat sebab sebenarnya; sisanya
        // adalah progres unduhan uv yang tidak berguna di pesan galat.
        const tail = stderr.trim().split("\n").slice(-4).join(" | ");
        reject(
          new LocalTranscriptionError(
            `Transkripsi lokal gagal (exit ${code}): ${tail || "tanpa keterangan"}`,
          ),
        );
        return;
      }
      try {
        resolve(JSON.parse(stdout) as LocalTranscriptionResult);
      } catch {
        reject(
          new LocalTranscriptionError(
            `Keluaran transkripsi lokal bukan JSON: ${stdout.slice(0, 200)}`,
          ),
        );
      }
    });
  });
}

export async function transcribeLocally(
  audio: ArrayBuffer,
  language: string,
  extension = "webm",
): Promise<LocalTranscriptionResult> {
  const dir = await mkdtemp(path.join(tmpdir(), "mitu-transcribe-"));
  const audioPath = path.join(dir, `audio.${extension}`);
  try {
    await writeFile(audioPath, Buffer.from(audio));
    return await runScript(audioPath, language);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
