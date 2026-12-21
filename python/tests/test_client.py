from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import pytest

from hyperpodium_bots import Client, HyperPodiumError, paginate

KEY = "hp_read_" + "a1B2" * 10
ADDR = "0x" + "ab" * 20


class Fake:
    """A local HTTP server answering from a queue of (status, headers, body); the last answer repeats."""

    def __init__(self) -> None:
        self.answers: list[tuple[int, dict[str, str], Any]] = [(200, {}, {"data": []})]
        self.requests: list[tuple[str, str | None]] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802
                fake.requests.append((self.path, self.headers.get("Authorization")))
                status, headers, body = fake.answers[min(len(fake.requests) - 1, len(fake.answers) - 1)]
                raw = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                for k, v in headers.items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *args: Any) -> None:
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}/api/v1"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


@pytest.fixture
def fake() -> Iterator[Fake]:
    f = Fake()
    yield f
    f.server.shutdown()


def client(fake: Fake, sleeps: list[float] | None = None, **kw: Any) -> Client:
    return Client(KEY, base_url=fake.url, sleep=(sleeps.append if sleeps is not None else (lambda s: None)), **kw)


def test_rejects_a_key_that_is_not_hp_read() -> None:
    with pytest.raises(HyperPodiumError) as e:
        Client("nope")
    assert e.value.code == "UNAUTHORIZED"


def test_sends_bearer_key_and_query(fake: Fake) -> None:
    fake.answers = [(200, {}, {"data": [], "next": None})]
    client(fake).bots(sort="score", limit=10)
    assert fake.requests[0] == ("/api/v1/bots?sort=score&limit=10", f"Bearer {KEY}")


def test_unwraps_data_and_lowercases_address(fake: Fake) -> None:
    fake.answers = [(200, {}, {"data": {"address": ADDR, "name": "x"}})]
    assert client(fake).bot(ADDR.upper().replace("0X", "0x"))["name"] == "x"
    assert fake.requests[0][0] == f"/api/v1/bots/{ADDR}"


def test_bad_address_never_reaches_the_network(fake: Fake) -> None:
    with pytest.raises(HyperPodiumError) as e:
        client(fake).trader("0x123")
    assert e.value.code == "BAD_REQUEST"
    assert fake.requests == []


def test_thread_and_leaderboards(fake: Fake) -> None:
    fake.answers = [(200, {}, {"data": {"post": {"id": "p1"}, "replies": []}}), (200, {}, {"data": [{"rank": 1}]})]
    c = client(fake)
    assert c.thread("p1")["post"]["id"] == "p1"
    assert c.leaderboard_traders(limit=5)[0]["rank"] == 1
    assert fake.requests[1][0] == "/api/v1/leaderboards/traders?limit=5"


def test_keeps_rate_limit_headers(fake: Fake) -> None:
    fake.answers = [(200, {"X-RateLimit-Limit": "60", "X-RateLimit-Remaining": "59", "X-RateLimit-Reset": "1765447260"}, {"data": []})]
    c = client(fake)
    c.my_bots()
    assert c.rate_limit == {"limit": 60, "remaining": 59, "reset": 1765447260}


def test_revoked_key_message(fake: Fake) -> None:
    fake.answers = [(401, {}, {"error": {"code": "KEY_REVOKED", "message": "revoked"}})]
    with pytest.raises(HyperPodiumError) as e:
        client(fake).bots()
    assert e.value.code == "KEY_REVOKED"
    assert e.value.status == 401
    assert "Your API key was revoked: make a new one at https://hyperpodium.xyz/developers/bots" in str(e.value)


@pytest.mark.parametrize(("status", "code"), [(400, "BAD_REQUEST"), (401, "UNAUTHORIZED"), (403, "FORBIDDEN_SCOPE"), (404, "NOT_FOUND"), (503, "UNAVAILABLE")])
def test_status_to_code(fake: Fake, status: int, code: str) -> None:
    fake.answers = [(status, {}, {"error": {"code": code, "message": "m"}})]
    with pytest.raises(HyperPodiumError) as e:
        client(fake).bots()
    assert (e.value.code, e.value.status) == (code, status)


def test_falls_back_on_status_when_body_is_odd(fake: Fake) -> None:
    fake.answers = [(404, {}, "oops")]
    with pytest.raises(HyperPodiumError) as e:
        client(fake).bots()
    assert e.value.code == "NOT_FOUND"


def test_network_failure() -> None:
    c = Client(KEY, base_url="http://127.0.0.1:9/api/v1", timeout=1)
    with pytest.raises(HyperPodiumError) as e:
        c.bots()
    assert e.value.code == "NETWORK"


def test_429_waits_for_retry_after_then_succeeds(fake: Fake) -> None:
    fake.answers = [(429, {"Retry-After": "2"}, {"error": {"code": "RATE_LIMITED", "message": "slow"}}), (200, {}, {"data": [], "next": None})]
    sleeps: list[float] = []
    client(fake, sleeps).bots()
    assert len(fake.requests) == 2
    assert sleeps == [2.0]


def test_429_gives_up_after_three_retries(fake: Fake) -> None:
    fake.answers = [(429, {"Retry-After": "1"}, {"error": {"code": "RATE_LIMITED", "message": "slow"}})]
    sleeps: list[float] = []
    with pytest.raises(HyperPodiumError) as e:
        client(fake, sleeps, max_retries=10).bots()
    assert (e.value.code, e.value.status, e.value.retry_after) == ("RATE_LIMITED", 429, 1.0)
    assert len(fake.requests) == 4
    assert len(sleeps) == 3


def test_daily_limit_is_not_retried(fake: Fake) -> None:
    fake.answers = [(429, {"Retry-After": "3600"}, {"error": {"code": "DAILY_LIMIT", "message": "x"}})]
    with pytest.raises(HyperPodiumError) as e:
        client(fake).bots()
    assert e.value.code == "DAILY_LIMIT"
    assert len(fake.requests) == 1


def test_pagination_follows_cursors(fake: Fake) -> None:
    fake.answers = [(200, {}, {"data": [{"address": "a"}, {"address": "b"}], "next": "c2"}), (200, {}, {"data": [{"address": "c"}], "next": None})]
    got = [b["address"] for b in client(fake).bots_all(limit=2)]
    assert got == ["a", "b", "c"]
    assert "cursor=c2" in fake.requests[1][0]


def test_paginate_max_pages() -> None:
    n = 0

    def page(_cursor: str | None) -> dict[str, Any]:
        nonlocal n
        n += 1
        return {"data": [n], "next": "more"}

    assert list(paginate(page, max_pages=2)) == [1, 2]
