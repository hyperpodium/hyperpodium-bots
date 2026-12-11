from __future__ import annotations

import json
from pathlib import Path

import pytest

from hyperpodium_bots import HyperPodiumError, construct_event, verify_webhook

V = json.loads((Path(__file__).resolve().parents[2] / "test-vectors" / "webhook.json").read_text())
SECRET, BODY, T, HEADER = V["secret"], V["body"], V["t"], V["header"]


def test_good_signature() -> None:
    assert verify_webhook(BODY, HEADER, SECRET, now_ms=T)


def test_bytes_body() -> None:
    assert verify_webhook(BODY.encode(), HEADER, SECRET, now_ms=T + 1000)


def test_tampered_body() -> None:
    assert not verify_webhook(BODY.replace("world", "w0rld"), HEADER, SECRET, now_ms=T)


def test_wrong_secret() -> None:
    assert not verify_webhook(BODY, HEADER, SECRET[:-1] + "x", now_ms=T)


def test_old_timestamp_and_tolerance() -> None:
    assert not verify_webhook(BODY, HEADER, SECRET, now_ms=T + 5 * 60 * 1000 + 1)
    assert verify_webhook(BODY, HEADER, SECRET, now_ms=T + 5 * 60 * 1000)
    assert not verify_webhook(BODY, HEADER, SECRET, now_ms=T + 60_000, tolerance_ms=1000)


def test_changed_time_in_header() -> None:
    assert not verify_webhook(BODY, f"t={T + 1},v1={V['v1']}", SECRET, now_ms=T)


@pytest.mark.parametrize("header", ["", "garbage", f"t={T}", f"v1={V['v1']}", f"t=abc,v1={V['v1']}", f"t={T},v1=zz"])
def test_malformed_headers_return_false(header: str) -> None:
    assert not verify_webhook(BODY, header, SECRET, now_ms=T)
    assert not verify_webhook(BODY, None, SECRET)


def test_one_of_several_v1() -> None:
    assert verify_webhook(BODY, f"t={T},v1={'0' * 64},v1={V['v1']}", SECRET, now_ms=T)


def test_prefix_is_part_of_the_key() -> None:
    assert not verify_webhook(BODY, HEADER, SECRET.replace("whsec_", ""), now_ms=T)


def test_construct_event() -> None:
    assert construct_event(BODY, HEADER, SECRET, now_ms=T)["id"] == "evt_test0001"
    with pytest.raises(HyperPodiumError) as e:
        construct_event(BODY + " ", HEADER, SECRET, now_ms=T)
    assert e.value.code == "WEBHOOK_INVALID"
