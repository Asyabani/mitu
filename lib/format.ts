// Zona waktu aplikasi: render server (UTC di Vercel) harus menampilkan
// tanggal/jam WIB, bukan tanggal server yang bisa mundur satu hari.
export const APP_TIMEZONE = "Asia/Jakarta";
export const APP_UTC_OFFSET = "+07:00";

const DATE_FMT = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeZone: APP_TIMEZONE,
});

const DATETIME_FMT = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: APP_TIMEZONE,
});

// "YYYY-MM-DD" hari ini menurut zona waktu aplikasi.
export function todayIsoDateApp(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE }).format(
    new Date(),
  );
}

// Batas awal/akhir satu tanggal (YYYY-MM-DD) pada zona waktu aplikasi.
export function appDayStart(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00${APP_UTC_OFFSET}`);
}

export function appDayEnd(isoDate: string): Date {
  return new Date(`${isoDate}T23:59:59.999${APP_UTC_OFFSET}`);
}

export function formatDate(value: Date | string): string {
  return DATE_FMT.format(typeof value === "string" ? new Date(value) : value);
}

export function formatDateTime(value: Date | string): string {
  return DATETIME_FMT.format(
    typeof value === "string" ? new Date(value) : value,
  );
}

// 75 → "1:15", 3675 → "1:01:15"
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}
