"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";

import { useRecordingStatus } from "@/hooks/use-recording-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";
import { transcribeRequestInit } from "@/lib/transcription-language";
import { cn } from "@/lib/utils";

export type MeetingRecordingStatus =
  | "uploaded"
  | "transcribing"
  | "transcribed"
  | "failed";

export type MeetingTranscriptSegmentData = {
  start: number;
  end: number;
  text: string;
};

export type MeetingRecordingData = {
  id: string;
  status: MeetingRecordingStatus;
  mimeType: string | null;
  sizeBytes: number | null;
  durationSeconds: number | null;
  errorMessage: string | null;
  createdAt: string; // ISO 8601
  transcript: {
    id: string;
    language: string;
    text: string;
    segments: MeetingTranscriptSegmentData[] | null;
  } | null;
};

function StatusBadge({ status }: { status: MeetingRecordingStatus }) {
  switch (status) {
    case "uploaded":
      return <Badge variant="secondary">Terunggah</Badge>;
    case "transcribing":
      return (
        <Badge className="gap-1 border-transparent bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
          <Loader2 className="size-3 animate-spin" />
          Ditranskripsi…
        </Badge>
      );
    case "transcribed":
      return (
        <Badge className="border-transparent bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-400">
          Transkrip selesai
        </Badge>
      );
    case "failed":
      return <Badge variant="destructive">Gagal</Badge>;
  }
}

export function MeetingRecordingItem({
  recording,
}: {
  recording: MeetingRecordingData;
}) {
  const router = useRouter();
  const [pollOn, setPollOn] = React.useState(
    recording.status === "uploaded" || recording.status === "transcribing",
  );
  const [kicked, setKicked] = React.useState(false);
  const kickTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const { data: live } = useRecordingStatus(pollOn ? recording.id : null);

  const status: MeetingRecordingStatus =
    live?.status ?? (kicked ? "transcribing" : recording.status);
  const errorMessage = live ? live.errorMessage : recording.errorMessage;
  const durationSeconds = live?.durationSeconds ?? recording.durationSeconds;

  const hasTranscript = Boolean(recording.transcript);
  const liveStatus = live?.status;
  React.useEffect(() => {
    // Muat ulang data server begitu transkrip selesai agar teksnya tampil.
    if (liveStatus === "transcribed" && !hasTranscript) {
      router.refresh();
    }
  }, [liveStatus, hasTranscript, router]);

  React.useEffect(() => {
    return () => {
      if (kickTimer.current) clearTimeout(kickTimer.current);
    };
  }, []);

  function startTranscription() {
    setKicked(true);
    setPollOn(false);
    // Fire-and-poll: jangan tunggu respons transcribe (bisa berjalan lama);
    // status diikuti lewat polling GET /api/recordings/[id].
    void fetch(
      `/api/recordings/${recording.id}/transcribe`,
      transcribeRequestInit(),
    ).catch(() => {});
    kickTimer.current = setTimeout(() => setPollOn(true), 1500);
  }

  // Player + transkrip klik-untuk-seek
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [currentTime, setCurrentTime] = React.useState(0);

  function seekTo(start: number) {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = start;
    void el.play().catch(() => {});
  }

  const segments = recording.transcript?.segments ?? null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-medium">
          <span>Rekaman {formatDateTime(recording.createdAt)}</span>
          <StatusBadge status={status} />
        </CardTitle>
        <div className="text-xs text-muted-foreground">
          {durationSeconds != null && (
            <span>Durasi {formatDuration(durationSeconds)}</span>
          )}
          {durationSeconds != null && recording.sizeBytes != null && (
            <span> · </span>
          )}
          {recording.sizeBytes != null && (
            <span>{formatBytes(recording.sizeBytes)}</span>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <audio
          ref={audioRef}
          controls
          preload="none"
          src={`/api/recordings/${recording.id}/audio`}
          className="w-full"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        >
          Browser Anda tidak mendukung pemutaran audio.
        </audio>

        {status === "uploaded" && (
          <div>
            <Button size="sm" onClick={startTranscription}>
              <Sparkles />
              Transkripsikan
            </Button>
          </div>
        )}

        {status === "transcribing" && (
          <div aria-live="polite" className="flex flex-col gap-1.5">
            <p className="text-sm text-muted-foreground">
              Transkripsi sedang berjalan…
            </p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
            </div>
          </div>
        )}

        {status === "failed" && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <p>
              Transkripsi gagal: {errorMessage ?? "penyebab tidak diketahui"}.
              Coba lagi atau periksa file rekaman.
            </p>
            <Button size="sm" variant="destructive" onClick={startTranscription}>
              <RefreshCw />
              Coba Transkripsi Ulang
            </Button>
          </div>
        )}

        {status === "transcribed" && recording.transcript && (
          <div className="flex flex-col gap-1.5">
            <h4 className="text-sm font-medium">Transkrip</h4>
            {segments && segments.length > 0 ? (
              <ol className="flex flex-col gap-1">
                {segments.map((seg, i) => {
                  const active =
                    currentTime >= seg.start && currentTime < seg.end;
                  return (
                    <li key={i}>
                      <div
                        className={cn(
                          "flex items-start gap-2 rounded-md px-2 py-1 text-sm",
                          active && "bg-primary/10",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => seekTo(seg.start)}
                          aria-label={`Lompat ke menit ${formatDuration(seg.start)}`}
                          className="shrink-0 rounded font-mono text-xs text-primary tabular-nums underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          [{formatDuration(seg.start)}]
                        </button>
                        <span className="leading-relaxed">{seg.text}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="text-sm whitespace-pre-wrap leading-relaxed">
                {recording.transcript.text}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
