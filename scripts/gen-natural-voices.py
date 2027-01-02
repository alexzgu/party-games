#!/usr/bin/env python3
"""Generate natural neural TTS audio clips for Hong Kong Mahjong callouts and tiles.

Creates 42 MP3 clips per language (8 action callouts + 34 tile names matching
`src/games/mahjong/voice.ts` and `src/games/mahjong/tileVoice.ts`) under
`<out-dir>/{en,yue}/<key>.mp3` and writes `<out-dir>/manifest.json` in the exact
format consumed by the Mahjong Studio voice pack loader.

Examples
--------
1) Free Microsoft Edge Neural voices (requires `pip install edge-tts`):
   python3 scripts/gen-natural-voices.py --engine edge
   python3 scripts/gen-natural-voices.py --engine edge --yue-voice zh-HK-WanLungNeural --en-voice en-US-AndrewNeural

2) OpenAI Audio Speech API (uses stdlib urllib; requires `OPENAI_API_KEY`):
   OPENAI_API_KEY=sk-... python3 scripts/gen-natural-voices.py --engine openai
   OPENAI_API_KEY=sk-... python3 scripts/gen-natural-voices.py --engine openai --en-voice coral --yue-voice nova

3) Preview without writing any files or calling any network API:
   python3 scripts/gen-natural-voices.py --dry-run

Suggested Edge Neural voices:
  - Cantonese (HK): zh-HK-HiuGaaiNeural (default, warm female), zh-HK-WanLungNeural (male)
  - English (US):   en-US-AvaNeural (default, natural female), en-US-AndrewNeural (male)

Suggested OpenAI `gpt-4o-mini-tts` voices:
  - coral, nova, onyx, alloy, sage, shimmer
"""

from __future__ import annotations

import argparse
import asyncio
import importlib.util
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

DEFAULT_OUT_DIR = Path("public/audio/mahjong")

DEFAULT_EDGE_YUE_VOICE = "zh-HK-HiuGaaiNeural"
DEFAULT_EDGE_EN_VOICE = "en-US-AvaNeural"

DEFAULT_OPENAI_MODEL = "gpt-4o-mini-tts"
DEFAULT_OPENAI_YUE_VOICE = "coral"
DEFAULT_OPENAI_EN_VOICE = "coral"

OPENAI_SPEECH_URL = "https://api.openai.com/v1/audio/speech"

OPENAI_INSTRUCTIONS = {
    "yue": (
        "Speak in natural Hong Kong Cantonese like a friendly, composed Hong Kong mahjong parlour host. "
        "Keep the callout crisp, clear, and lively without shouting or adding extra words."
    ),
    "en": (
        "Speak in natural, crisp American English like a friendly Hong Kong mahjong table host. "
        "Keep the callout short, clear, and upbeat without shouting or adding extra words."
    ),
}

# Exact action callout cues matching `CALLOUTS` in `src/games/mahjong/voice.ts`.
CALLOUT_CUES: Sequence[Tuple[str, str, str]] = (
    ("chow", "Chow", "上"),
    ("pong", "Pong", "碰"),
    ("kong", "Kong", "槓"),
    ("tenpai", "Ready", "叫糊"),
    ("win", "Mahjong", "食糊"),
    ("tsumo", "Self-draw", "自摸"),
    ("robKong", "Rob the Kong", "搶槓"),
    ("draw", "Draw", "流局"),
)

_RANK_HANZI = ("一", "二", "三", "四", "五", "六", "七", "八", "九")
_RANK_EN = ("One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine")


def build_cues() -> List[Tuple[str, str, str]]:
    """Return all 42 `(key, en_text, yue_text)` cues in canonical order."""
    cues: List[Tuple[str, str, str]] = list(CALLOUT_CUES)

    for i in range(9):
        cues.append((f"t{i}", f"{_RANK_EN[i]} Wan", f"{_RANK_HANZI[i]}萬"))
    for i in range(9):
        cues.append((f"t{9 + i}", f"{_RANK_EN[i]} Dot", f"{_RANK_HANZI[i]}筒"))
    for i in range(9):
        cues.append((f"t{18 + i}", f"{_RANK_EN[i]} Bamboo", f"{_RANK_HANZI[i]}索"))

    cues.extend(
        [
            ("t27", "East Wind", "東風"),
            ("t28", "South Wind", "南風"),
            ("t29", "West Wind", "西風"),
            ("t30", "North Wind", "北風"),
            ("t31", "Red Dragon", "紅中"),
            ("t32", "Green Dragon", "發財"),
            ("t33", "White Dragon", "白板"),
        ]
    )
    return cues


