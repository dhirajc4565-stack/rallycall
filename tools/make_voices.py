"""
Generate offline neural voice packs for RallyCall using Kokoro-82M + ffmpeg.

Usage (inside Python 3.10-3.12 venv):
  pip install kokoro soundfile
  python tools/make_voices.py
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import tempfile
from datetime import date
from pathlib import Path

import numpy as np
import soundfile as sf

try:
    import espeakng_loader
    from phonemizer.backend.espeak.wrapper import EspeakWrapper

    espeakng_loader.make_library_available()
    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
except Exception:
    pass

try:
    import imageio_ffmpeg
except ImportError:
    imageio_ffmpeg = None

try:
    from kokoro import KPipeline
except ImportError as exc:
    raise SystemExit(
        "Missing kokoro package. Activate your Python 3.10-3.12 venv and run:\n"
        "  pip install kokoro soundfile espeakng-loader imageio-ffmpeg"
    ) from exc

ROOT = Path(__file__).resolve().parent.parent
VOICES_DIR = ROOT / "voices"

VOICES = [
    {"id": "bf_emma", "label": "Emma (UK female)", "accent": "UK", "gender": "female", "lang_code": "b"},
    {"id": "bm_george", "label": "George (UK male)", "accent": "UK", "gender": "male", "lang_code": "b"},
    {"id": "am_adam", "label": "Adam (US male)", "accent": "US", "gender": "male", "lang_code": "a"},
    {"id": "af_heart", "label": "Heart (US female)", "accent": "US", "gender": "female", "lang_code": "a"},
]

VOCABULARY = [
    "left", "right", "one", "two", "three", "four", "five", "six",
    "hairpin", "square", "tightens", "opens", "long", "into", "and", "to",
    "caution", "flat", "junction", "start", "finish", "go", "rerouting",
    "stage complete", "gps lost", "destination set",
    "ten", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
    "hundred", "thousand", "kilometre",
]

SAMPLE_RATE = 24000
SPEED = 1.08
PHRASE_SPEED = 1.0
WORD_BITRATE = "64k"
PHRASE_BITRATE = "80k"
SILENCE_DB = -45.0
KEEP_PAD_MS = 20

NUM_WORDS = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six"}
DIGIT_WORDS = {**NUM_WORDS, 7: "seven", 8: "eight", 9: "nine"}
TENS_WORDS = {
    10: "ten", 20: "twenty", 30: "thirty", 40: "forty", 50: "fifty",
    60: "sixty", 70: "seventy", 80: "eighty", 90: "ninety",
}


def number_to_words(n: int) -> str:
    if n == 1000:
        return "one thousand"
    if n < 100:
        return TENS_WORDS[n]
    hundreds = DIGIT_WORDS[n // 100]
    rem = n % 100
    return f"{hundreds} hundred {TENS_WORDS[rem]}" if rem else f"{hundreds} hundred"


def build_phrase_catalog() -> list[tuple[str, str]]:
    phrases: list[tuple[str, str]] = []
    for d in ("left", "right"):
        for sev in range(1, 7):
            sw = NUM_WORDS[sev]
            phrases.append((f"{d}_{sev}", f"{d} {sw}"))
            phrases.append((f"{d}_{sev}_tightens", f"{d} {sw} tightens"))
            phrases.append((f"{d}_{sev}_opens", f"{d} {sw} opens"))
            phrases.append((f"{d}_{sev}_long", f"{d} {sw} long"))
            for n in range(1, sev):
                phrases.append((f"{d}_{sev}_tightens_to_{n}", f"{d} {sw} tightens to {NUM_WORDS[n]}"))
            for n in range(sev + 1, 7):
                phrases.append((f"{d}_{sev}_opens_to_{n}", f"{d} {sw} opens to {NUM_WORDS[n]}"))
        for kind in ("hairpin", "square"):
            phrases.append((f"{kind}_{d}", f"{kind} {d}"))
            phrases.append((f"{kind}_{d}_long", f"{kind} {d} long"))
        phrases.append((f"junction_{d}", f"junction {d}"))

    for dist in list(range(10, 210, 10)) + list(range(250, 1050, 50)):
        phrases.append((str(dist), number_to_words(dist)))

    for single in ("caution", "flat", "into", "and", "start", "finish", "go"):
        phrases.append((single, single))
    phrases.extend([
        ("three_two_one_go", "three, two, one, go"),
        ("rerouting", "rerouting"),
        ("stage_complete", "stage complete"),
        ("gps_lost", "gps lost"),
        ("destination_set", "destination set"),
    ])
    return phrases


def get_ffmpeg_exe() -> str:
    found = shutil.which("ffmpeg")
    if found:
        return found
    if imageio_ffmpeg is not None:
        return imageio_ffmpeg.get_ffmpeg_exe()
    raise SystemExit("Missing ffmpeg: install imageio-ffmpeg or add ffmpeg to PATH.")


def check_external_tools() -> str:
    return get_ffmpeg_exe()


def trim_silence(audio: np.ndarray, sr: int = SAMPLE_RATE) -> np.ndarray:
    if audio.size == 0:
        return audio
    threshold = 10.0 ** (SILENCE_DB / 20.0)
    idx = np.where(np.abs(audio) >= threshold)[0]
    if idx.size == 0:
        return audio
    pad = int(sr * (KEEP_PAD_MS / 1000.0))
    start = max(0, int(idx[0]) - pad)
    end = min(audio.shape[0], int(idx[-1]) + 1 + pad)
    return audio[start:end]


def list_kokoro_voices() -> list[str]:
    try:
        from huggingface_hub import list_repo_files
        files = list_repo_files("hexgrad/Kokoro-82M")
        return sorted(
            Path(f).stem for f in files if f.startswith("voices/") and f.endswith(".pt")
        )
    except Exception:
        return []


def resolve_voice_id(requested: str, available: list[str], lang_code: str) -> str:
    if not available or requested in available:
        return requested
    prefix = f"{lang_code}f_" if requested[1] == "f" else f"{lang_code}m_"
    candidates = [v for v in available if v.startswith(prefix)]
    if candidates:
        print(f"Note: '{requested}' not found; using closest '{candidates[0]}'")
        return candidates[0]
    lang_candidates = [v for v in available if v.startswith(lang_code)]
    if lang_candidates:
        print(f"Note: '{requested}' not found; using '{lang_candidates[0]}'")
        return lang_candidates[0]
    return requested


def encode_normalized_mp3(
    wav_path: Path, mp3_path: Path, ffmpeg_exe: str, bitrate: str = WORD_BITRATE
) -> None:
    cmd = [
        ffmpeg_exe, "-y", "-loglevel", "error",
        "-i", str(wav_path),
        "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
        "-ac", "1", "-ar", str(SAMPLE_RATE),
        "-codec:a", "libmp3lame", "-b:a", bitrate,
        str(mp3_path),
    ]
    subprocess.run(cmd, check=True)


def synthesize_clip(
    pipe: KPipeline,
    voice_id: str,
    prompt: str,
    speed: float,
    wav_path: Path,
    mp3_path: Path,
    ffmpeg_exe: str,
    bitrate: str,
) -> None:
    chunks = [audio for _, _, audio in pipe(prompt, voice=voice_id, speed=speed)]
    if not chunks:
        raise RuntimeError(f"No audio generated for {voice_id}: {prompt!r}")
    mono = np.concatenate([np.asarray(c, dtype=np.float32).reshape(-1) for c in chunks])
    trimmed = trim_silence(mono, SAMPLE_RATE)
    sf.write(wav_path, trimmed, SAMPLE_RATE)
    encode_normalized_mp3(wav_path, mp3_path, ffmpeg_exe, bitrate=bitrate)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate RallyCall Kokoro voice packs.")
    parser.add_argument("--mode", choices=("words", "phrases"), default="words")
    parser.add_argument("--voices", nargs="*", help="Subset of voice IDs to generate.")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    ffmpeg_exe = check_external_tools()
    VOICES_DIR.mkdir(parents=True, exist_ok=True)

    selected_voices = (
        [v for v in VOICES if v["id"] in args.voices] if args.voices else list(VOICES)
    )
    if not selected_voices:
        raise SystemExit("No matching voice IDs selected.")

    available = list_kokoro_voices()
    if available:
        print("Available Kokoro voices:", ", ".join(available))

    manifest_path = VOICES_DIR / "manifest.json"
    existing_by_id: dict[str, dict] = {}
    if manifest_path.exists():
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        for entry in data.get("voices", []):
            existing_by_id[entry["id"]] = entry

    pipelines: dict[str, KPipeline] = {}
    phrase_catalog = build_phrase_catalog() if args.mode == "phrases" else []

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for v in selected_voices:
            vid = v["id"]
            lang = v["lang_code"]
            if lang not in pipelines:
                pipelines[lang] = KPipeline(lang_code=lang)
            pipe = pipelines[lang]

            actual_vid = resolve_voice_id(vid, available, lang)
            out_dir = VOICES_DIR / vid
            out_dir.mkdir(parents=True, exist_ok=True)

            entry = {
                **existing_by_id.get(vid, {}),
                "id": vid,
                "label": v["label"],
                "accent": v["accent"],
                "gender": v["gender"],
            }

            if args.mode == "words":
                words_saved = []
                for phrase in VOCABULARY:
                    slug = phrase.replace(" ", "_")
                    wav_path = tmp_dir / f"{vid}_{slug}.wav"
                    mp3_path = out_dir / f"{slug}.mp3"
                    synthesize_clip(
                        pipe, actual_vid, f"{phrase}.", SPEED, wav_path, mp3_path, ffmpeg_exe, WORD_BITRATE
                    )
                    words_saved.append(slug)
                entry["words"] = words_saved
                clip_count = len(words_saved)
            else:
                phrases_saved = []
                for key, spoken in phrase_catalog:
                    for suffix, punct in (("c", ","), ("f", ".")):
                        wav_path = tmp_dir / f"{vid}_{key}_{suffix}.wav"
                        mp3_path = out_dir / f"{key}.{suffix}.mp3"
                        synthesize_clip(
                            pipe, actual_vid, f"{spoken}{punct}", PHRASE_SPEED,
                            wav_path, mp3_path, ffmpeg_exe, PHRASE_BITRATE,
                        )
                    phrases_saved.append(key)
                entry["phrases"] = phrases_saved
                clip_count = len(phrases_saved) * 2

            existing_by_id[vid] = entry
            total_bytes = sum(p.stat().st_size for p in out_dir.glob("*.mp3"))
            print(f"{vid}: {clip_count} {args.mode} clips, total dir {total_bytes / (1024 * 1024):.2f} MB")

    manifest_voices = []
    for v in VOICES:
        if v["id"] in existing_by_id:
            manifest_voices.append({
                **existing_by_id[v["id"]],
                "id": v["id"],
                "label": v["label"],
                "accent": v["accent"],
                "gender": v["gender"],
            })
    manifest_path.write_text(
        json.dumps({"voices": manifest_voices}, indent=2) + "\n",
        encoding="utf-8",
    )
    (VOICES_DIR / "LICENSE-NOTES.md").write_text(
        "# RallyCall Voice Packs\n\n"
        "- Model: Kokoro-82M (`hexgrad/Kokoro-82M`)\n"
        "- License: Apache-2.0\n"
        f"- Generated: {date.today().isoformat()}\n",
        encoding="utf-8",
    )
    print(f"Wrote {manifest_path} and {VOICES_DIR / 'LICENSE-NOTES.md'}")


if __name__ == "__main__":
    main()
