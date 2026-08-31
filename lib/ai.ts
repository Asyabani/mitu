import { generateObject, transcribe } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import {
  meetingSummaryAiSchema,
  type MeetingSummaryAi,
} from "@/lib/validators";

export const SUMMARY_MODEL = "anthropic/claude-sonnet-5";
// ID model yang sama, tetapi tanpa prefix provider — dipakai saat memanggil
// Anthropic langsung, di mana provider sudah ditentukan oleh kliennya.
export const SUMMARY_MODEL_DIRECT = "claude-sonnet-5";
export const DEFAULT_TRANSCRIPTION_LANGUAGE = "id";

// Tanpa kredensial apa pun, AI SDK melempar pesan Gateway berbahasa Inggris yang
// tidak menyebut variabel mana yang harus diisi. Guard ini menggantinya dengan
// instruksi yang bisa langsung dikerjakan, sejalan dengan guard penyimpanan.
export class MissingAiCredentialsError extends Error {
  constructor(task: string, keys: string[]) {
    super(
      `${task} belum dikonfigurasi: isi salah satu dari ${keys.join(" atau ")} ` +
        `di .env.development.local, lalu jalankan ulang. Mengulang sekarang akan gagal lagi.`,
    );
    this.name = "MissingAiCredentialsError";
  }
}

// OPENAI_API_KEY dipakai langsung bila tersedia; tanpa itu, string model ID
// dirutekan lewat Vercel AI Gateway (AI_GATEWAY_API_KEY) — provider default AI SDK.
function transcriptionModel() {
  if (process.env.OPENAI_API_KEY) {
    return createOpenAI({ apiKey: process.env.OPENAI_API_KEY }).transcription(
      "whisper-1",
    );
  }
  if (!process.env.AI_GATEWAY_API_KEY) {
    throw new MissingAiCredentialsError("Transkripsi", [
      "OPENAI_API_KEY",
      "AI_GATEWAY_API_KEY",
    ]);
  }
  return "openai/whisper-1";
}

// ANTHROPIC_API_KEY dipakai langsung bila tersedia; tanpa itu, string model ID
// dirutekan lewat Vercel AI Gateway (AI_GATEWAY_API_KEY) — provider default AI SDK.
function summaryModel() {
  if (process.env.ANTHROPIC_API_KEY) {
    return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(
      SUMMARY_MODEL_DIRECT,
    );
  }
  if (!process.env.AI_GATEWAY_API_KEY) {
    throw new MissingAiCredentialsError("Ringkasan AI", [
      "ANTHROPIC_API_KEY",
      "AI_GATEWAY_API_KEY",
    ]);
  }
  return SUMMARY_MODEL;
}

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
): Promise<TranscriptionOutput> {
  const model = transcriptionModel();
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

export type MeetingSummaryInput = {
  title: string;
  meetingDate: string;
  participants: string[];
  agenda: string | null;
  notesMd: string | null;
  transcriptText: string | null;
};

export async function summarizeMeeting(
  input: MeetingSummaryInput,
): Promise<MeetingSummaryAi> {
  const parts = [
    `Judul meeting: ${input.title}`,
    `Tanggal: ${input.meetingDate}`,
    input.participants.length > 0
      ? `Peserta: ${input.participants.join(", ")}`
      : null,
    input.agenda ? `Agenda:\n${input.agenda}` : null,
    input.notesMd ? `Catatan tertulis:\n${input.notesMd}` : null,
    input.transcriptText ? `Transkrip rekaman:\n${input.transcriptText}` : null,
  ].filter(Boolean);

  const { object } = await generateObject({
    model: summaryModel(),
    schema: meetingSummaryAiSchema,
    prompt: [
      "Kamu adalah notulis profesional berbahasa Indonesia.",
      "Berdasarkan bahan meeting berikut, buat:",
      "1. summaryMd — ringkasan meeting dalam markdown Bahasa Indonesia yang padat (heading, bullet), maksimal ~300 kata.",
      "2. decisions — daftar keputusan yang benar-benar disepakati (string per keputusan; kosongkan bila tidak ada).",
      "3. actionItems — daftar tindak lanjut konkret; sertakan assignee dan dueDate (YYYY-MM-DD) hanya bila disebut eksplisit.",
      "Jangan mengarang informasi yang tidak ada di bahan.",
      "",
      ...parts,
    ].join("\n"),
  });
  return object;
}
