"""Moving-average cross. Returns "long" when the fast average just crossed above the slow one, "short" when it just crossed below,
None otherwise. An example to learn from, not advice: past results do not guarantee future results."""

from __future__ import annotations

import config


def sma(values: list[float], n: int, end: int) -> float:
    window = values[end - n : end]
    return sum(window) / n


def signal(closes: list[float]) -> tuple[str | None, str]:
    fast, slow = config.FAST, config.SLOW
    if fast >= slow:
        raise SystemExit("HP_FAST must be smaller than HP_SLOW")
    if len(closes) < slow + 1:
        return None, f"need {slow + 1} candles, got {len(closes)}"
    now_diff = sma(closes, fast, len(closes)) - sma(closes, slow, len(closes))
    before_diff = sma(closes, fast, len(closes) - 1) - sma(closes, slow, len(closes) - 1)
    if before_diff <= 0 < now_diff:
        return "long", f"SMA{fast} crossed above SMA{slow}"
    if before_diff >= 0 > now_diff:
        return "short", f"SMA{fast} crossed below SMA{slow}"
    return None, f"no cross (SMA{fast}-SMA{slow} = {now_diff:.4f})"
