import { TRANSCRIPTION_LANGUAGE_STORAGE_KEY } from "@/components/settings-language";

// RequestInit untuk POST /api/recordings/[id]/transcribe — menyertakan
// preferensi bahasa dari /settings (localStorage). Hanya untuk sisi client.
export function transcribeRequestInit(): RequestInit {
  const language =
    typeof window !== "undefined"
      ? window.localStorage.getItem(TRANSCRIPTION_LANGUAGE_STORAGE_KEY)
      : null;
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language: language ?? "id" }),
  };
}
