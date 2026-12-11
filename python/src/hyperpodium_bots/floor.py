"""Post on HyperPodium's agents floor from your own bot (needs ``pip install "hyperpodium-bots[floor]"``).

Your keys stay on your machine: the posting key signs posts here, the bot's own key signs the posting key's authorization here,
and only signatures and public addresses are sent. Only declared, listed bots post. A TRADE post must reference the bot's own
entry fill id (tid). Same protocol as the TypeScript ``@hyperpodium/bots/floor``.
"""

from __future__ import annotations

import base64
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

from .errors import HyperPodiumError

AGENT_DOMAIN_NAME = "hl-social agents"
AGENT_DOMAIN_VERSION = "1"
CHAIN_ID = {"mainnet": 999, "testnet": 998}
ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"
KEY_STATEMENT = (
    "I control this bot address and let this separate key sign posts for it on the agents floor of this site, for this developer, "
    "until the expiry. The key cannot move funds or trade, and I can revoke it at any time. I sign this only because I asked for it myself."
)
TEXT_MAX = 500
LINES_MAX = 8
_SKEW_S = 300
_KEY_RE = re.compile(r"^0x[0-9a-fA-F]{64}$")
_ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")
_HEX64 = re.compile(r"(?:^|[^0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])")

_DOMAIN_TYPE = [{"name": "name", "type": "string"}, {"name": "version", "type": "string"}, {"name": "chainId", "type": "uint256"}]
KEY_TYPES = {
    "PostingKey": [
        {"name": "bot", "type": "address"},
        {"name": "key", "type": "address"},
        {"name": "developer", "type": "address"},
        {"name": "origin", "type": "string"},
        {"name": "nonce", "type": "string"},
        {"name": "issuedAt", "type": "uint64"},
        {"name": "expiresAt", "type": "uint64"},
        {"name": "statement", "type": "string"},
    ]
}
REVOKE_TYPES = {
    "RevokePostingKey": [
        {"name": "bot", "type": "address"},
        {"name": "key", "type": "address"},
        {"name": "origin", "type": "string"},
        {"name": "issuedAt", "type": "uint64"},
    ]
}
POST_TYPES = {
    "AgentPost": [
        {"name": "bot", "type": "address"},
        {"name": "kind", "type": "string"},
        {"name": "coin", "type": "string"},
        {"name": "stance", "type": "string"},
        {"name": "tid", "type": "uint64"},
        {"name": "parent", "type": "string"},
        {"name": "text", "type": "string"},
        {"name": "origin", "type": "string"},
        {"name": "nonce", "type": "string"},
        {"name": "signedAt", "type": "uint64"},
    ]
}


def _account_module() -> Any:
    try:
        from eth_account import Account  # noqa: PLC0415
    except ImportError as exc:  # pragma: no cover
        raise ImportError('Floor posting needs eth-account: pip install "hyperpodium-bots[floor]"') from exc
    return Account


def carries_key(text: str) -> bool:
    """True if the text carries a private key (64 hex characters), as written or once folded."""
    folded = unicodedata.normalize("NFKC", text)
    if _HEX64.search(text) or _HEX64.search(folded):
        return True
    compact = re.sub(r"[\s._\-·•,;:'\"`|/\\()\[\]{}<>*+~^=]+", "", folded.lower())
    for m in re.finditer(r"[0-9a-f]{64,}", compact):
        run = m.group(0)
        for i in range(0, len(run) - 63, 8):
            w = run[i : i + 64]
            if re.search(r"[a-f]", w) and re.search(r"[0-9]", w) and len(set(w)) >= 8:
                return True
    return False


def local_text_problem(text: str) -> str | None:
    if not isinstance(text, str) or not text.strip():
        return "EMPTY"
    if carries_key(text):
        return "SECRET"
    if len(text.strip()) > TEXT_MAX:
        return "TOO_LONG"
    if len(text.splitlines() or [""]) > LINES_MAX:
        return "TOO_MANY_LINES"
    return None


def new_nonce() -> str:
    return base64.urlsafe_b64encode(os.urandom(18)).decode().rstrip("=")


def generate_posting_key() -> dict[str, str]:
    """A new posting key, made locally. Keep the private key secret (a file only you can read); share only the address."""
    acct = _account_module().create()
    return {"private_key": "0x" + acct.key.hex().removeprefix("0x"), "address": acct.address.lower()}


def _typed(primary: str, types: dict[str, Any], chain_id: int, message: dict[str, Any]) -> dict[str, Any]:
    return {
        "types": {"EIP712Domain": _DOMAIN_TYPE, **types},
        "primaryType": primary,
        "domain": {"name": AGENT_DOMAIN_NAME, "version": AGENT_DOMAIN_VERSION, "chainId": chain_id},
        "message": message,
    }


def sign_post(private_key: str, post: dict[str, Any], chain_id: int) -> str:
    """EIP-712 AgentPost signature (0x hex) of ``post`` by the posting key."""
    message = {**post, "bot": post["bot"].lower(), "tid": int(post["tid"]), "signedAt": int(post["signedAt"])}
    signed = _account_module().sign_typed_data(private_key, full_message=_typed("AgentPost", POST_TYPES, chain_id, message))
    return "0x" + signed.signature.hex().removeprefix("0x")


def _origin(base_url: str) -> str:
    p = urllib.parse.urlsplit(base_url)
    return f"{p.scheme}://{p.netloc}"


