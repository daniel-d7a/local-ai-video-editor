"""Local speech analyzer using FFmpeg, Silero VAD, and faster-whisper."""

from __future__ import annotations

import argparse
import ctypes
import gc
import os
import shutil
import site
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from typing import Literal


def _preload_nvidia_libs() -> None:
    """Preload pip-installed NVIDIA shared libs so ctranslate2 finds CUDA 12/cuDNN."""
    candidates = [
        "nvidia/cublas/lib/libcublasLt.so.12",
        "nvidia/cublas/lib/libcublas.so.12",
        "nvidia/cudnn/lib/libcudnn.so.9",
    ]
    for sp in site.getsitepackages():
        base = Path(sp)
        for rel in candidates:
            lib_path = base / rel
            if lib_path.exists():
                try:
                    ctypes.CDLL(str(lib_path), mode=ctypes.RTLD_GLOBAL)
                except OSError:
                    pass


_preload_nvidia_libs()

import ctranslate2
import imageio_ffmpeg
import numpy as np
import torch
from faster_whisper import WhisperModel
from pydantic import BaseModel, Field
from silero_vad import get_speech_timestamps, load_silero_vad


class TimeInterval(BaseModel):
    startSec: float = Field(..., ge=0.0)
    endSec: float = Field(..., ge=0.0)


class WordItem(BaseModel):
    id: str
    rawText: str
    startSec: float = Field(..., ge=0.0)
    endSec: float = Field(..., ge=0.0)
    probability: float = Field(..., ge=0.0, le=1.0)


class AnalysisResult(BaseModel):
    version: str = "1.0"
    model: str
    computeType: str
    durationSec: float = Field(..., ge=0.0)
    speechIntervals: list[TimeInterval]
    silenceIntervals: list[TimeInterval]
    words: list[WordItem]


def log(message: str) -> None:
    print(f"[analyze] {message}", file=sys.stderr, flush=True)


def resolve_ffmpeg() -> str:
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def extract_wav(video_path: Path, wav_path: Path) -> float:
    ffmpeg_bin = resolve_ffmpeg()
    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        str(wav_path),
    ]
    log(f"Extracting 16kHz mono WAV via {Path(ffmpeg_bin).name}...")
    proc = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg failed (code {proc.returncode}): {proc.stderr.strip()}")

    with wave.open(str(wav_path), "rb") as wf:
        frames = wf.getnframes()
        rate = wf.getframerate()
        return round(frames / float(rate), 3) if rate > 0 else 0.0


def load_glossary_prompt(glossary_path: Path | None) -> str | None:
    if glossary_path is None:
        default_path = Path(__file__).resolve().parent.parent / "config" / "glossary.txt"
        if not default_path.exists():
            return None
        glossary_path = default_path
    elif not glossary_path.exists():
        raise FileNotFoundError(f"Glossary file not found: {glossary_path}")

    terms: list[str] = []
    for raw_line in glossary_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        terms.append(line)

    if not terms:
        return None
    return ", ".join(terms)


def read_pcm16_wav(wav_path: Path) -> torch.Tensor:
    with wave.open(str(wav_path), "rb") as wf:
        raw = wf.readframes(wf.getnframes())
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    return torch.from_numpy(samples)


def compute_vad_intervals(
    wav_path: Path, duration_sec: float
) -> tuple[list[TimeInterval], list[TimeInterval]]:
    log("Running Silero VAD...")
    vad_model = load_silero_vad(onnx=True)
    audio = read_pcm16_wav(wav_path)
    raw_timestamps = get_speech_timestamps(
        audio,
        vad_model,
        sampling_rate=16000,
        return_seconds=True,
    )

    speech_intervals: list[TimeInterval] = []
    for item in raw_timestamps:
        start = max(0.0, round(float(item["start"]), 3))
        end = min(duration_sec, round(float(item["end"]), 3))
        if end > start:
            speech_intervals.append(TimeInterval(startSec=start, endSec=end))

    silence_intervals: list[TimeInterval] = []
    cursor = 0.0
    for speech in speech_intervals:
        if speech.startSec > cursor:
            silence_intervals.append(
                TimeInterval(startSec=round(cursor, 3), endSec=speech.startSec)
            )
        cursor = max(cursor, speech.endSec)

    if duration_sec > cursor:
        silence_intervals.append(
            TimeInterval(startSec=round(cursor, 3), endSec=round(duration_sec, 3))
        )

    del vad_model
    del audio
    return speech_intervals, silence_intervals


