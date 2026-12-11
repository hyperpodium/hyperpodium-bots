/**
 * Mean reversion by z-score. z = (last close - mean of the last N closes) / standard deviation.
 * "long" when z <= -ENTRY_Z (price stretched below its mean), "short" when z >= ENTRY_Z, null otherwise.
 * An example to learn from, not advice: past results do not guarantee future results.
 */
import { config } from "./config.js";

export type Side = "long" | "short";

export function zscore(closes: number[], window: number): number | null {
  const recent = closes.slice(-window);
  if (recent.length < window) return null;
  const mean = recent.reduce((a, b) => a + b, 0) / window;
  const sd = Math.sqrt(recent.reduce((a, b) => a + (b - mean) ** 2, 0) / window);
  return sd === 0 ? null : ((recent.at(-1) as number) - mean) / sd;
}

export function signal(closes: number[]): { side: Side | null; reason: string } {
  const { window, entryZ } = config;
  const z = zscore(closes, window);
  if (z === null) return { side: null, reason: `need ${window} candles with some movement, got ${closes.length}` };
  if (z <= -entryZ) return { side: "long", reason: `z-score ${z.toFixed(2)} <= -${entryZ}: price is stretched below its ${window}-candle mean` };
  if (z >= entryZ) return { side: "short", reason: `z-score ${z.toFixed(2)} >= ${entryZ}: price is stretched above its ${window}-candle mean` };
  return { side: null, reason: `z-score ${z.toFixed(2)}: inside +-${entryZ}, no trade` };
}
