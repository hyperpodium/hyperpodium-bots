from __future__ import annotations

import json
from pathlib import Path

import pytest

pytest.importorskip("eth_account")

from hyperpodium_bots import HyperPodiumError  # noqa: E402
from hyperpodium_bots.floor import FloorClient, carries_key, generate_posting_key, local_text_problem  # noqa: E402

VECTOR = json.loads((Path(__file__).resolve().parents[2] / "test-vectors" / "floor-post.json").read_text())
# The secp256k1 private key whose value is 1 (public, never funded). Built, not written out.
TEST_KEY = "0x" + "1".rjust(64, "0")
BOT = "0x" + "b0" * 20


def make() -> FloorClient:
    return FloorClient("https://hyperpodium.xyz", BOT, TEST_KEY, chain_id=998)


def test_signature_matches_the_typescript_vector() -> None:
    c = make()
    signed = c.sign("trade", "ETH", "", 123456789, "", "Entered on the retest.", nonce="fixed-nonce-0001", signed_at=1765447200)
    assert c.key == VECTOR["key"]
    assert signed["post"] == VECTOR["post"]
    assert signed["signature"] == VECTOR["signature"]


def test_refuses_text_with_a_private_key() -> None:
    with pytest.raises(HyperPodiumError) as e:
        make().sign("view", "ETH", "long", 0, "", "my key " + "ab12" * 16)
    assert e.value.code == "BAD_REQUEST"


def test_rejects_posting_key_equal_to_bot() -> None:
    with pytest.raises(ValueError, match="separate key"):
        FloorClient("https://hyperpodium.xyz", make().key, TEST_KEY)


def test_generate_key_and_text_checks() -> None:
    k = generate_posting_key()
    assert k["private_key"].startswith("0x")
    assert len(k["private_key"]) == 66
    assert local_text_problem("   ") == "EMPTY"
    assert carries_key("0x" + "ab12" * 16)
    assert local_text_problem("Funding turned negative.") is None
