"use client";

import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import {
  LoaderCircle,
  Mic,
  Pause,
  Play,
  Square,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { createMeeting } from "@/app/actions";
import { RecordLevelMeter } from "@/components/record-level-meter";
import { RecordStatus } from "@/components/record-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { recordingExtensionForMime, recordingPathname } from "@/lib/blob";
import { formatBytes, formatDate, formatDuration } from "@/lib/format";
import { fireTranscribe } from "@/lib/recording-client";

const UPLOAD_ERROR_FALLBACK = "Unggahan gagal. Coba lagi.";

export type RecorderStorageDriver = "local" | "vercel-blob";

type UploadOutcome = { url: string; pathname: string };

// Pesan yang sudah layak ditampilkan apa adanya ke pengguna, sehingga tidak
// perlu ditebak ulang di describeUploadFailure().
class UploadFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadFailure";
  }
}

// Driver lokal: audio dikirim langsung ke route unggah. Memakai XMLHttpRequest,
// bukan fetch, karena hanya XHR yang melaporkan progres unggahan — bar progres
// di fase "saving" bergantung pada itu.
function uploadToServer(
  meetingId: string,
  blob: Blob,
  contentType: string,
  onProgress: (percentage: number) => void,
): Promise<UploadOutcome> {
  return new Promise<UploadOutcome>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `/api/recordings/upload?meetingId=${encodeURIComponent(meetingId)}`,
    );
    xhr.setRequestHeader("Content-Type", contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      let body: { url?: string; pathname?: string; error?: { message?: string } } | null =
        null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.url && body.pathname) {
        onProgress(100);
        resolve({ url: body.url, pathname: body.pathname });
        return;
      }
      reject(
        new UploadFailure(
          body?.error?.message ?? `Unggahan gagal (HTTP ${xhr.status}).`,
        ),
      );
    };
    xhr.onerror = () =>
      reject(
        new UploadFailure(
          "Koneksi ke server terputus saat mengunggah. Pastikan server masih jalan lalu coba lagi.",
        ),
      );
    xhr.onabort = () => reject(new UploadFailure("Unggahan dibatalkan."));
    xhr.send(blob);
  });
}

// @vercel/blob/client membuang body respons saat permintaan token gagal — yang
// sampai ke sini hanya "Failed to retrieve the client token". Jadi alasan
// sebenarnya ditanyakan sekali lagi ke route yang sama (hanya di jalur error;
// pembuatan token tidak menulis apa pun ke database).
async function serverUploadError(meetingId: string): Promise<string | null> {
  try {
    const res = await fetch("/api/recordings/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: {
          pathname: recordingPathname(meetingId),
          callbackUrl: "/api/recordings/upload",
          clientPayload: JSON.stringify({ meetingId }),
          multipart: false,
        },
      }),
    });
    if (res.ok) return null;
    const body = (await res.json()) as { error?: { message?: string } };
    return body.error?.message ?? null;
  } catch {
    return null;
  }
}

async function describeUploadFailure(
  err: unknown,
  meetingId: string,
  driver: RecorderStorageDriver,
): Promise<string> {
  // Pesan dari server sudah spesifik; jangan ditimpa dugaan "offline".
  if (err instanceof UploadFailure) return err.message;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "Kamu sedang offline. Sambungkan internet lalu coba lagi.";
  }
  if (driver === "vercel-blob") {
    const fromServer = await serverUploadError(meetingId);
    if (fromServer) return fromServer;
  }
  if (err instanceof Error && err.message) {
    return `Unggahan gagal: ${err.message}`;
  }
  return UPLOAD_ERROR_FALLBACK;
}

export type RecorderMeetingOption = {
  id: string;
  title: string;
  meetingDate: string; // ISO 8601
};

type RecorderProps = {
  meetings: RecorderMeetingOption[];
  // Dari /record?meetingId= — rekaman langsung diarahkan ke meeting itu.
  initialMeetingId?: string | null;
  // Driver penyimpanan aktif di server; menentukan cara audio dikirim.
  storageDriver: RecorderStorageDriver;
};

const NEW_MEETING_VALUE = "__new__";
const PREFERRED_MIME_TYPE = "audio/webm;codecs=opus";
const FALLBACK_MIME_TYPE = "audio/webm";

type Phase =
  | "idle" // belum merekam
  | "recording" // MediaRecorder aktif
  | "paused" // MediaRecorder dijeda
  | "saving" // buat meeting draft + upload + confirm
  | "upload-error" // upload/simpan gagal; blob masih di memori
  | "done"; // row recordings dibuat; pantau status transkripsi

