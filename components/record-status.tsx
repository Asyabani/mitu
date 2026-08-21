"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, LoaderCircle, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useRecordingStatus } from "@/hooks/use-recording-status";
import { formatDuration } from "@/lib/format";
import { transcribeRequestInit } from "@/lib/transcription-language";
import { cn } from "@/lib/utils";

type RecordStatusProps = {
  recordingId: string;
  meetingId: string;
};

// Status transkripsi setelah upload (docs/06 bagian 5a langkah 4-6).
// Remount RecordStatusInner (via key) me-restart polling useRecordingStatus
// setelah "Coba Transkripsi Ulang".
export function RecordStatus({ recordingId, meetingId }: RecordStatusProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <RecordStatusInner
      key={attempt}
      recordingId={recordingId}
      meetingId={meetingId}
      onRetryStarted={() => setAttempt((a) => a + 1)}
    />
  );
}

function RecordStatusInner({
  recordingId,
  meetingId,
  onRetryStarted,
}: RecordStatusProps & { onRetryStarted: () => void }) {
  const { data, error } = useRecordingStatus(recordingId);
  const [retryPending, setRetryPending] = useState(false);

  async function handleRetry() {
    setRetryPending(true);
    // Fire-and-forget: route transcribe bisa berjalan sampai 5 menit.
    void fetch(
      `/api/recordings/${recordingId}/transcribe`,
      transcribeRequestInit(),
    ).catch(() => {
      // Diabaikan; polling di bawah yang menentukan status akhir.
    });
    // Beri waktu route menset status 'transcribing' sebelum polling dimulai lagi.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    onRetryStarted();
  }

  const status = data?.status;

  return (
    <div
      className="flex flex-col items-center gap-4 text-center"
      aria-live="polite"
    >
      {!data && !error && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Memuat status rekaman…
        </p>
      )}

      {error && !data && (
        <p className="text-sm text-destructive">
          Gagal memuat status rekaman. Periksa koneksi.
        </p>
      )}

      {status === "uploaded" && (
        <>
          <Badge variant="secondary">Terunggah</Badge>
          <p className="text-sm text-muted-foreground">
            Menunggu transkripsi dimulai…
          </p>
        </>
      )}

      {status === "transcribing" && (
        <>
          <Badge className="bg-blue-600 text-white dark:bg-blue-500">
            <LoaderCircle className="animate-spin" aria-hidden="true" />
            Ditranskripsi…
          </Badge>
          <p className="text-sm text-muted-foreground">
            Transkrip sedang dibuat. Kamu boleh meninggalkan halaman ini; status
            tetap terlihat di tab Rekaman &amp; Transkrip meeting terkait.
          </p>
        </>
      )}

      {status === "transcribed" && (
        <>
          <Badge className="bg-emerald-600 text-white dark:bg-emerald-500">
            Transkrip selesai
          </Badge>
          {data?.durationSeconds != null && data.durationSeconds > 0 && (
            <p className="text-sm text-muted-foreground">
              Durasi rekaman {formatDuration(data.durationSeconds)}.
            </p>
          )}
          <Link
            href={`/meetings/${meetingId}`}
            className={cn(buttonVariants({ size: "lg" }), "w-full")}
          >
            Buka Meeting
            <ArrowRight aria-hidden="true" />
          </Link>
        </>
      )}

      {status === "failed" && (
        <>
          <Badge variant="destructive">Gagal</Badge>
          <p className="text-sm text-muted-foreground">
            Transkripsi gagal
            {data?.errorMessage ? `: ${data.errorMessage}` : ""}. Coba lagi atau
            periksa file rekaman.
          </p>
          <Button
            variant="outline"
            className="h-12 w-full"
            disabled={retryPending}
            onClick={() => void handleRetry()}
          >
            {retryPending ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            Coba Transkripsi Ulang
          </Button>
        </>
      )}

      {status !== "transcribed" && (
        <Link
          href={`/meetings/${meetingId}`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Lihat meeting terkait
        </Link>
      )}
    </div>
  );
}