def normalize_edge_rate(raw: str) -> str:
    """Validate and normalize an `edge-tts` rate string such as '+0%', '+8%', or '-5%'."""
    r = raw.strip()
    if not r:
        return "+0%"
    if r.endswith("%") and (r[0] in "+-" or r[:-1].isdigit()):
        return r if r[0] in "+-" else f"+{r}"
    raise ValueError(f"Invalid --rate value {raw!r}; expected percentage like '+0%', '+8%', or '-5%'.")


def resolve_voices(args: argparse.Namespace) -> Dict[str, str]:
    if args.engine == "edge":
        return {
            "en": args.en_voice or DEFAULT_EDGE_EN_VOICE,
            "yue": args.yue_voice or DEFAULT_EDGE_YUE_VOICE,
        }
    return {
        "en": args.en_voice or DEFAULT_OPENAI_EN_VOICE,
        "yue": args.yue_voice or DEFAULT_OPENAI_YUE_VOICE,
    }


def synthesize_edge_all(
    jobs: Sequence[Tuple[str, str, str, str, Path]],
    rate: str,
) -> None:
    """Generate MP3 clips using `edge-tts`."""
    try:
        import edge_tts  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "The 'edge-tts' package is not installed. Install it with:\n"
            "  pip install edge-tts\n"
            "or run with --engine openai (requires OPENAI_API_KEY)."
        ) from exc

    async def _run() -> None:
        for lang, key, text, voice, out_path in jobs:
            out_path.parent.mkdir(parents=True, exist_ok=True)
            communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
            await communicate.save(str(out_path))
            print(f"  [edge] {lang}/{key}.mp3  <-  {text!r} ({voice})")

    asyncio.run(_run())


