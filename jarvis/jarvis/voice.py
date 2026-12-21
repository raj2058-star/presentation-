"""Ears (speech-to-text with Whisper, runs on your PC for free) and mouth (text-to-speech)."""
import asyncio
import re
import threading

from . import config

_model = None
_lock = threading.Lock()


def _whisper():
    global _model
    with _lock:
        if _model is None:
            from faster_whisper import WhisperModel

            _model = WhisperModel(config.WHISPER_MODEL, device=config.WHISPER_DEVICE,
                                  compute_type=config.WHISPER_COMPUTE)
    return _model


def _transcribe(path: str) -> str:
    segments, _info = _whisper().transcribe(path, vad_filter=True)
    return " ".join(s.text.strip() for s in segments).strip()


async def transcribe(path: str) -> str:
    return await asyncio.to_thread(_transcribe, path)


def _clean_for_speech(text: str) -> str:
    text = re.sub(r"```.*?```", " (code omitted) ", text, flags=re.S)
    text = re.sub(r"https?://\S+", "link", text)
    text = re.sub(r"[*_#`>|]", "", text)
    return text[:1500]


async def speak(text: str, out_path: str) -> str:
    """Make an MP3 of the reply. edge-tts is free but needs internet; swap in Piper for fully offline."""
    import edge_tts

    await edge_tts.Communicate(_clean_for_speech(text), config.TTS_VOICE).save(out_path)
    return out_path
