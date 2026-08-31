"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type RecordingStatusPayload = {
  id: string;
  status: "uploaded" | "transcribing" | "transcribed" | "failed";
  errorMessage: string | null;
  durationSeconds: number | null;
  hasTranscript: boolean;
};

const POLL_INTERVAL_MS = 3000;

// Polling GET /api/recordings/[id] tiap 3 detik selama status masih berjalan
// (docs/04 bagian 3.3, docs/06 bagian 5a). Berhenti saat transcribed/failed.
export function useRecordingStatus(recordingId: string | null) {
  const [data, setData] = useState<RecordingStatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prevRecordingId, setPrevRecordingId] = useState(recordingId);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // recordingId yang statusnya sudah terminal — dikunci per id sehingga tidak
  // perlu di-reset saat render (aturan react-hooks/refs) ketika id berganti.
  const terminalForRef = useRef<string | null>(null);

  // Reset state saat recordingId berganti — dilakukan saat render sesuai
  // pola resmi React, bukan di dalam effect (react-hooks/set-state-in-effect).
  if (prevRecordingId !== recordingId) {
    setPrevRecordingId(recordingId);
    setData(null);
    setError(null);
  }

  const stop = useCallback(() => {
    if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  const fetchOnce = useCallback(
    async (force = false) => {
      if (!recordingId) return;
      // Setelah status terminal terlihat, abaikan respons polling yang datang
      // terlambat (out-of-order) agar tidak menimpa status akhir.
      if (!force && terminalForRef.current === recordingId) return;
      try {
        const res = await fetch(`/api/recordings/${recordingId}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as RecordingStatusPayload;
        if (!force && terminalForRef.current === recordingId) return;
        setData(payload);
        setError(null);
        if (payload.status === "transcribed" || payload.status === "failed") {
          terminalForRef.current = recordingId;
          stop();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Gagal memuat status");
      }
    },
    [recordingId, stop],
  );

  useEffect(() => {
    if (!recordingId) return;
    // Sesi polling baru: lepas kunci terminal supaya id yang sama masih bisa
    // dipantau lagi (mis. rekam ulang lalu kembali ke rekaman ini).
    terminalForRef.current = null;
    // Fetch pertama dijalankan lewat callback timer (tick berikutnya) agar
    // setState hanya terjadi di callback async, bukan sinkron di badan effect.
    const kickoff = setTimeout(() => void fetchOnce(), 0);
    timer.current = setInterval(() => void fetchOnce(), POLL_INTERVAL_MS);
    return () => {
      clearTimeout(kickoff);
      stop();
    };
  }, [recordingId, fetchOnce, stop]);

  return { data, error, refresh: () => fetchOnce(true) };
}
