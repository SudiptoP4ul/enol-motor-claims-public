"""Jarvis by voice: Whisper turns speech into text, Orpheus reads short replies aloud.
Recordings are never stored.
"""

import json
import re
import struct
import uuid

from app.services import ai
from app.services.rules import CAUSE_CODES

SPEECH_TO_TEXT_MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"]  # fastest and cheapest first
TEXT_TO_SPEECH_MODEL = "canopylabs/orpheus-v1-english"
# Jarvis always speaks with a female voice (Orpheus also has austin, daniel and troy, which are male).
VOICES = ["diana", "autumn", "hannah"]
DEFAULT_VOICE = "diana"

MAX_AUDIO_BYTES = 4 * 1024 * 1024  # roughly a minute of compressed speech
MAX_SPOKEN_CHARS = 400

INSURERS = ["Admiral", "Ageas", "Allianz", "AXA", "Direct Line", "Esure", "Hastings", "LV=", "RSA", "Zurich"]
HINT = ("UK motor insurance claims. Claim IDs look like CLM-2026-000016. Insurers: " + ", ".join(INSURERS)
        + ". Liability: fault, non-fault, split. Cause codes: " + ", ".join(CAUSE_CODES) + ".")


class AudioRejected(Exception):
    """The recording can't be used. The message is shown to the handler."""


def audio_type(data: bytes) -> str:
    """The recording's format from its content (browsers record WebM/Ogg, Safari MP4)."""
    if data[:4] == b"\x1aE\xdf\xa3":
        return "audio/webm"
    if data[:4] == b"OggS":
        return "audio/ogg"
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio/wav"
    if data[4:8] == b"ftyp":
        return "audio/mp4"
    if data[:3] == b"ID3" or data[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "audio/mpeg"
    raise AudioRejected("That recording format isn't supported. Please try again.")


def tidy_transcript(text: str) -> str:
    """Small fixes for words speech recognition writes differently from the data."""
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\bLV\b(?!=)", "LV=", text)  # the insurer is written "LV=" in the claims
    text = re.sub(r"\bCLM[\s-]?(\d{4})[\s.-]?(\d{6})\b", r"CLM-\1-\2", text, flags=re.I)
    return text


def _multipart(fields: dict[str, str], file_bytes: bytes, file_type: str) -> tuple[bytes, str]:
    boundary = uuid.uuid4().hex
    parts = [f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode() for k, v in fields.items()]
    extension = file_type.split("/")[-1].replace("mpeg", "mp3")
    parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"question.{extension}\"\r\n"
                 f"Content-Type: {file_type}\r\n\r\n".encode() + file_bytes + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def transcribe(audio: bytes) -> str:
    """The spoken question as text (raises AudioRejected or ai.LLMUnavailable)."""
    if not audio:
        raise AudioRejected("No sound was recorded. Please try again.")
    if len(audio) > MAX_AUDIO_BYTES:
        raise AudioRejected("That recording is too long. Please keep questions under a minute.")
    file_type = audio_type(audio)
    last_error: ai.LLMUnavailable = ai.LLMUnavailable("Speech recognition is unavailable")
    for model in SPEECH_TO_TEXT_MODELS:  # the second model has its own rate limit
        body, content_type = _multipart({"model": model, "language": "en", "temperature": "0", "prompt": HINT},
                                        audio, file_type)
        try:
            raw = ai.send("/audio/transcriptions", body, content_type, timeout=45, label=model)
        except ai.LLMBusy as error:
            last_error = error
            continue
        text = tidy_transcript(str(json.loads(raw).get("text", "")))
        if not text:
            raise AudioRejected("I couldn't hear a question. Please try again.")
        return text
    raise last_error


def say_friendly(text: str) -> str:
    """Text as it should be pronounced: "LV=" is "L V", claim numbers are short."""
    text = re.sub(r"\bLV=", "L V", text)
    text = re.sub(r"\bCLM-\d{4}-0*(\d+)\b", r"claim \1", text)
    text = text.replace("&", " and ").replace("/", " or ")
    return re.sub(r"\s+", " ", text).strip()


def fix_wav_sizes(wav: bytes) -> bytes:
    """Write the real sizes into a WAV header.

    The voice service streams its WAV, so the RIFF and data sizes are left as
    placeholders (0xFFFFFFFF). Desktop browsers ignore that; iPhone Safari won't
    play the file. The data section is always last, so it runs to the end.
    """
    if len(wav) < 12 or wav[:4] != b"RIFF" or wav[8:12] != b"WAVE":
        return wav
    fixed = bytearray(wav)
    struct.pack_into("<I", fixed, 4, len(wav) - 8)
    at = 12
    while at + 8 <= len(wav):
        chunk, size = wav[at:at + 4], struct.unpack_from("<I", wav, at + 4)[0]
        if chunk == b"data":
            struct.pack_into("<I", fixed, at + 4, len(wav) - at - 8)
            break
        at += 8 + size + (size % 2)  # sections are padded to an even length
    return bytes(fixed)


def speak(text: str, voice: str = DEFAULT_VOICE) -> bytes:
    """A short reply as WAV audio (raises ai.LLMUnavailable, or ai.LLMBusy at the daily limit)."""
    text = say_friendly(text)[:MAX_SPOKEN_CHARS]
    if not text:
        raise ai.LLMUnavailable("Nothing to say")
    body = json.dumps({"model": TEXT_TO_SPEECH_MODEL, "input": text,
                       "voice": voice if voice in VOICES else DEFAULT_VOICE, "response_format": "wav"}).encode()
    wav = ai.send("/audio/speech", body, "application/json", timeout=45, label=TEXT_TO_SPEECH_MODEL)
    return fix_wav_sizes(wav)
