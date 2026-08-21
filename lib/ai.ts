import { generateObject, transcribe } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import {
  meetingSummaryAiSchema,
  type MeetingSummaryAi,
} from "@/lib/validators";

export const SUMMARY_MODEL = "anthropic/claude-sonnet-5";
export const DEFAULT_TRANSCRIPTION_LANGUAGE = "id";

// OPENAI_API_KEY dipakai langsung bila tersedia; tanpa itu, string model ID
// dirutekan lewat Vercel AI Gateway (AI_GATEWAY_API_KEY) — provider default AI SDK.
function transcriptionModel() {
  if (process.env.OPENAI_API_KEY) {
    return createOpenAI({ apiKey: process.env.OPENAI_API_KEY }).transcription(
      "whisper-1",
    );
  }
  return "openai/whisper-1";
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
    model: SUMMARY_MODEL,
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
