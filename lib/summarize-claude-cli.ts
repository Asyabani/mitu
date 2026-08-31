import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

import {
  meetingSummaryAiSchema,
  type MeetingSummaryAi,
} from "@/lib/validators";

// Ringkasan lewat Claude Code CLI dalam mode headless (docs/05 bagian 5b).
//
// Memakai langganan Claude Code yang sudah dibayar pengguna, bukan API
// Anthropic yang ditagih terpisah. Konsekuensinya dicatat di docs/05: hanya
// jalan di mesin yang punya CLI terautentikasi, dan pemakaiannya terhitung ke
// kuota langganan itu.

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

export class ClaudeCliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeCliError";
  }
}

type CliEnvelope = { is_error?: boolean; result?: string };

function runClaude(prompt: string): Promise<string> {
  const bin = process.env.CLAUDE_BIN ?? "claude";
  const model = process.env.CLAUDE_CLI_MODEL ?? "claude-sonnet-5";
  const timeoutMs = Number(
    process.env.CLAUDE_CLI_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS,
  );

  return new Promise((resolve, reject) => {
    const child = spawn(
      bin,
      [
        "-p",
        "--output-format", "json",
        // Tanpa tool dan tanpa MCP: ini murni panggilan teks, tidak boleh
        // menyentuh filesystem atau jaringan proyek.
        "--allowed-tools", "",
        "--strict-mcp-config",
        "--max-turns", "1",
        "--model", model,
      ],
      {
        // cwd netral supaya CLAUDE.md proyek tidak ikut termuat ke konteksnya.
        cwd: tmpdir(),
        env: process.env,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => (stderr += c));

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(
        new ClaudeCliError(
          `Claude CLI melewati batas waktu ${Math.round(timeoutMs / 60000)} menit dan dihentikan.`,
        ),
      );
    }, timeoutMs);

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(
        new ClaudeCliError(
          `Gagal menjalankan '${bin}': ${error.message}. Pastikan Claude Code terpasang dan sudah login, atau set CLAUDE_BIN ke path-nya.`,
        ),
      );
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const tail = stderr.trim().split("\n").slice(-3).join(" | ");
        reject(
          new ClaudeCliError(
            `Claude CLI gagal (exit ${code}): ${tail || "tanpa keterangan"}`,
          ),
        );
        return;
      }
      let envelope: CliEnvelope;
      try {
        envelope = JSON.parse(stdout) as CliEnvelope;
      } catch {
        reject(
          new ClaudeCliError(
            `Keluaran Claude CLI bukan JSON: ${stdout.slice(0, 200)}`,
          ),
        );
        return;
      }
      if (envelope.is_error || typeof envelope.result !== "string") {
        reject(new ClaudeCliError("Claude CLI membalas dengan status error."));
        return;
      }
      resolve(envelope.result);
    });

    child.stdin.end(prompt);
  });
}

// Model kerap membungkus JSON dengan pagar markdown atau kalimat pengantar
// meski diminta tidak. Ambil objek JSON terluar alih-alih menolak mentah.
function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
  const candidate = fenced ? fenced[1]! : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new ClaudeCliError(
      `Tidak menemukan objek JSON pada balasan Claude CLI: ${text.slice(0, 200)}`,
    );
  }
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new ClaudeCliError(
      `Objek JSON pada balasan Claude CLI tidak bisa diparse: ${text.slice(0, 200)}`,
    );
  }
}

const OUTPUT_CONTRACT = `Balas HANYA satu objek JSON, tanpa pagar markdown dan tanpa kalimat pengantar, dengan bentuk persis:
{
  "summaryMd": "string — ringkasan meeting dalam markdown Bahasa Indonesia, padat, maksimal ~300 kata",
  "decisions": ["string — satu keputusan yang benar-benar disepakati per elemen; array kosong bila tidak ada"],
  "actionItems": [
    {
      "description": "string — tindak lanjut konkret",
      "assignee": "string atau null — hanya bila disebut eksplisit",
      "dueDate": "YYYY-MM-DD atau null — hanya bila disebut eksplisit"
    }
  ]
}`;

export async function summarizeWithClaudeCli(
  body: string,
): Promise<MeetingSummaryAi> {
  const base = [
    "Kamu adalah notulis profesional berbahasa Indonesia.",
    "Jangan mengarang informasi yang tidak ada di bahan.",
    "",
    OUTPUT_CONTRACT,
    "",
    "Bahan meeting:",
    body,
  ].join("\n");

  const first = await runClaude(base);
  const parsedFirst = meetingSummaryAiSchema.safeParse(extractJson(first));
  if (parsedFirst.success) return parsedFirst.data;

  // Satu percobaan ulang dengan kesalahan validasinya disebutkan; lebih murah
  // daripada menggagalkan seluruh ringkasan karena satu field meleset.
  const issues = parsedFirst.error.issues
    .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
    .join("; ");
  const retry = await runClaude(
    `${base}\n\nBalasan sebelumnya ditolak validator dengan kesalahan: ${issues}. Perbaiki dan balas ulang HANYA JSON yang sesuai bentuk di atas.`,
  );
  const parsedRetry = meetingSummaryAiSchema.safeParse(extractJson(retry));
  if (parsedRetry.success) return parsedRetry.data;
  throw new ClaudeCliError(
    `Balasan Claude CLI tidak sesuai skema ringkasan: ${issues}`,
  );
}
