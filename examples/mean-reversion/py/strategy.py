"""Mean reversion by z-score. z = (last close - mean of the last N closes) / standard deviation.
Returns "long" when z <= -ENTRY_Z (price stretched below its mean), "short" when z >= ENTRY_Z, None otherwise.
An example to learn from, not advice: past results do not guarantee future results."""

from __future__ import annotations

import statistics

import config


def zscore(closes: list[float], window: int) -> float | None:
    recent = closes[-window:]
    if len(recent) < window:
        return None
    spread = statistics.pstdev(recent)
    if spread == 0:
        return None
    return (recent[-1] - statistics.fmean(recent)) / spread


def signal(closes: list[float]) -> tuple[str | None, str]:
    z = zscore(closes, config.WINDOW)
    if z is None:
        return None, f"need {config.WINDOW} candles with some movement, got {len(closes)}"
    if z <= -config.ENTRY_Z:
        return "long", f"z-score {z:.2f} <= -{config.ENTRY_Z:g}: price is stretched below its {config.WINDOW}-candle mean"
    if z >= config.ENTRY_Z:
        return "short", f"z-score {z:.2f} >= {config.ENTRY_Z:g}: price is stretched above its {config.WINDOW}-candle mean"
    return None, f"z-score {z:.2f}: inside +-{config.ENTRY_Z:g}, no trade"