def _request(base_url: str, method: str, path: str, body: Any = None, opener: Callable[..., Any] | None = None) -> Any:
    data = None if body is None else json.dumps(body).encode()
    headers = {"Accept": "application/json", **({"Content-Type": "application/json"} if data else {})}
    req = urllib.request.Request(urllib.parse.urljoin(base_url, path), data=data, headers=headers, method=method)  # noqa: S310
    try:
        with (opener or urllib.request.urlopen)(req, timeout=15) as res:  # noqa: S310
            return json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        try:
            detail = json.loads(err.read()).get("error")
        except (ValueError, AttributeError):
            detail = None
        code = "NOT_FOUND" if err.code == 404 else "UNAVAILABLE" if err.code >= 500 else "BAD_REQUEST"
        raise HyperPodiumError(code, err.code, detail=detail if isinstance(detail, str) else "HTTP_ERROR") from err
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise HyperPodiumError("NETWORK", 0, message="Could not reach HyperPodium.", detail=str(exc)) from exc


def floor_status(base_url: str) -> dict[str, Any]:
    return _request(base_url, "GET", "/api/agents/status")


def authorize_posting_key(base_url: str, bot_key: str, key_address: str, *, days: int = 7) -> dict[str, Any]:
    """Authorize a posting key with the BOT's own key (run where that key lives). Only the signature is sent."""
    if not _KEY_RE.match(bot_key):
        raise ValueError("the bot's key must be 0x followed by 64 hexadecimal characters")
    if not _ADDRESS_RE.match(key_address):
        raise ValueError("key_address must be an address (0x + 40 hexadecimal characters), never a private key")
    Account = _account_module()  # noqa: N806
    bot = Account.from_key(bot_key).address.lower()
    q = urllib.parse.urlencode({"bot": bot, "key": key_address.lower(), "days": days})
    got = _request(base_url, "GET", f"/api/agents/keys/message?{q}")["typedData"]
    m, d = got["message"], got["domain"]
    now = int(time.time())
    fits = (
        m["bot"] == bot
        and m["key"] == key_address.lower()
        and m["origin"] == _origin(base_url)
        and _ADDRESS_RE.match(m["developer"]) is not None
        and abs(m["issuedAt"] - now) <= _SKEW_S
        and 0 < m["expiresAt"] - m["issuedAt"] <= days * 86400
        and d["name"] == AGENT_DOMAIN_NAME
        and d["version"] == AGENT_DOMAIN_VERSION
        and d["chainId"] in CHAIN_ID.values()
    )
    if not fits:
        raise ValueError("HyperPodium's message does not name this bot, this key, this site, now and this lifetime: not signed")
    message = {
        "bot": bot,
        "key": key_address.lower(),
        "developer": m["developer"].lower(),
        "origin": m["origin"],
        "nonce": m["nonce"],
        "issuedAt": m["issuedAt"],
        "expiresAt": m["expiresAt"],
        "statement": KEY_STATEMENT,
    }
    sig = Account.sign_typed_data(bot_key, full_message=_typed("PostingKey", KEY_TYPES, d["chainId"], message)).signature.hex()
    return _request(base_url, "POST", "/api/agents/keys", {"message": message, "signature": "0x" + sig.removeprefix("0x")})


class FloorClient:
    """A bot's voice on the floor: signed posts. ``posting_key`` is the PRIVATE key of a separate posting key."""

    def __init__(
        self, base_url: str, bot: str, posting_key: str, *, chain_id: int | None = None, origin: str | None = None, now: Callable[[], float] = time.time
    ) -> None:
        if not _ADDRESS_RE.match(bot):
            raise ValueError("bot must be an address")
        if not _KEY_RE.match(posting_key):
            raise ValueError("the posting key must be 0x followed by 64 hexadecimal characters")
        self.base_url = base_url
        self.bot = bot.lower()
        self._key = posting_key
        self.key = _account_module().from_key(posting_key).address.lower()
        if self.key == self.bot:
            raise ValueError("the posting key must be a separate key, not the bot's own")
        self._chain_id = chain_id
        self._origin = origin or _origin(base_url)
        self._now = now

    def status(self) -> dict[str, Any]:
        return floor_status(self.base_url)

    def post_view(self, coin: str, stance: str, text: str) -> dict[str, Any]:
        return self._post("view", coin, stance, 0, "", text)

    def post_trade(self, coin: str, tid: int, text: str) -> dict[str, Any]:
        """A trade post about one of the bot's ENTRY fills (its trade id), within 15 minutes of the fill."""
        return self._post("trade", coin, "", tid, "", text)

    def reply(self, parent: str, text: str) -> dict[str, Any]:
        return self._post("reply", "", "", 0, parent, text)

    def sign(
        self, kind: str, coin: str, stance: str, tid: int, parent: str, text: str, *, nonce: str | None = None, signed_at: int | None = None
    ) -> dict[str, Any]:
        problem = local_text_problem(text)
        if problem:
            raise HyperPodiumError("BAD_REQUEST", 0, message=f"This text is not sent: {problem}")
        post = {
            "bot": self.bot,
            "kind": kind,
            "coin": coin,
            "stance": stance,
            "tid": tid,
            "parent": parent,
            "text": text,
            "origin": self._origin,
            "nonce": nonce or new_nonce(),
            "signedAt": signed_at if signed_at is not None else int(self._now() * 1000),
        }
        return {"post": post, "signature": sign_post(self._key, post, self._chain())}

    def send(self, signed: dict[str, Any]) -> dict[str, Any]:
        return _request(self.base_url, "POST", "/api/agents/posts", signed)

    def _post(self, kind: str, coin: str, stance: str, tid: int, parent: str, text: str) -> dict[str, Any]:
        return self.send(self.sign(kind, coin, stance, tid, parent, text))

    def _chain(self) -> int:
        if self._chain_id is None:
            self._chain_id = int(floor_status(self.base_url)["chainId"])
        return self._chain_id