def synthesize_openai_clip(
    *,
    api_key: str,
    model: str,
    voice: str,
    text: str,
    instructions: str,
    out_path: Path,
) -> None:
    """Generate a single MP3 clip via the OpenAI Audio Speech API using stdlib urllib."""
    payload = json.dumps(
        {
            "model": model,
            "voice": voice,
            "input": text,
            "instructions": instructions,
            "response_format": "mp3",
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        OPENAI_SPEECH_URL,
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            audio_bytes = resp.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace").strip()
        raise RuntimeError(
            f"OpenAI Speech API returned HTTP {exc.code} for {text!r}: {detail}"
        ) from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Network error calling OpenAI Speech API: {exc.reason}") from exc

    if not audio_bytes:
        raise RuntimeError(f"OpenAI Speech API returned empty audio for {text!r}.")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(audio_bytes)


def build_manifest(out_dir: Path, cues: Sequence[Tuple[str, str, str]]) -> Dict[str, object]:
    """Scan `<out-dir>` for existing cue MP3s and build `manifest.json`."""
    manifest_en: Dict[str, str] = {}
    manifest_yue: Dict[str, str] = {}
    files: List[str] = []

    for key, _en_text, _yue_text in cues:
        rel_en = f"en/{key}.mp3"
        if (out_dir / rel_en).is_file():
            manifest_en[key] = rel_en
            files.append(rel_en)

    for key, _en_text, _yue_text in cues:
        rel_yue = f"yue/{key}.mp3"
        if (out_dir / rel_yue).is_file():
            manifest_yue[key] = rel_yue
            files.append(rel_yue)

    return {
        "en": manifest_en,
        "yue": manifest_yue,
        "files": files,
    }


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate natural neural TTS clips and manifest.json for Hong Kong Mahjong.",
    )
    parser.add_argument(
        "--engine",
        choices=("edge", "openai"),
        default="edge",
        help="TTS engine to use: 'edge' (default, free edge-tts) or 'openai' (gpt-4o-mini-tts).",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=DEFAULT_OUT_DIR,
        help=f"Output directory for clips and manifest.json (default: {DEFAULT_OUT_DIR}).",
    )
    parser.add_argument(
        "--langs",
        nargs="+",
        choices=("en", "yue"),
        default=["en", "yue"],
        help="Languages to generate (default: en yue).",
    )
    parser.add_argument(
        "--en-voice",
        default="",
        help=(
            f"English voice name (edge default: {DEFAULT_EDGE_EN_VOICE}, e.g. en-US-AndrewNeural; "
            f"openai default: {DEFAULT_OPENAI_EN_VOICE}, e.g. nova, onyx)."
        ),
    )
    parser.add_argument(
        "--yue-voice",
        default="",
        help=(
            f"Cantonese voice name (edge default: {DEFAULT_EDGE_YUE_VOICE}, e.g. zh-HK-WanLungNeural; "
            f"openai default: {DEFAULT_OPENAI_YUE_VOICE}, e.g. nova, onyx)."
        ),
    )
    parser.add_argument(
        "--rate",
        default="+0%",
        help="Speech rate adjustment for edge engine, e.g. '+0%%', '+5%%', '-5%%' (default: '+0%%').",
    )
    parser.add_argument(
        "--model",
        default=DEFAULT_OPENAI_MODEL,
        help=f"OpenAI TTS model name when --engine openai (default: {DEFAULT_OPENAI_MODEL}).",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Regenerate clips even if their MP3 file already exists.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the generation plan and manifest summary without creating directories or writing files.",
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)

    # Deduplicate languages while preserving order.
    langs: List[str] = list(dict.fromkeys(args.langs))
    cues = build_cues()
    voices = resolve_voices(args)

    try:
        edge_rate = normalize_edge_rate(args.rate)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    out_dir: Path = args.out_dir
    jobs: List[Tuple[str, str, str, str, Path]] = []
    skipped = 0

    for lang in langs:
        voice = voices[lang]
        for key, en_text, yue_text in cues:
            text = en_text if lang == "en" else yue_text
            target = out_dir / lang / f"{key}.mp3"
            if target.exists() and not args.overwrite:
                skipped += 1
                continue
            jobs.append((lang, key, text, voice, target))

    if args.dry_run:
        print(
            f"[dry-run] Engine={args.engine}  Out={out_dir}  Langs={','.join(langs)}  "
            f"Voices={{en: {voices['en']}, yue: {voices['yue']}}}"
        )
        if args.engine == "edge":
            has_edge = importlib.util.find_spec("edge_tts") is not None
            print(f"[dry-run] Rate={edge_rate}  edge-tts installed={has_edge}")
        else:
            has_key = bool(os.environ.get("OPENAI_API_KEY", "").strip())
            print(f"[dry-run] Model={args.model}  OPENAI_API_KEY set={has_key}")
        print(f"[dry-run] Total cues per lang={len(cues)}  Planned={len(jobs)}  Skipped={skipped}")
        for lang, key, text, voice, target in jobs:
            print(f"  {target}  <-  {text!r} ({voice})")
        print(f"[dry-run] Would write manifest: {out_dir / 'manifest.json'}")
        return 0

    if args.engine == "edge":
        if jobs:
            try:
                synthesize_edge_all(jobs, edge_rate)
            except RuntimeError as exc:
                print(f"Error: {exc}", file=sys.stderr)
                return 1
    else:
        api_key = os.environ.get("OPENAI_API_KEY", "").strip()
        if jobs and not api_key:
            print(
                "Error: OPENAI_API_KEY is not set in the environment.\n"
                "Export it first, e.g.:\n"
                "  OPENAI_API_KEY=sk-... python3 scripts/gen-natural-voices.py --engine openai\n"
                "or use --engine edge (free edge-tts).",
                file=sys.stderr,
            )
            return 1
        try:
            for lang, key, text, voice, target in jobs:
                synthesize_openai_clip(
                    api_key=api_key,
                    model=args.model,
                    voice=voice,
                    text=text,
                    instructions=OPENAI_INSTRUCTIONS[lang],
                    out_path=target,
                )
                print(f"  [openai] {lang}/{key}.mp3  <-  {text!r} ({voice})")
        except RuntimeError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1

    manifest = build_manifest(out_dir, cues)
    manifest_path = out_dir / "manifest.json"
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total_files = len(manifest["files"])  # type: ignore[arg-type]
    print(f"Done. Generated={len(jobs)}, skipped={skipped}, manifest entries={total_files} -> {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
