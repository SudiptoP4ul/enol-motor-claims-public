"""Talks to the Groq AI service. Picks the best model the key can use and checks again every hour."""

import base64
import json
import logging
import re
import ssl
import time
import urllib.error
import urllib.request
from typing import Any

import certifi

from app.config import get_settings

API_URL = "https://api.groq.com/openai/v1"
# Strongest first. Only general-purpose chat models (not audio, guard or single-language ones).
PREFERRED_MODELS = [
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
    "qwen/qwen3-32b",
    "llama-3.1-8b-instant",
]
# Models that can read images, best first (used only to describe attached photos).
VISION_MODELS = [
    "qwen/qwen3.8-27b",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "meta-llama/llama-4-scout-17b-16e-instruct",
]
MODEL_CHECK_SECONDS = 3600
_SSL = ssl.create_default_context(cafile=certifi.where())
log = logging.getLogger(__name__)


class LLMUnavailable(Exception):
    """No API key, the service is unreachable, or the answer could not be used."""


class LLMBusy(LLMUnavailable):
    """The service kept rate limiting the request."""


def is_configured() -> bool:
    return bool(get_settings().groq_api_key)


def _request(path: str, body: dict[str, Any] | None = None, timeout: float = 30) -> dict[str, Any]:
    """A JSON request to the AI service (GET when there is no body)."""
    data = json.dumps(body).encode() if body is not None else None
    raw = send(path, data, "application/json", timeout=timeout, label=(body or {}).get("model", path))
    return json.loads(raw)


def send(path: str, data: bytes | None, content_type: str, timeout: float = 30, label: str = "") -> bytes:
    """Send raw bytes (JSON, or an upload) and return the raw answer. Waits briefly and retries
    once when rate limited; raises LLMBusy or LLMUnavailable otherwise."""
    key = get_settings().groq_api_key
    if not key:
        raise LLMUnavailable("No GROQ_API_KEY configured")
    request = urllib.request.Request(
        f"{API_URL}{path}",
        data=data,
        headers={"Authorization": f"Bearer {key}", "Content-Type": content_type, "User-Agent": "ENOL-motor-claims/0.1"},
        method="POST" if data is not None else "GET",
    )
    for attempt in range(2):
        try:
            with urllib.request.urlopen(request, timeout=timeout, context=_SSL) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            try:  # Groq explains what was wrong; keep that (it never contains the key)
                detail = json.load(error).get("error", {}).get("message", "")
            except (ValueError, AttributeError):
                detail = ""
            if error.code == 429:
                wait = _seconds_to_wait(error.headers.get("Retry-After"), detail)
                if attempt == 0 and wait <= MAX_WAIT_SECONDS:  # a short wait: wait, then retry once
                    time.sleep(wait)
                    continue
                log.warning("AI service is rate limiting %s", label or path)
                raise LLMBusy("AI service is busy") from None
            log.warning("AI service returned HTTP %s: %s", error.code, detail[:200])
            raise LLMUnavailable(f"AI service returned HTTP {error.code}: {detail}"[:300]) from None
        except (urllib.error.URLError, TimeoutError) as error:
            raise LLMUnavailable("AI service unreachable") from error
    raise LLMBusy("AI service is busy")


MAX_WAIT_SECONDS = 6


def _seconds_to_wait(retry_after: str | None, detail: str) -> float:
    """How long Groq asks us to wait: the Retry-After header, or "try again in 5.06s"."""
    found = re.search(r"try again in ([\d.]+)s", detail)
    try:
        return float(retry_after) if retry_after else float(found.group(1)) if found else 2.0
    except ValueError:
        return 2.0


_checked: tuple[set[str], float] | None = None  # (models this key can use; when checked)


def _available() -> set[str]:
    """The models this key can use, re-checked every hour."""
    global _checked
    if _checked and time.monotonic() - _checked[1] < MODEL_CHECK_SECONDS:
        return _checked[0]
    available = {m["id"] for m in _request("/models").get("data", []) if m.get("active", True)}
    _checked = (available, time.monotonic())
    return available


def usable_models() -> list[str]:
    """GROQ_MODEL if set, else the preferred models this key can use right now, best first."""
    configured = get_settings().groq_model
    if configured:
        return [configured]
    models = [m for m in PREFERRED_MODELS if m in _available()]
    if not models:
        raise LLMUnavailable("None of the preferred models is available for this key")
    return models


def vision_model() -> str | None:
    """The best model that can read images, or None if the key has none."""
    return next((m for m in VISION_MODELS if m in _available()), None)


def model_name() -> str:
    """The best model available right now."""
    return usable_models()[0]


def _parse_object(content: str) -> dict[str, Any]:
    """The JSON object in the model's reply (tolerates text around it)."""
    start, end = content.find("{"), content.rfind("}")
    if start == -1 or end <= start:
        raise LLMUnavailable("The AI answer did not contain JSON")
    try:
        result = json.loads(content[start : end + 1])
    except json.JSONDecodeError:
        raise LLMUnavailable("The AI answer was not valid JSON") from None
    if not isinstance(result, dict):
        raise LLMUnavailable("The AI answer was not a JSON object")
    return result


def chat_json(system: str, user: str, max_tokens: int = 1200, backup_model: bool = False) -> dict[str, Any]:
    """Ask the best model and return its answer as a JSON object (raises LLMUnavailable).

    With backup_model, a busy (rate-limited) model hands over to the next best one,
    which has its own limits. Callers still validate every field.
    """
    models = usable_models() if backup_model else usable_models()[:1]
    for model in models[:-1]:
        try:
            return _chat_json_with(model, system, user, max_tokens)
        except LLMBusy:
            continue  # each model has its own rate limit: try the next best
    return _chat_json_with(models[-1], system, user, max_tokens)


def read_image_json(system: str, image: bytes, content_type: str, max_tokens: int = 1500) -> dict[str, Any]:
    """Ask the vision model about one image; returns a JSON object (raises LLMUnavailable)."""
    model = vision_model()
    if model is None:
        raise LLMUnavailable("No model that can read images is available for this key")
    picture = f"data:{content_type};base64,{base64.b64encode(image).decode()}"
    content = [{"type": "text", "text": "Describe this attachment. Reply with only the JSON object."},
               {"type": "image_url", "image_url": {"url": picture}}]
    return _chat_json_with(model, system, content, max_tokens)


def _chat_json_with(model: str, system: str, user: str | list, max_tokens: int) -> dict[str, Any]:
    """Groq's strict JSON mode occasionally rejects a valid-looking answer ("Failed to
    generate JSON"); in that case we ask once more without it and read the JSON from the reply."""
    request = {
        "model": model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "temperature": 0,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    if model.startswith("openai/gpt-oss"):
        # These models think before answering; low effort is plenty here and keeps answers fast.
        request["reasoning_effort"] = "low"
    try:
        answer = _request("/chat/completions", request)
    except LLMUnavailable as error:
        if "JSON" not in str(error):
            raise
        request.pop("response_format")
        answer = _request("/chat/completions", request)
    try:
        content = answer["choices"][0]["message"]["content"] or ""
    except (KeyError, IndexError, TypeError):
        raise LLMUnavailable("The AI answer was empty") from None
    return _parse_object(content)
