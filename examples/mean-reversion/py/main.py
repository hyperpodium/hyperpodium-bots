"""One run of the bot: read testnet candles, ask the strategy, apply the risk rules, then print the order (dry run, the default)
or place it on Hyperliquid TESTNET (HP_LIVE=1). Run it from cron or a loop; each run is independent."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import config
import hl
import risk
import strategy


def run() -> int:
    hl.assert_testnet()
    closes = hl.closes(config.COIN, config.INTERVAL, config.CANDLES)
    if not closes:
        print(f"No candles for {config.COIN} {config.INTERVAL}: nothing to do.")
        return 1
    price = closes[-1]
    side, reason = strategy.signal(closes)
    print(f"{config.COIN} {config.INTERVAL} last close {price}: {reason}")

    live_account = config.LIVE and config.ACCOUNT_ADDRESS
    equity = hl.equity_usd(config.ACCOUNT_ADDRESS) if live_account else config.SIMULATED_EQUITY_USD
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    # The rules judge this run against the day start and the peak of EARLIER runs; only then is the state updated.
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
        print("Set HP_LIVE=1 to place it on testnet.")
        return 0

    held = hl.position_size(config.ACCOUNT_ADDRESS, config.COIN)
    if (held > 0) == (side == "long") and held != 0:
        print(f"Already {side} {held}: not adding to it.")
        return 0
    if held != 0:
        hl.close_position(config.COIN)
    status = hl.place_market_order(config.COIN, side == "long", size, config.LEVERAGE)
    print("PLACED on testnet:", json.dumps({**plan, "filled": status.get("filled")}))
    return 0


if __name__ == "__main__":
    raise SystemExit(run())
