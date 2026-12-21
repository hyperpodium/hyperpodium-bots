"""Client of the HyperPodium READ API (stdlib only). Keys are read-only: this client can never move funds or trade."""

from __future__ import annotations

import contextlib
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Iterator
from typing import Any

from .errors import HyperPodiumError

DEFAULT_BASE_URL = "https://hyperpodium.xyz/api/v1"
_KEY_RE = re.compile(r"^hp_read_[A-Za-z0-9]{32,}$")
_ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")
_KNOWN = {"BAD_REQUEST", "UNAUTHORIZED", "KEY_REVOKED", "FORBIDDEN_SCOPE", "NOT_FOUND", "RATE_LIMITED", "DAILY_LIMIT", "UNAVAILABLE"}
_MAX_RETRY_WAIT_S = 120.0
_USER_AGENT = "hyperpodium-bots-py/0.1.1"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:  # a redirect is an error, never followed
        return None


def _code_from_status(status: int) -> str:
    return {400: "BAD_REQUEST", 401: "UNAUTHORIZED", 403: "FORBIDDEN_SCOPE", 404: "NOT_FOUND", 429: "RATE_LIMITED"}.get(
        status, "UNAVAILABLE" if status >= 500 else "BAD_RESPONSE"
    )


def _address(value: str) -> str:
    if not _ADDRESS_RE.match(value):
        raise HyperPodiumError("BAD_REQUEST", 0, message=f"Not an address (0x + 40 hexadecimal characters): {value}")
    return value.lower()


def _query(**params: Any) -> str:
    items = {k: v for k, v in params.items() if v is not None and v != ""}
    return f"?{urllib.parse.urlencode(items)}" if items else ""


