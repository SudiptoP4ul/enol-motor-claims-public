import struct

import pytest

from app.services import ai, voice
from app.services.voice import AudioRejected, audio_type, tidy_transcript


@pytest.mark.parametrize("data, expected", [
    (b"\x1aE\xdf\xa3" + b"\0" * 20, "audio/webm"),
    (b"OggS" + b"\0" * 20, "audio/ogg"),
    (b"RIFF\0\0\0\0WAVEfmt ", "audio/wav"),
    (b"\0\0\0\x18ftypM4A ", "audio/mp4"),
    (b"ID3\x04" + b"\0" * 20, "audio/mpeg"),
])
def test_recordings_are_recognised_by_content(data, expected):
    assert audio_type(data) == expected


def test_other_files_are_not_accepted_as_audio():
    with pytest.raises(AudioRejected):
        audio_type(b"%PDF-1.4 not audio")


def test_transcript_fixes_insurer_and_claim_numbers():
    assert tidy_transcript("Is the LV  claim open?") == "Is the LV= claim open?"
    assert tidy_transcript("open CLM 2026.000016 please") == "open CLM-2026-000016 please"
    assert tidy_transcript("LV= stays as it is") == "LV= stays as it is"


def test_empty_and_huge_recordings_are_rejected():
    with pytest.raises(AudioRejected):
        voice.transcribe(b"")
    with pytest.raises(AudioRejected):
        voice.transcribe(b"OggS" + b"\0" * voice.MAX_AUDIO_BYTES)


def test_busy_speech_model_hands_over_to_the_next(monkeypatch):
    used = []

    def fake_send(path, data, content_type, timeout=30, label=""):
        used.append(label)
        if label == voice.SPEECH_TO_TEXT_MODELS[0]:
            raise ai.LLMBusy("busy")
        return b'{"text": " Show LV claims "}'

    monkeypatch.setattr(ai, "send", fake_send)
    assert voice.transcribe(b"OggS" + b"\0" * 100) == "Show LV= claims"
    assert used == voice.SPEECH_TO_TEXT_MODELS


def test_speech_is_short_and_uses_a_known_voice(monkeypatch):
    sent = {}
    monkeypatch.setattr(ai, "send", lambda path, data, ct, timeout=30, label="": sent.update(body=data) or b"RIFF")
    voice.speak("word " * 500, voice="not-a-voice")
    import json
    body = json.loads(sent["body"])
    assert len(body["input"]) <= voice.MAX_SPOKEN_CHARS and body["voice"] == voice.DEFAULT_VOICE


def _streamed_wav(samples: int, extra_chunk: bytes = b"") -> bytes:
    """A WAV like the voice service sends: real audio, placeholder sizes."""
    fmt = b"fmt " + struct.pack("<IHHIIHH", 16, 1, 1, 24000, 48000, 2, 16)
    return b"RIFF" + b"\xff\xff\xff\xff" + b"WAVE" + fmt + extra_chunk + b"data" + b"\xff\xff\xff\xff" + b"\x00\x01" * samples


def test_wav_sizes_are_written_so_iphones_can_play_it():
    wav = _streamed_wav(100, extra_chunk=b"LIST" + struct.pack("<I", 26) + b"INFOISFT" + struct.pack("<I", 14) + b"Lavf61.7.100\x00\x00")
    fixed = voice.fix_wav_sizes(wav)
    assert len(fixed) == len(wav)
    assert struct.unpack_from("<I", fixed, 4)[0] == len(wav) - 8
    data_at = fixed.find(b"data")
    assert struct.unpack_from("<I", fixed, data_at + 4)[0] == 200  # 100 samples x 2 bytes
    assert fixed[data_at + 8:] == wav[data_at + 8:]  # the audio itself is untouched


def test_wav_without_extra_sections_and_non_wav_are_handled():
    fixed = voice.fix_wav_sizes(_streamed_wav(10))
    assert struct.unpack_from("<I", fixed, fixed.find(b"data") + 4)[0] == 20
    assert voice.fix_wav_sizes(b"not audio") == b"not audio"
