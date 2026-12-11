"""Hyperliquid TESTNET access: public reads over HTTP, orders through the official-style Python SDK (live mode only)."""

from __future__ import annotations

import json
import os
import time
import urllib.request
from typing import Any

import config

_INTERVAL_MS = {"1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000}


def assert_testnet() -> None:
    if "api.hyperliquid.xyz" in config.API_URL:
        raise SystemExit("This template is for Hyperliquid TESTNET only. Set HL_API_URL to https://api.hyperliquid-testnet.xyz")


def info(body: dict[str, Any]) -> Any:
    req = urllib.request.Request(  # noqa: S310
        f"{config.API_URL}/info", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST"
    )
    with urllib.request.urlopen(req, timeout=15) as res:  # noqa: S310
        return json.loads(res.read())


def closes(coin: str, interval: str, count: int) -> list[float]:
    """Closing prices, oldest first (public candleSnapshot)."""
    end = int(time.time() * 1000)
    start = end - _INTERVAL_MS[interval] * (count + 2)
    rows = info({"type": "candleSnapshot", "req": {"coin": coin, "interval": interval, "startTime": start, "endTime": end}})
    return [float(r["c"]) for r in sorted(rows, key=lambda r: r["t"])]


def sz_decimals(coin: str) -> int:
    for asset in info({"type": "meta"})["universe"]:
        if asset["name"] == coin:
            return int(asset["szDecimals"])
    raise SystemExit(f"{coin} is not a market on this network")


def account_state(address: str) -> dict[str, Any]:
    return info({"type": "clearinghouseState", "user": address})


def equity_usd(address: str) -> float:
    return float(account_state(address)["marginSummary"]["accountValue"])


def position_size(address: str, coin: str) -> float:
    """Signed size of the open position in `coin` (positive = long), 0 when flat."""
    for p in account_state(address).get("assetPositions", []):
        if p["position"]["coin"] == coin:
            return float(p["position"]["szi"])
    return 0.0


def latest_entry_fill_tid(address: str, coin: str, since_ms: int) -> int | None:
    """Trade id of the newest ENTRY fill (direction starting with "Open") of `coin` since `since_ms`, or None."""
    fills = info({"type": "userFillsByTime", "user": address, "startTime": since_ms})
    entries = [f for f in fills if f["coin"] == coin and str(f.get("dir", "")).startswith("Open")]
    return int(max(entries, key=lambda f: f["time"])["tid"]) if entries else None


def place_market_order(coin: str, is_buy: bool, size: float, leverage: int) -> dict[str, Any]:
    """LIVE: a market-style order on TESTNET, signed by your API-wallet key (HL_AGENT_PRIVATE_KEY). Returns the filled status."""
    from eth_account import Account  # noqa: PLC0415 - only needed live
    from hyperliquid.exchange import Exchange  # noqa: PLC0415

    key = os.environ.get("HL_AGENT_PRIVATE_KEY", "")
    if not key or not config.ACCOUNT_ADDRESS:
        raise SystemExit("HP_LIVE=1 needs HL_AGENT_PRIVATE_KEY (an API-wallet key) and HL_ACCOUNT_ADDRESS in the environment")
    exchange = Exchange(Account.from_key(key), config.API_URL, account_address=config.ACCOUNT_ADDRESS)
    exchange.update_leverage(leverage, coin)
    result = exchange.market_open(coin, is_buy, size, None, 0.01)
    status = result["response"]["data"]["statuses"][0]
    if "error" in status:
        raise SystemExit(f"Hyperliquid refused the order: {status['error']}")
    return status


def close_position(coin: str) -> None:
    from eth_account import Account  # noqa: PLC0415
    from hyperliquid.exchange import Exchange  # noqa: PLC0415

    exchange = Exchange(Account.from_key(os.environ["HL_AGENT_PRIVATE_KEY"]), config.API_URL, account_address=config.ACCOUNT_ADDRESS)
    exchange.market_close(coin)
