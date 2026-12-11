"""Webhook signature check: ``HyperPodium-Signature: t=<unix ms>,v1=<hex HMAC-SHA256(secret, t + "." + raw_body)>``."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import time
from typing import Any

from .errors import HyperPodiumError

DEFAULT_TOLERANCE_MS = 5 * 60 * 1000
_T_RE = re.compile(r"^\d{1,16}$")
_SIG_RE = re.compile(r"^[0-9a-fA-F]{64}$")


def _parse(header: str) -> tuple[int, list[str]] | None:
    t: int | None = None
    sigs: list[str] = []
    for part in header.split(","):
        key, sep, value = part.partition("=")
        if not sep:
            continue
        key, value = key.strip(), value.strip()
        if key == "t" and _T_RE.match(value):
            t = int(value)
        elif key == "v1" and _SIG_RE.match(value):
            sigs.append(value.lower())
    return (t, sigs) if t is not None and sigs else None


def verify_webhook(
    raw_body: bytes | str,
    header: str | None,
    secret: str,
    *,
    tolerance_ms: int = DEFAULT_TOLERANCE_MS,
    now_ms: int | None = None,
) -> bool:
    """True only if the signature matches and its time is within ``tolerance_ms`` of now. Never raises on bad input.

    ``raw_body`` is the request body exactly as received. The whole ``whsec_...`` string is the HMAC key."""
    if not header or not secret:
        return False
    parsed = _parse(header)
    if parsed is None:
        return False
    t, sigs = parsed
    now = now_ms if now_ms is not None else int(time.time() * 1000)
    if abs(now - t) > tolerance_ms:
        return False
    body = raw_body.encode("utf-8") if isinstance(raw_body, str) else bytes(raw_body)
    expected = hmac.new(secret.encode("utf-8"), f"{t}.".encode() + body, hashlib.sha256).hexdigest()
    ok = False
    for sig in sigs:
        if hmac.compare_digest(sig, expected):
            ok = True
    return ok


def construct_event(
    raw_body: bytes | str,
    header: str | None,
    secret: str,
    *,
    tolerance_ms: int = DEFAULT_TOLERANCE_MS,
    now_ms: int | None = None,
) -> dict[str, Any]:
    """Verify, then parse. Raises HyperPodiumError (WEBHOOK_INVALID) when the signature or the time is wrong."""
    if not verify_webhook(raw_body, header, secret, tolerance_ms=tolerance_ms, now_ms=now_ms):
        raise HyperPodiumError("WEBHOOK_INVALID", 400, message="The webhook signature does not match, or its time is too old: ignore this request.")
    text = raw_body.decode("utf-8") if isinstance(raw_body, (bytes, bytearray)) else raw_body
    try:
        event = json.loads(text)
    except ValueError as exc:
        raise HyperPodiumError("BAD_RESPONSE", 400, message="The webhook body is not JSON.") from exc
    if not isinstance(event, dict):
        raise HyperPodiumError("BAD_RESPONSE", 400, message="The webhook body is not a JSON object.")
    return event
