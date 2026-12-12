"""Jarvis: the handlers' question-and-answer assistant."""

import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import TypeAdapter, ValidationError
from sqlmodel import Session

from app.auth import require_role
from app.db import get_session
from app.models import Profile, UserRole
from app.schemas import JarvisAnswer, JarvisQuestion, JarvisTurn, SpeakRequest, VoiceAnswer
from app.services import jarvis, ai, voice
from app.services.handler_claims import all_handler_claims

router = APIRouter(prefix="/api/handler", tags=["jarvis"])

# Simple per-handler limits, to protect the free AI quota from runaway use.
MAX_QUESTIONS_PER_MINUTE = 15
MAX_SPOKEN_REPLIES_PER_MINUTE = 10
_recent: dict[str, deque] = defaultdict(deque)
_recent_speech: dict[str, deque] = defaultdict(deque)
_history = TypeAdapter(list[JarvisTurn])


def _check_rate_limit(handler_id: str, recent: dict[str, deque] = _recent, limit: int = MAX_QUESTIONS_PER_MINUTE) -> None:
    now = time.monotonic()
    times = recent[handler_id]
    while times and now - times[0] > 60:
        times.popleft()
    if len(times) >= limit:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many requests, please wait a moment")
    times.append(now)


@router.post("/jarvis", response_model=JarvisAnswer)
async def ask_jarvis(
    body: JarvisQuestion,
    handler: Profile = Depends(require_role(UserRole.HANDLER)),
    session: Session = Depends(get_session),
):
    _check_rate_limit(str(handler.id))
    claims = all_handler_claims(session)
    # The AI calls can take a few seconds: run them off the main event loop.
    return await run_in_threadpool(jarvis.ask, claims, body.question, body.history)


@router.post("/jarvis/voice", response_model=VoiceAnswer)
async def ask_jarvis_by_voice(
    audio: UploadFile = File(...),
    history: str = Form("[]"),
    handler: Profile = Depends(require_role(UserRole.HANDLER)),
    session: Session = Depends(get_session),
):
    """A spoken question: transcribe it, then answer it exactly like a typed one."""
    _check_rate_limit(str(handler.id))
    try:
        turns = _history.validate_json(history)[-12:]
    except ValidationError:
        turns = []
    recording = await audio.read(voice.MAX_AUDIO_BYTES + 1)
    try:
        transcript = await run_in_threadpool(voice.transcribe, recording)
    except voice.AudioRejected as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from None
    except ai.LLMUnavailable:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                            "Voice isn't available right now. Please type your question.") from None
    claims = all_handler_claims(session)
    answer = await run_in_threadpool(jarvis.ask, claims, transcript[:500], turns)
    return VoiceAnswer(transcript=transcript, answer=answer)


@router.post("/jarvis/speak")
async def speak_reply(body: SpeakRequest, handler: Profile = Depends(require_role(UserRole.HANDLER))):
    """A short reply as WAV audio. When this fails the page uses the browser's own voice."""
    _check_rate_limit(str(handler.id), _recent_speech, MAX_SPOKEN_REPLIES_PER_MINUTE)
    try:
        audio = await run_in_threadpool(voice.speak, body.text, body.voice or voice.DEFAULT_VOICE)
    except ai.LLMBusy:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "The spoken reply limit has been reached") from None
    except ai.LLMUnavailable:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Spoken replies are unavailable") from None
    return Response(content=audio, media_type="audio/wav", headers={"Cache-Control": "no-store"})
