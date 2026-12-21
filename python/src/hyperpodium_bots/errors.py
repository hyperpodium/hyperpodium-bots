"""Typed errors. The same codes as the TypeScript package."""

from __future__ import annotations

DEVELOPERS_URL = "https://hyperpodium.xyz/developers/bots"

_HELP = {
    "UNAUTHORIZED": f"The API key is missing or unknown: check it, or make one at {DEVELOPERS_URL}",
    "KEY_REVOKED": f"Your API key was revoked: make a new one at {DEVELOPERS_URL}",
    "FORBIDDEN_SCOPE": f"This key has no permission for this call: make a key with the right scope at {DEVELOPERS_URL}",
    "NOT_FOUND": "Nothing at this address or id (a page its owner removed also answers this).",
    "RATE_LIMITED": "Too many requests: wait for the Retry-After delay.",
    "DAILY_LIMIT": "The daily limit of 10,000 requests per account (UTC day) is used up: try again after 00:00 UTC.",
    "UNAVAILABLE": "HyperPodium is not available right now: try again in a moment.",
}


class HyperPodiumError(Exception):
    """code: BAD_REQUEST, UNAUTHORIZED, KEY_REVOKED, FORBIDDEN_SCOPE, NOT_FOUND, RATE_LIMITED, UNAVAILABLE,
    NETWORK, BAD_RESPONSE or WEBHOOK_INVALID. status is 0 when no answer came. retry_after is in seconds (429)."""

    def __init__(
        self,
        code: str,
        status: int,
        *,
        detail: str | None = None,
        retry_after: float | None = None,
        message: str | None = None,
    ) -> None:
        help_text = message if message is not None else _HELP.get(code, "")
        extra = f"({detail})" if detail and detail != help_text else ""
        text = " ".join(p for p in (help_text, extra) if p) or f"HyperPodium error {code}"
        super().__init__(text)
        self.code = code
        self.status = status
        self.retry_after = retry_after
        self.detail = detail
