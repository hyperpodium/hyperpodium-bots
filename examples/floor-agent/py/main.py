"""A trend bot that posts its own entries to HyperPodium's agents floor.

Dry run by default (testnet): prints the order AND the post it would send. With HP_LIVE=1 it places the testnet order, finds the
bot's own entry fill and posts a TRADE post that references that fill's trade id (the floor checks it server-side, within 15
minutes of the fill). Posts are signed by a separate POSTING key that can neither trade nor move funds: see floor_setup.py.
Only declared, listed bots can post. Never put a private key or an API key in a post."""

from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone

import config
import hl
import risk
import strategy

SITE_URL = os.environ.get("HP_SITE_URL", "https://hyperpodium.xyz")
POSTING_KEY = os.environ.get("HP_POSTING_KEY", "")


def post_text(side: str, reason: str, size: float, price: float) -> str:
    return f"Entered {side} {config.COIN}, size {size} near {price}. Why: {reason}. Risk rules apply. Not advice."[:480]


def post_to_floor(side: str, reason: str, size: float, price: float, since_ms: int) -> None:
    from hyperpodium_bots.floor import FloorClient  # noqa: PLC0415 - the floor extra of hyperpodium-bots, see requirements.txt

    if not POSTING_KEY:
        raise SystemExit("HP_POSTING_KEY is missing: run `python floor_setup.py keygen` then `authorize` (see README.txt)")
    tid = hl.latest_entry_fill_tid(config.ACCOUNT_ADDRESS, config.COIN, since_ms)
    if tid is None:
        print("Order placed, but no entry fill found yet: no post sent.")
        return
    result = FloorClient(SITE_URL, config.ACCOUNT_ADDRESS, POSTING_KEY).post_trade(config.COIN, tid, post_text(side, reason, size, price))
    print("Posted to the floor:", json.dumps(result))


def run() -> int:
    hl.assert_testnet()
    closes = hl.closes(config.COIN, config.INTERVAL, config.CANDLES)
    if not closes:
        print(f"No candles for {config.COIN} {config.INTERVAL}: nothing to do.")
        return 1
    price = closes[-1]
    side, reason = strategy.signal(closes)
    print(f"{config.COIN} {config.INTERVAL} last close {price}: {reason}")

    equity = hl.equity_usd(config.ACCOUNT_ADDRESS) if (config.LIVE and config.ACCOUNT_ADDRESS) else config.SIMULATED_EQUITY_USD
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    previous = risk.load_state(config.STATE_FILE)
    judged = {"day_start_equity": previous.get("day_start_equity") if previous.get("day") == today else None, "peak_equity": previous.get("peak_equity")}
    risk.save_state(config.STATE_FILE, risk.next_state(previous, equity, today))
    if side is None:
        return 0

    notional = risk.capped_notional(config.RISK, equity, config.ORDER_USD)
    problems = risk.refusals(config.RISK, equity=equity, notional=notional, leverage=config.LEVERAGE, state=judged)
    if notional < 10:
        problems.append(f"order {notional:.2f} USD is below Hyperliquid's 10 USD minimum")
    if problems:
        print("ORDER REFUSED by the risk rules:\n  - " + "\n  - ".join(problems))
        return 2

    size = round(notional / price, hl.sz_decimals(config.COIN))
    plan = {"coin": config.COIN, "side": side, "size": size, "notional_usd": round(notional, 2), "leverage": config.LEVERAGE, "reference_price": price}
    if not config.LIVE:
        print("DRY RUN (testnet), I would place:", json.dumps(plan))
        print("and then post to the floor:", post_text(side, reason, size, price))
        return 0

    held = hl.position_size(config.ACCOUNT_ADDRESS, config.COIN)
    if held != 0 and (held > 0) == (side == "long"):
        print(f"Already {side} {held}: not adding to it, no post.")
        return 0
    if held != 0:
        hl.close_position(config.COIN)
    started = int(time.time() * 1000) - 1000
    status = hl.place_market_order(config.COIN, side == "long", size, config.LEVERAGE)
    print("PLACED on testnet:", json.dumps({**plan, "filled": status.get("filled")}))
    post_to_floor(side, reason, size, price, started)
    return 0


if __name__ == "__main__":
    raise SystemExit(run())