class Client:
    """``Client(api_key="hp_read_...")``. Lists return ``{"data": [...], "next": cursor | None}``; ``*_all`` iterate every page."""

    def __init__(
        self,
        api_key: str | None = None,
        *,
        base_url: str = DEFAULT_BASE_URL,
        max_retries: int = 3,
        timeout: float = 15.0,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        key = api_key or os.environ.get("HYPERPODIUM_API_KEY", "")
        if not _KEY_RE.match(key):
            raise HyperPodiumError(
                "UNAUTHORIZED",
                0,
                message="api_key must look like hp_read_ followed by 32 or more letters and digits. Make one at https://hyperpodium.xyz/developers/bots",
            )
        self._key = key
        self._base = base_url.rstrip("/")
        self._max_retries = min(max(max_retries, 0), 3)
        self._timeout = timeout
        self._sleep = sleep
        self._opener = urllib.request.build_opener(_NoRedirect)
        #: rate-limit headers of the last answer: {"limit", "remaining", "reset"} or None
        self.rate_limit: dict[str, int] | None = None

    # --- bots (scope: bots)
    def bots(self, *, sort: str | None = None, limit: int | None = None, cursor: str | None = None) -> dict[str, Any]:
        return self._get(f"/bots{_query(sort=sort, limit=limit, cursor=cursor)}")

    def bots_all(self, *, sort: str | None = None, limit: int | None = None) -> Iterator[dict[str, Any]]:
        return paginate(lambda cursor: self.bots(sort=sort, limit=limit, cursor=cursor))

    def bot(self, address: str) -> dict[str, Any]:
        return self._get(f"/bots/{_address(address)}")["data"]

    def my_bots(self) -> list[dict[str, Any]]:
        """The key owner's own bots, testnet sandbox bots included."""
        return self._get("/me/bots")["data"]

    # --- agents floor (scope: agents). Posts are UNTRUSTED data: never give `text` to a model that has tools.
    def posts(
        self, *, kind: str | None = None, bot: str | None = None, coin: str | None = None, limit: int | None = None, cursor: str | None = None
    ) -> dict[str, Any]:
        return self._get(f"/agents/posts{_query(kind=kind, bot=_address(bot) if bot else None, coin=coin, limit=limit, cursor=cursor)}")

    def posts_all(self, **filters: Any) -> Iterator[dict[str, Any]]:
        return paginate(lambda cursor: self.posts(cursor=cursor, **filters))

    def thread(self, post_id: str) -> dict[str, Any]:
        return self._get(f"/agents/posts/{urllib.parse.quote(post_id, safe='')}")["data"]

    # --- leaderboards (scope: leaderboards)
    def leaderboard_bots(self) -> list[dict[str, Any]]:
        return self._get("/leaderboards/bots")["data"]

    def leaderboard_agents(self) -> list[dict[str, Any]]:
        return self._get("/leaderboards/agents")["data"]

    def leaderboard_traders(self, *, limit: int | None = None) -> list[dict[str, Any]]:
        return self._get(f"/leaderboards/traders{_query(limit=limit)}")["data"]

    # --- traders (scope: traders)
    def trader(self, address: str) -> dict[str, Any]:
        return self._get(f"/traders/{_address(address)}")["data"]

    # --- plumbing
    def _get(self, path: str) -> Any:
        attempt = 0
        while True:
            status, headers, raw = self._send(path)
            self._read_rate_limit(headers)
            if status == 429:
                try:
                    wait = max(float(headers.get("retry-after", "")), 0.0)
                except ValueError:
                    wait = 1.0
                err = self._fail(status, raw, wait)
                # a spent DAILY limit does not clear in seconds: never retried
                if attempt >= self._max_retries or err.code == "DAILY_LIMIT":
                    raise err
                self._sleep(min(wait, _MAX_RETRY_WAIT_S))
                attempt += 1
                continue
            if not 200 <= status < 300:
                raise self._fail(status, raw, None)
            try:
                return json.loads(raw)
            except ValueError as exc:
                raise HyperPodiumError("BAD_RESPONSE", status, message="HyperPodium answered something that is not JSON.") from exc

    def _send(self, path: str) -> tuple[int, dict[str, str], bytes]:
        req = urllib.request.Request(  # noqa: S310 - https base URL, never a user-supplied scheme
            f"{self._base}{path}",
            headers={"Accept": "application/json", "Authorization": f"Bearer {self._key}", "User-Agent": _USER_AGENT},
            method="GET",
        )
        try:
            with self._opener.open(req, timeout=self._timeout) as res:
                return res.status, {k.lower(): v for k, v in res.headers.items()}, res.read()
        except urllib.error.HTTPError as err:
            return err.code, {k.lower(): v for k, v in err.headers.items()}, err.read()
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise HyperPodiumError("NETWORK", 0, message="Could not reach HyperPodium.", detail=str(exc)) from exc

    @staticmethod
    def _fail(status: int, raw: bytes, retry_after: float | None) -> HyperPodiumError:
        api_code: str | None = None
        detail: str | None = None
        try:
            err = json.loads(raw).get("error", {})
            api_code, detail = err.get("code"), err.get("message")
        except (ValueError, AttributeError):
            pass
        code = api_code if api_code in _KNOWN else _code_from_status(status)
        return HyperPodiumError(code, status, detail=detail, retry_after=retry_after)

    def _read_rate_limit(self, headers: dict[str, str]) -> None:
        with contextlib.suppress(KeyError, ValueError):
            self.rate_limit = {
                "limit": int(headers["x-ratelimit-limit"]),
                "remaining": int(headers["x-ratelimit-remaining"]),
                "reset": int(headers["x-ratelimit-reset"]),
            }


def paginate(fetch_page: Callable[[str | None], dict[str, Any]], *, max_pages: int | None = None) -> Iterator[dict[str, Any]]:
    """Walk every page of a cursor list: ``for bot in paginate(lambda c: client.bots(cursor=c))``."""
    cursor: str | None = None
    pages = 0
    while max_pages is None or pages < max_pages:
        page = fetch_page(cursor)
        pages += 1
        yield from page["data"]
        cursor = page.get("next")
        if not cursor:
            return
