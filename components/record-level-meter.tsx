"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

type RecordLevelMeterProps = {
  stream: MediaStream | null;
  paused: boolean;
};

const BAR_COUNT = 32;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(callback: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getReducedMotionSnapshot() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

// Visualisasi level mic dari AnalyserNode (docs/05 bagian 2, docs/06 bagian 5a).
// Menghormati prefers-reduced-motion: diganti indikator statis (docs/06 bagian 6).
export function RecordLevelMeter({ stream, paused }: RecordLevelMeterProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (!stream || reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));

    const audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const samples = new Uint8Array(analyser.fftSize);
    const history: number[] = new Array<number>(BAR_COUNT).fill(0);
    let rafId = 0;
    let lastPushAt = 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      analyser.getByteTimeDomainData(samples);

      let sumSquares = 0;
      for (let i = 0; i < samples.length; i++) {
        const v = (samples[i] - 128) / 128;
        sumSquares += v * v;
      }
      const rms = Math.sqrt(sumSquares / samples.length);

      if (!pausedRef.current && now - lastPushAt > 80) {
        history.push(Math.min(1, rms * 4));
        history.shift();
        lastPushAt = now;
      }

      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = getComputedStyle(canvas).color;

      const slot = width / BAR_COUNT;
      const barWidth = Math.max(2, slot * 0.55);
      for (let i = 0; i < BAR_COUNT; i++) {
        const barHeight = Math.max(3 * dpr, history[i] * height);
        const x = i * slot + (slot - barWidth) / 2;
        const y = (height - barHeight) / 2;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      source.disconnect();
      void audioContext.close();
    };
  }, [stream, reducedMotion]);

  if (reducedMotion || !stream) {
    return (
      <div className="flex h-16 w-full items-center justify-center rounded-lg bg-muted text-sm text-muted-foreground">
        {paused ? "Dijeda" : "Merekam…"}
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-16 w-full text-primary"
    />
  );
}