def run_whisper(
    wav_path: Path,
    model_name: str,
    compute_type: str,
    language: Literal["ar", "auto"],
    initial_prompt: str | None,
) -> tuple[list[WordItem], str]:
    cuda_count = ctranslate2.get_cuda_device_count()
    if cuda_count > 0:
        device = "cuda"
        effective_compute = compute_type
    else:
        log("WARNING: No CUDA device detected by ctranslate2; falling back to CPU (int8).")
        device = "cpu"
        effective_compute = "int8"

    log(f"Loading faster-whisper '{model_name}' on {device} ({effective_compute})...")
    model = WhisperModel(model_name, device=device, compute_type=effective_compute)

    lang_arg = None if language == "auto" else language
    log(
        f"Transcribing with language={language}, "
        f"glossary={'yes' if initial_prompt else 'no'}..."
    )
    segments, _info = model.transcribe(
        str(wav_path),
        language=lang_arg,
        initial_prompt=initial_prompt,
        word_timestamps=True,
        vad_filter=False,
    )

    words: list[WordItem] = []
    idx = 0
    for segment in segments:
        if not segment.words:
            continue
        for w in segment.words:
            text = w.word.strip()
            if not text:
                continue
            idx += 1
            start = max(0.0, round(float(w.start), 3))
            end = max(start, round(float(w.end), 3))
            prob = min(1.0, max(0.0, round(float(w.probability), 4)))
            words.append(
                WordItem(
                    id=f"w_{idx:05d}",
                    rawText=text,
                    startSec=start,
                    endSec=end,
                    probability=prob,
                )
            )

    del model
    gc.collect()
    return words, effective_compute


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract speech/silence intervals and word-level timestamps from video."
    )
    parser.add_argument("video_path", type=Path, help="Path to input video or audio file.")
    parser.add_argument("--out", type=Path, required=True, help="Output JSON file path.")
    parser.add_argument(
        "--model",
        choices=["large-v3-turbo", "large-v3"],
        default="large-v3-turbo",
        help="Whisper model name (default: large-v3-turbo).",
    )
    parser.add_argument(
        "--compute-type",
        choices=["int8_float16", "int8"],
        default="int8_float16",
        help="CTranslate2 compute type (default: int8_float16).",
    )
    parser.add_argument(
        "--glossary",
        type=Path,
        default=None,
        help="Optional path to glossary file for Whisper initial_prompt.",
    )
    parser.add_argument(
        "--language",
        choices=["ar", "auto"],
        default="ar",
        help="Transcription language ('ar' or 'auto', default: ar).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    video_path: Path = args.video_path
    if not video_path.exists():
        log(f"Error: input file not found: {video_path}")
        return 1

    initial_prompt = load_glossary_prompt(args.glossary)

    tmp_fd, tmp_name = tempfile.mkstemp(suffix=".wav", prefix="analyze_")
    os.close(tmp_fd)
    wav_path = Path(tmp_name)

    try:
        duration_sec = extract_wav(video_path, wav_path)
        log(f"Audio duration: {duration_sec:.3f}s")

        speech_intervals, silence_intervals = compute_vad_intervals(wav_path, duration_sec)
        log(
            f"VAD complete: {len(speech_intervals)} speech intervals, "
            f"{len(silence_intervals)} silence intervals"
        )

        words, effective_compute = run_whisper(
            wav_path=wav_path,
            model_name=args.model,
            compute_type=args.compute_type,
            language=args.language,
            initial_prompt=initial_prompt,
        )
        log(f"Transcription complete: {len(words)} words")

        result = AnalysisResult(
            version="1.0",
            model=args.model,
            computeType=effective_compute,
            durationSec=duration_sec,
            speechIntervals=speech_intervals,
            silenceIntervals=silence_intervals,
            words=words,
        )

        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(result.model_dump_json(indent=2) + "\n", encoding="utf-8")
        log(f"Wrote validated analysis JSON to {args.out}")
        return 0
    finally:
        if wav_path.exists():
            wav_path.unlink()


if __name__ == "__main__":
    raise SystemExit(main())
