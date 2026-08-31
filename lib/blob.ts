// Konvensi & batasan upload rekaman (docs/04 bagian 3.1, docs/05 bagian 3).

export const RECORDING_ALLOWED_CONTENT_TYPES = [
  "audio/webm",
  "audio/webm;codecs=opus",
  // Safari merekam audio/mp4 (AAC); wildcard menutup varian codecs lain.
  "audio/*",
];

// Opus ±1 MB/menit; rekomendasi maksimum ±2 jam per rekaman → 500 MB sangat longgar.
export const RECORDING_MAX_SIZE_BYTES = 500 * 1024 * 1024;

// Batas keras API whisper-1: berkas di atas ini ditolak provider. Rekaman yang
// lebih besar tetap boleh disimpan dan diputar, hanya tidak bisa ditranskripsi —
// jadi batasnya dicek terpisah agar pesannya bisa menjelaskan hal itu.
export const RECORDING_TRANSCRIBE_MAX_BYTES = 25 * 1024 * 1024;

export function recordingExtensionForMime(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  return "webm";
}

export function recordingPathname(
  meetingId: string,
  extension = "webm",
): string {
  return `recordings/${meetingId}/${Date.now()}.${extension}`;
}

export function isRecordingPathnameForMeeting(
  pathname: string,
  meetingId: string,
): boolean {
  return pathname.startsWith(`recordings/${meetingId}/`);
}

// Bentuk pathname yang sah persis seperti yang dihasilkan recordingPathname().
// Dipakai driver penyimpanan lokal sebelum menyentuh filesystem, sehingga
// pathname dari client tidak bisa keluar dari direktori penyimpanan.
const RECORDING_PATHNAME_RE =
  /^recordings\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/\d{1,20}\.[a-z0-9]{1,8}$/i;

export function isRecordingPathname(pathname: string): boolean {
  return RECORDING_PATHNAME_RE.test(pathname);
}
