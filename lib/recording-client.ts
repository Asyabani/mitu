import { transcribeRequestInit } from "@/lib/transcription-language";

// Memicu transkripsi (fire — respons route bisa selama 5 menit, jangan
// ditunggu). Bila `fromStatus` diberikan (retry dari 'failed'), tunggu sampai
// status di server BERUBAH dari nilai itu (maks ~10 detik) sebelum kembali —
// menghindari race polling membaca status basi lalu berhenti permanen.
export async function fireTranscribe(
  recordingId: string,
  fromStatus?: "uploaded" | "failed",
): Promise<void> {
  void fetch(
    `/api/recordings/${recordingId}/transcribe`,
    transcribeRequestInit(),
  ).catch(() => {
    // Diabaikan — polling status yang menentukan hasil akhir.
  });

  if (!fromStatus) return;
  for (let attempt = 0; attempt < 10; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    try {
      const res = await fetch(`/api/recordings/${recordingId}`);
      if (!res.ok) continue;
      const payload = (await res.json()) as { status?: string };
      if (payload.status && payload.status !== fromStatus) return;
    } catch {
      // Jaringan sedang goyah — coba lagi pada iterasi berikutnya.
    }
  }
}
