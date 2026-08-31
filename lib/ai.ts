import { generateObject, transcribe } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";

import { RECORDING_TRANSCRIBE_MAX_BYTES } from "@/lib/blob";
import { summarizeWithClaudeCli } from "@/lib/summarize-claude-cli";
import { transcribeLocally } from "@/lib/transcribe-local";
import {
  meetingSummaryAiSchema,
  type MeetingSummaryAi,
} from "@/lib/validators";

export const SUMMARY_MODEL = "anthropic/claude-sonnet-5";
// ID model yang sama tanpa prefix provider — dipakai saat memanggil Anthropic
// langsung, di mana provider sudah ditentukan oleh kliennya.
export const SUMMARY_MODEL_DIRECT = "claude-sonnet-5";
export const DEFAULT_TRANSCRIPTION_LANGUAGE = "id";

// --- Pemilihan backend ------------------------------------------------------
//
// Urutannya: pilihan eksplisit lewat env, lalu kunci provider langsung, lalu
// AI Gateway, dan terakhir jalur tanpa biaya tambahan (whisper lokal / Claude
// Code CLI). Jadi tanpa konfigurasi apa pun, aplikasi tetap bisa bekerja.

export type TranscriptionBackend = "openai" | "gateway" | "local";
export type SummaryBackend = "anthropic" | "gateway" | "claude-cli";

export function transcriptionBackend(): TranscriptionBackend {
  const forced = process.env.TRANSCRIPTION_BACKEND;
  if (forced === "openai" || forced === "gateway" || forced === "local") {
    return forced;
  }
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.AI_GATEWAY_API_KEY) return "gateway";
  return "local";
}

export function summaryBackend(): SummaryBackend {
  const forced = process.env.SUMMARY_BACKEND;
  if (
    forced === "anthropic" ||
    forced === "gateway" ||
    forced === "claude-cli"
  ) {
    return forced;
  }
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.AI_GATEWAY_API_KEY) return "gateway";
  return "claude-cli";
}

export class MissingAiCredentialsError extends Error {
  constructor(task: string, key: string) {
    super(
      `${task} diset ke backend yang butuh ${key}, tetapi variabel itu kosong. ` +
        `Isi di .env.development.local, atau kosongkan pilihan backend agar jatuh ke jalur lokal.`,
    );
    this.name = "MissingAiCredentialsError";
  }
}

/**
 * Label model yang dicatat di kolom `summaries.model`. Harus mencerminkan
 * backend yang benar-benar dipakai, bukan konstanta tetap — kalau tidak, baris
 * hasil Claude Code CLI akan tercatat seolah datang dari API Anthropic.
 */
export function summaryModelLabel(): string {
  switch (summaryBackend()) {
    case "anthropic":
      return SUMMARY_MODEL_DIRECT;
    case "gateway":
      return SUMMARY_MODEL;
    case "claude-cli":
      return `claude-cli/${process.env.CLAUDE_CLI_MODEL ?? SUMMARY_MODEL_DIRECT}`;
  }
}

/**
 * Batas ukuran berkas yang boleh ditranskripsi, atau null bila tak terbatas.
 * whisper-1 lewat API menolak di atas 25 MB; whisper lokal tidak punya batas
 * itu, jadi rekaman panjang justru hanya bisa ditranskripsi di jalur lokal.
 */
export function transcriptionMaxBytes(): number | null {
  return transcriptionBackend() === "local"
    ? null
    : RECORDING_TRANSCRIBE_MAX_BYTES;
}

// --- Transkripsi ------------------------------------------------------------

export type TranscriptionOutput = {
  text: string;
  language: string;
  durationSeconds: number | null;
  model: string;
  segments: { start: number; end: number; text: string }[];
};

export async function transcribeAudio(
  audio: ArrayBuffer,
  language: string = DEFAULT_TRANSCRIPTION_LANGUAGE,
  extension = "webm",
): Promise<TranscriptionOutput> {
  const backend = transcriptionBackend();

  if (backend === "local") {
    const local = await transcribeLocally(audio, language, extension);
    return {
      text: local.text,
      language: local.language,
      durationSeconds:
        local.duration != null ? Math.round(local.duration) : null,
      model: local.model,
      segments: local.segments,
    };
  }

  let model;
  if (backend === "openai") {
    if (!process.env.OPENAI_API_KEY) {
      throw new MissingAiCredentialsError("Transkripsi", "OPENAI_API_KEY");
    }
    model = createOpenAI({ apiKey: process.env.OPENAI_API_KEY }).transcription(
      "whisper-1",
    );
  } else {
    if (!process.env.AI_GATEWAY_API_KEY) {
      throw new MissingAiCredentialsError("Transkripsi", "AI_GATEWAY_API_KEY");
    }
    model = "openai/whisper-1";
  }

  const result = await transcribe({
    model,
    audio: new Uint8Array(audio),
    providerOptions: { openai: { language } },
  });
  return {
    text: result.text,
    language: result.language ?? language,
    durationSeconds:
      result.durationInSeconds != null
        ? Math.round(result.durationInSeconds)
        : null,
    model: typeof model === "string" ? model : "whisper-1",
    segments: result.segments.map((s) => ({
      start: s.startSecond,
      end: s.endSecond,
      text: s.text,
    })),
  };
}

// --- Ringkasan --------------------------------------------------------------

export type MeetingSummaryInput = {
  title: string;
  meetingDate: string;
  participants: string[];
  agenda: string | null;
  notesMd: string | null;
  transcriptText: string | null;
};

function summaryBody(input: MeetingSummaryInput): string {
  return [
    `Judul meeting: ${input.title}`,
    `Tanggal: ${input.meetingDate}`,
    input.participants.length > 0
      ? `Peserta: ${input.participants.join(", ")}`
      : null,
    input.agenda ? `Agenda:\n${input.agenda}` : null,
    input.notesMd ? `Catatan tertulis:\n${input.notesMd}` : null,
    input.transcriptText ? `Transkrip rekaman:\n${input.transcriptText}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function summarizeMeeting(
  input: MeetingSummaryInput,
): Promise<MeetingSummaryAi> {
  const backend = summaryBackend();
  const body = summaryBody(input);

  if (backend === "claude-cli") {
    return summarizeWithClaudeCli(body);
  }

  let model;
  if (backend === "anthropic") {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new MissingAiCredentialsError("Ringkasan AI", "ANTHROPIC_API_KEY");
    }
    model = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(
      SUMMARY_MODEL_DIRECT,
    );
  } else {
    if (!process.env.AI_GATEWAY_API_KEY) {
      throw new MissingAiCredentialsError("Ringkasan AI", "AI_GATEWAY_API_KEY");
    }
    model = SUMMARY_MODEL;
  }

  const { object } = await generateObject({
    model,
    schema: meetingSummaryAiSchema,
    prompt: [
      "Kamu adalah notulis profesional berbahasa Indonesia.",
      "Berdasarkan bahan meeting berikut, buat:",
      "1. summaryMd — ringkasan meeting dalam markdown Bahasa Indonesia yang padat (heading, bullet), maksimal ~300 kata.",
      "2. decisions — daftar keputusan yang benar-benar disepakati (string per keputusan; kosongkan bila tidak ada).",
      "3. actionItems — daftar tindak lanjut konkret; sertakan assignee dan dueDate (YYYY-MM-DD) hanya bila disebut eksplisit.",
      "Jangan mengarang informasi yang tidak ada di bahan.",
      "",
      body,
    ].join("\n"),
  });
  return object;
}
