"""Transkripsi lokal dengan faster-whisper (docs/05 bagian 4).

Dipanggil oleh lib/transcribe-local.ts lewat `uv run`, bukan langsung oleh
pengguna. Menulis satu objek JSON ke stdout; semua pesan lain ke stderr supaya
stdout tetap bisa di-parse.

Argumen: <path audio> [kode bahasa, default 'id']
Env    : WHISPER_MODEL (default 'small'), WHISPER_COMPUTE_TYPE (default 'int8')
"""

import json
import os
import sys


def main() -> int:
    if len(sys.argv) < 2:
        print("Argumen path audio wajib diisi", file=sys.stderr)
        return 2

    audio_path = sys.argv[1]
    language = sys.argv[2] if len(sys.argv) > 2 else "id"
    model_name = os.environ.get("WHISPER_MODEL", "small")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")

    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device="cpu", compute_type=compute_type)
    segments, info = model.transcribe(
        audio_path,
        language=language,
        vad_filter=True,  # buang keheningan panjang; mempercepat & mengurangi halusinasi
    )

    collected = []
    parts = []
    for segment in segments:
        text = segment.text.strip()
        if not text:
            continue
        collected.append(
            {"start": segment.start, "end": segment.end, "text": text}
        )
        parts.append(text)

    json.dump(
        {
            "text": " ".join(parts).strip(),
            "language": info.language or language,
            "duration": info.duration,
            "model": f"faster-whisper/{model_name}",
            "segments": collected,
        },
        sys.stdout,
        ensure_ascii=False,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
