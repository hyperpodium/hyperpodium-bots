"""Settings of the bot. Everything can be overridden by environment variables (see .env.example). Names only, no secrets here."""

from __future__ import annotations

import os
from dataclasses import dataclass

# Hyperliquid TESTNET. This template refuses the mainnet host.
API_URL = os.environ.get("HL_API_URL", "https://api.hyperliquid-testnet.xyz").rstrip("/")

COIN = os.environ.get("HP_COIN", "ETH")
INTERVAL = os.environ.get("HP_INTERVAL", "1h")  # 1m 5m 15m 1h 4h 1d
CANDLES = int(os.environ.get("HP_CANDLES", "120"))
ORDER_USD = float(os.environ.get("HP_ORDER_USD", "20"))  # wanted size of one order, before the risk rules cut it
LEVERAGE = int(os.environ.get("HP_LEVERAGE", "2"))

# Dry run unless HP_LIVE=1 (then real TESTNET orders, signed with YOUR API-wallet key from the environment).
LIVE = os.environ.get("HP_LIVE") == "1"
ACCOUNT_ADDRESS = os.environ.get("HL_ACCOUNT_ADDRESS", "")
# In a dry run without an account address, the account is simulated with this value.
SIMULATED_EQUITY_USD = float(os.environ.get("HP_ACCOUNT_USD", "1000"))
STATE_FILE = os.environ.get("HP_STATE_FILE", "state.json")


@dataclass(frozen=True)
class Risk:
    """The same four numbers a listing declares on HyperPodium (Bots > List a bot). Enforced in risk.py before ANY order.
    Declare these exact values, or tighter ones, in your listing: HyperPodium shows them next to your results."""

    max_leverage: float = float(os.environ.get("HP_MAX_LEVERAGE", "3"))
    size_cap_pct: float = float(os.environ.get("HP_SIZE_CAP_PCT", "10"))  # one order's notional, in % of the account value
    daily_stop_pct: float = float(os.environ.get("HP_DAILY_STOP_PCT", "5"))  # no new order after losing this much since the UTC day began
    drawdown_stop_pct: float = float(os.environ.get("HP_DRAWDOWN_STOP_PCT", "15"))  # no new order after falling this far from the peak


RISK = Risk()

# Strategy parameters (z-score mean reversion)
WINDOW = int(os.environ.get("HP_WINDOW", "48"))
ENTRY_Z = float(os.environ.get("HP_ENTRY_Z", "2.0"))
