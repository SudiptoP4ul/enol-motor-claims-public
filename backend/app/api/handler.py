"""Liability handler endpoints: the claims workspace, reviews and decisions, and live updates."""

import asyncio
import threading
import time
from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, WebSocket, WebSocketDisconnect, status
from fastapi.concurrency import run_in_threadpool
from sqlmodel import Session

from app.auth import require_role, user_id_from_token
from app.db import get_engine, get_session
from app.models import AuditEvent, Claim, ClaimAssessment, ClaimFile, ClaimStatus, Profile, UserRole
from app.schemas import FreshSuggestion, HandlerClaim, ReviewRequest
from app.services.suggestions import assess_pending, refresh_suggestion
from app.services.rules import CAUSE_CODES
from app.services.live import hub
from app.services.handler_claims import all_handler_claims, one_handler_claim

router = APIRouter(prefix="/api/handler", tags=["handler"])
handler_only = require_role(UserRole.HANDLER)


@router.get("/claims", response_model=list[HandlerClaim])
def list_claims(_handler: Profile = Depends(handler_only), session: Session = Depends(get_session)):
    """Every claim with its priority, AI recommendation and decision (highest priority first)."""
    return all_handler_claims(session)


@router.get("/cause-codes", response_model=list[str])
def cause_codes(_handler: Profile = Depends(handler_only)):
    return list(CAUSE_CODES)


@router.post("/claims/{claim_id}/review", response_model=HandlerClaim)
def review_claim(
    claim_id: str,
    review: ReviewRequest,
    handler: Profile = Depends(handler_only),
    session: Session = Depends(get_session),
):
    """Save the handler's liability and cause code as a draft, or submit them as final.
    A decided claim can be edited at any time; every change is kept in audit_events."""
    claim = session.get(Claim, claim_id)
    if claim is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Claim not found")
    was_decided = claim.status == ClaimStatus.DECIDED
    if review.cause_code not in CAUSE_CODES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown cause code")

    assessment = session.get(ClaimAssessment, claim_id) or ClaimAssessment(claim_id=claim_id)
    previous = ({"liability": assessment.final_liability.value, "cause_code": assessment.final_cause_code}
                if assessment.final_liability else None)
    assessment.final_liability = review.liability
    assessment.final_cause_code = review.cause_code
    assessment.final_note = review.note or None
    assessment.reviewed_by_email = handler.email
    assessment.reviewed_at = datetime.now(timezone.utc)
    claim.status = ClaimStatus.DECIDED if review.submit else ClaimStatus.IN_REVIEW

    agreed = (assessment.ai_liability == review.liability and assessment.ai_cause_code == review.cause_code)
    session.add_all([assessment, claim])
    session.add(AuditEvent(
        actor_id=handler.id, actor_email=handler.email,
        action=("claim.decision_changed" if was_decided else "claim.decided") if review.submit
        else ("claim.reopened" if was_decided else "claim.review_saved"),
        entity_type="claim", entity_id=claim_id,
        details={
            "liability": review.liability.value, "cause_code": review.cause_code, "note": review.note,
            "ai_liability": assessment.ai_liability.value if assessment.ai_liability else None,
            "ai_cause_code": assessment.ai_cause_code, "agreed_with_ai": agreed,
            "previous": previous,
        },
    ))
    session.commit()
    hub.publish({"type": "claim.updated", "claim_id": claim_id})
    return one_handler_claim(session, claim_id)


@router.get("/files/{file_id}")
def download_file(file_id: int, _handler: Profile = Depends(handler_only), session: Session = Depends(get_session)):
    """One attachment's file. Photos and PDFs open in the browser; Word files download."""
    file = session.get(ClaimFile, file_id)
    if file is None or file.data is None or not file.content_type:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    inline = file.content_type in {"image/jpeg", "application/pdf", "text/plain"}
    disposition = "inline" if inline else "attachment"
    return Response(content=file.data, media_type=file.content_type, headers={
        "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(file.file_name)}",
        "Cache-Control": "private, max-age=600",
        "X-Content-Type-Options": "nosniff",
        # A document can't run scripts or load anything, even if someone crafted one to try.
        "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    })


_refreshing: set[str] = set()  # claims being refreshed right now
_refresh_lock = threading.Lock()
_recent_refreshes: dict[str, list[float]] = {}
MAX_REFRESHES_PER_MINUTE = 20


@router.post("/claims/{claim_id}/suggest", response_model=FreshSuggestion)
def fresh_suggestion(claim_id: str, handler: Profile = Depends(handler_only), session: Session = Depends(get_session)):
    """Ask the AI for a fresh suggestion now (when a handler opens a claim, or presses Refresh)."""
    now = time.monotonic()
    with _refresh_lock:
        recent = [t for t in _recent_refreshes.get(str(handler.id), []) if now - t < 60]
        if len(recent) >= MAX_REFRESHES_PER_MINUTE:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many refreshes, please wait a moment")
        _recent_refreshes[str(handler.id)] = recent + [now]
        busy = claim_id in _refreshing
        _refreshing.add(claim_id)
    claim = session.get(Claim, claim_id)
    if claim is None:
        with _refresh_lock:
            _refreshing.discard(claim_id)
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Claim not found")
    refreshed = False
    try:
        if not busy:  # someone else is already refreshing this claim: just return the latest
            refreshed = refresh_suggestion(session, claim)
            hub.publish({"type": "claim.assessed", "claim_id": claim_id})
    finally:
        if not busy:
            with _refresh_lock:
                _refreshing.discard(claim_id)
    return FreshSuggestion(claim=one_handler_claim(session, claim_id), refreshed=refreshed)


_assessing = threading.Lock()


def _assess_pending_once() -> None:
    if not _assessing.acquire(blocking=False):
        return  # already running
    try:
        assess_pending()
    finally:
        _assessing.release()


@router.post("/assess-pending", status_code=status.HTTP_202_ACCEPTED)
def start_assessing_pending(background: BackgroundTasks, _handler: Profile = Depends(handler_only)):
    """Refresh AI suggestions that need it (none yet, rule-based or an older model), in the background."""
    background.add_task(_assess_pending_once)
    return {"started": True}


def _handler_for_token(token: str) -> Profile | None:
    """The handler's profile for a sign-in token, or None (runs off the event loop)."""
    user_id = user_id_from_token(token)
    if user_id is None:
        return None
    with Session(get_engine()) as session:
        profile = session.get(Profile, user_id)
    return profile if profile and profile.role == UserRole.HANDLER else None


@router.websocket("/live")
async def live_updates(socket: WebSocket):
    """Pushes small events when claims change. The first message must carry the sign-in token
    (sent as a message, not in the URL, so it never ends up in server logs)."""
    await socket.accept()
    try:
        first = await asyncio.wait_for(socket.receive_json(), timeout=10)
        profile = await run_in_threadpool(_handler_for_token, str(first.get("token", "")))
        if profile is None:
            await socket.close(code=4403)
            return
        hub.add(socket)
        await socket.send_json({"type": "connected"})
        while True:  # keep the connection open; the browser sends pings
            await socket.receive_text()
    except (WebSocketDisconnect, asyncio.TimeoutError, ValueError, KeyError, TypeError):
        pass
    finally:
        hub.remove(socket)