type SaveStep = "meeting" | "upload" | "confirm";

// Recorder rekam cepat /record (docs/05 bagian 2-3, docs/06 bagian 4.6 + 5a).
export function Recorder({
  meetings,
  initialMeetingId,
  storageDriver,
}: RecorderProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [micDenied, setMicDenied] = useState(false);
  const [targetValue, setTargetValue] = useState<string>(
    initialMeetingId ?? NEW_MEETING_VALUE,
  );
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [saveStep, setSaveStep] = useState<SaveStep>("meeting");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [savedMeetingId, setSavedMeetingId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState(UPLOAD_ERROR_FALLBACK);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeTypeRef = useRef<string>(FALLBACK_MIME_TYPE);
  const accumulatedMsRef = useRef(0);
  const lastResumeRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Blob hasil rekaman disimpan sampai upload dikonfirmasi sukses
  // (docs/05 bagian 3: dasar tombol "Unggah Ulang").
  const pendingRef = useRef<{ blob: Blob; durationSeconds: number } | null>(
    null,
  );
  const createdMeetingIdRef = useRef<string | null>(null);

  const isRecordingActive = phase === "recording" || phase === "paused";
  // Blob juga hanya ada di memori selama saving/upload-error — tanpa guard,
  // menutup tab di fase itu menghilangkan rekaman diam-diam.
  const needsUnloadGuard =
    isRecordingActive || phase === "saving" || phase === "upload-error";

  // Peringatkan sebelum tab ditutup saat merekam — chunks hanya ada di memori
  // (docs/05 bagian 2).
  useEffect(() => {
    if (!needsUnloadGuard) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [needsUnloadGuard]);

  // Bersihkan recorder, ticker, dan track mic saat unmount.
  useEffect(() => {
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function startTicker() {
    lastResumeRef.current = Date.now();
    tickRef.current = setInterval(() => {
      const running = lastResumeRef.current
        ? Date.now() - lastResumeRef.current
        : 0;
      setElapsedSeconds(
        Math.floor((accumulatedMsRef.current + running) / 1000),
      );
    }, 250);
  }

  function pauseTicker() {
    if (lastResumeRef.current !== null) {
      accumulatedMsRef.current += Date.now() - lastResumeRef.current;
      lastResumeRef.current = null;
    }
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
    setElapsedSeconds(Math.floor(accumulatedMsRef.current / 1000));
  }

  function releaseStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
  }

  async function startRecording() {
    setMicDenied(false);

    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      toast.error("Browser ini tidak mendukung perekaman audio.");
      return;
    }

    let mediaStream: MediaStream;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMicDenied(true);
      return;
    }

    // Pilih mime yang benar-benar didukung; Safari tidak mendukung webm dan
    // konstruktornya melempar bila dipaksa — biarkan browser memilih default
    // (audio/mp4) bila keduanya tidak tersedia.
    let mimeType: string | undefined;
    if (MediaRecorder.isTypeSupported(PREFERRED_MIME_TYPE)) {
      mimeType = PREFERRED_MIME_TYPE;
    } else if (MediaRecorder.isTypeSupported(FALLBACK_MIME_TYPE)) {
      mimeType = FALLBACK_MIME_TYPE;
    }

    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(mediaStream, { mimeType })
        : new MediaRecorder(mediaStream);
    } catch {
      mediaStream.getTracks().forEach((track) => track.stop());
      toast.error("Browser ini tidak mendukung perekaman audio.");
      return;
    }
    mimeTypeRef.current = recorder.mimeType || mimeType || FALLBACK_MIME_TYPE;
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };

    recorderRef.current = recorder;
    streamRef.current = mediaStream;
    setStream(mediaStream);

    accumulatedMsRef.current = 0;
    setElapsedSeconds(0);

    recorder.start(1000); // timeslice 1 detik (docs/05 bagian 2)
    startTicker();
    setPhase("recording");
  }

  function pauseRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    recorder.pause();
    pauseTicker();
    setPhase("paused");
  }

  function resumeRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "paused") return;
    recorder.resume();
    startTicker();
    setPhase("recording");
  }

  async function finishRecording() {
    const recorder = recorderRef.current;
    if (!recorder) return;

    pauseTicker();
    await new Promise<void>((resolve) => {
      if (recorder.state === "inactive") {
        resolve();
        return;
      }
      recorder.onstop = () => resolve();
      recorder.stop();
    });
    recorderRef.current = null;
    releaseStream();

    const blob = new Blob(chunksRef.current, { type: mimeTypeRef.current });
    chunksRef.current = [];

    if (blob.size === 0) {
      toast.error("Rekaman kosong. Coba rekam lagi.");
      setPhase("idle");
      return;
    }

    pendingRef.current = {
      blob,
      durationSeconds: Math.round(accumulatedMsRef.current / 1000),
    };
    await saveRecording();
  }

  // Dipakai oleh alur normal (Selesai) dan tombol "Unggah Ulang".
  async function saveRecording() {
    const pending = pendingRef.current;
    if (!pending) return;

    setPhase("saving");
    setUploadProgress(0);

    // 1. Tentukan meeting tujuan: pilihan pengguna, atau meeting draft baru
    //    "Rekaman <tanggal>" yang dibuat sekali saat mulai menyimpan.
    let meetingId =
      targetValue !== NEW_MEETING_VALUE
        ? targetValue
        : createdMeetingIdRef.current;
    if (!meetingId) {
      setSaveStep("meeting");
      try {
        const result = await createMeeting({
          title: `Rekaman ${formatDate(new Date())}`,
          meetingDate: new Date().toISOString(),
        });
        if (!result.ok) throw new Error(result.error.message);
        meetingId = result.data.id;
        createdMeetingIdRef.current = meetingId;
      } catch (err) {
        console.error("[recorder] gagal membuat meeting draft:", err);
        setPhase("upload-error");
        toast.error("Terjadi kesalahan. Coba lagi.");
        return;
      }
    }
    setSavedMeetingId(meetingId);

    const durationSeconds =
      pending.durationSeconds >= 1 ? pending.durationSeconds : undefined;

    try {
      // 2. Unggah audio (docs/05 bagian 3). Pathname baru (timestamp) di tiap
      //    percobaan, aman untuk unggah ulang.
      //    - local: dikirim ke server, servernya yang menulis ke disk.
      //    - vercel-blob: client upload langsung ke Blob store.
      setSaveStep("upload");
      const blobResult: UploadOutcome =
        storageDriver === "local"
          ? await uploadToServer(
              meetingId,
              pending.blob,
              mimeTypeRef.current,
              setUploadProgress,
            )
          : await upload(
              recordingPathname(
                meetingId,
                recordingExtensionForMime(mimeTypeRef.current),
              ),
              pending.blob,
              {
                access: "private",
                handleUploadUrl: "/api/recordings/upload",
                contentType: mimeTypeRef.current,
                clientPayload: JSON.stringify({ meetingId, durationSeconds }),
                onUploadProgress: ({ percentage }) =>
                  setUploadProgress(Math.round(percentage)),
              },
            );

      // 3. Konfirmasi eksplisit — idempoten terhadap blob_pathname
      //    (docs/04 bagian 3.1b).
      setSaveStep("confirm");
      const res = await fetch("/api/recordings/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingId,
          url: blobResult.url,
          pathname: blobResult.pathname,
          sizeBytes: pending.blob.size,
          durationSeconds,
          mimeType: mimeTypeRef.current,
        }),
      });
      if (!res.ok) throw new Error(`Konfirmasi gagal (HTTP ${res.status})`);
      const confirmed = (await res.json()) as { id: string };

      // 4. Picu transkripsi tanpa menunggu hasil (bisa sampai 5 menit);
      //    status dipantau lewat polling di RecordStatus.
      void fireTranscribe(confirmed.id);

      pendingRef.current = null;
      setRecordingId(confirmed.id);
      setPhase("done");
      toast.success("Rekaman terunggah. Transkripsi dimulai.");
    } catch (err) {
      console.error("[recorder] upload gagal:", err);
      setPhase("upload-error");
      const message = await describeUploadFailure(err, meetingId, storageDriver);
      setUploadError(message);
      toast.error(message);
    }
  }

  function resetRecorder() {
    pendingRef.current = null;
    createdMeetingIdRef.current = null;
    setRecordingId(null);
    setSavedMeetingId(null);
    setUploadProgress(0);
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    setPhase("idle");
  }

  const targetItems = [
    { value: NEW_MEETING_VALUE, label: "Buat meeting baru dari rekaman" },
    ...meetings.map((m) => ({
      value: m.id,
      label: `${m.title} — ${formatDate(m.meetingDate)}`,
    })),
  ];
  const selectedMeeting = meetings.find((m) => m.id === targetValue);
  const targetNote = selectedMeeting
    ? `Rekaman dilampirkan ke meeting: "${selectedMeeting.title}".`
    : "Rekaman akan dilampirkan ke meeting draft baru.";

  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle>Rekam Meeting</CardTitle>
        <CardDescription>
          Audio direkam di browser, lalu diunggah dan ditranskripsi otomatis.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {phase === "idle" && (
          <>
            {micDenied && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
              >
                <TriangleAlert
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <p>
                  Mitu butuh akses mikrofon untuk merekam. Izinkan akses mic di
                  pengaturan browser, lalu coba lagi.
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Label htmlFor="record-target">Simpan ke</Label>
              <Select
                items={targetItems}
                value={targetValue}
                onValueChange={(value) => {
                  if (typeof value === "string") setTargetValue(value);
                }}
              >
                <SelectTrigger id="record-target" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targetItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              variant="destructive"
              className="h-16 w-full text-base"
              onClick={() => void startRecording()}
            >
              <Mic className="size-5" aria-hidden="true" />
              {micDenied ? "Coba Lagi" : "Mulai Rekam"}
            </Button>

            <p className="text-center text-sm text-muted-foreground">
              {targetNote}
            </p>
          </>
        )}

        {isRecordingActive && (
          <div className="flex flex-col items-center gap-6">
            {phase === "recording" ? (
              <Badge variant="destructive">
                <span
                  className="size-2 animate-pulse rounded-full bg-destructive"
                  aria-hidden="true"
                />
                Merekam
              </Badge>
            ) : (
              <Badge variant="secondary">Dijeda</Badge>
            )}

            <p
              role="timer"
              aria-label={`Durasi rekaman ${formatDuration(elapsedSeconds)}`}
              className="font-mono text-5xl font-semibold tabular-nums"
            >
              {formatDuration(elapsedSeconds)}
            </p>

            <RecordLevelMeter stream={stream} paused={phase === "paused"} />

            <div className="flex w-full gap-3">
              {phase === "recording" ? (
                <Button
                  variant="outline"
                  className="h-16 flex-1 text-base"
                  onClick={pauseRecording}
                >
                  <Pause className="size-5" aria-hidden="true" />
                  Jeda
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="h-16 flex-1 text-base"
                  onClick={resumeRecording}
                >
                  <Play className="size-5" aria-hidden="true" />
                  Lanjut
                </Button>
              )}
              <Button
                className="h-16 flex-1 text-base"
                onClick={() => void finishRecording()}
              >
                <Square className="size-5" aria-hidden="true" />
                Selesai
              </Button>
            </div>

            <p className="text-center text-sm text-muted-foreground">
              {targetNote}
            </p>
          </div>
        )}

        {phase === "saving" && (
          <div className="flex flex-col gap-4" aria-live="polite">
            {saveStep === "meeting" && (
              <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle
                  className="size-4 animate-spin"
                  aria-hidden="true"
                />
                Menyiapkan meeting draft…
              </p>
            )}
            {saveStep === "upload" && (
              <>
                <p className="text-center text-sm text-muted-foreground">
                  Mengunggah rekaman… {uploadProgress}%
                </p>
                <div
                  role="progressbar"
                  aria-valuenow={uploadProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-secondary"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </>
            )}
            {saveStep === "confirm" && (
              <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle
                  className="size-4 animate-spin"
                  aria-hidden="true"
                />
                Menyimpan rekaman…
              </p>
            )}
          </div>
        )}

        {phase === "upload-error" && pendingRef.current && (
          <div className="flex flex-col gap-4">
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
            >
              <TriangleAlert
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <p>{uploadError}</p>
            </div>
            <p className="text-center text-sm text-muted-foreground">
              Rekaman {formatDuration(pendingRef.current.durationSeconds)} (
              {formatBytes(pendingRef.current.blob.size)}) masih tersimpan di
              browser. Jangan tutup tab ini sebelum unggahan berhasil.
            </p>
            <Button
              className="h-12 w-full"
              onClick={() => void saveRecording()}
            >
              <Upload aria-hidden="true" />
              Unggah Ulang
            </Button>
          </div>
        )}

        {phase === "done" && recordingId && savedMeetingId && (
          <div className="flex flex-col gap-6">
            <RecordStatus
              recordingId={recordingId}
              meetingId={savedMeetingId}
            />
            <Button
              variant="outline"
              className="h-12 w-full"
              onClick={resetRecorder}
            >
              <Mic aria-hidden="true" />
              Rekam Lagi
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
