"""Risk rules, enforced in code before any order. Pure functions: easy to test, hard to bypass by accident."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from config import Risk


def refusals(risk: Risk, *, equity: float, notional: float, leverage: float, state: dict[str, Any]) -> list[str]:
    """Reasons to refuse a new order. An empty list means the order may go."""
    out: list[str] = []
    if equity <= 0:
        return ["account value is zero or unknown"]
    if leverage > risk.max_leverage:
        out.append(f"leverage {leverage:g} is above the max leverage {risk.max_leverage:g}")
    if notional > equity * risk.size_cap_pct / 100 + 1e-9:
        out.append(f"order {notional:.2f} USD is above the size cap ({risk.size_cap_pct:g}% of {equity:.2f} USD)")
    day_start = state.get("day_start_equity") or equity
    daily_loss = (day_start - equity) / day_start * 100
    if daily_loss >= risk.daily_stop_pct:
        out.append(f"daily stop reached: down {daily_loss:.2f}% today (stop {risk.daily_stop_pct:g}%)")
    peak = state.get("peak_equity") or equity
    drawdown = (peak - equity) / peak * 100
    if drawdown >= risk.drawdown_stop_pct:
        out.append(f"drawdown stop reached: {drawdown:.2f}% below the peak (stop {risk.drawdown_stop_pct:g}%)")
    return out


def capped_notional(risk: Risk, equity: float, wanted_usd: float) -> float:
    """The wanted order size, cut down to the size cap."""
    return max(0.0, min(wanted_usd, equity * risk.size_cap_pct / 100))


def next_state(state: dict[str, Any], equity: float, today: str) -> dict[str, Any]:
    """A new state (the old one is never changed): day start equity resets each UTC day, the peak only rises."""
    day_start = state.get("day_start_equity") if state.get("day") == today else equity
    peak = max(float(state.get("peak_equity") or 0), equity)
    return {"day": today, "day_start_equity": day_start, "peak_equity": peak}


def load_state(path: str) -> dict[str, Any]:
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return {}


def save_state(path: str, state: dict[str, Any]) -> None:
    tmp = f"{path}.tmp"
    Path(tmp).write_text(json.dumps(state))
    os.replace(tmp, path)
