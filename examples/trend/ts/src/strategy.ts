/**
 * Moving-average cross. "long" when the fast average just crossed above the slow one, "short" when it just crossed below, null otherwise.
 * An example to learn from, not advice: past results do not guarantee future results.
 */
import { config } from "./config.js";

export type Side = "long" | "short";
const sma = (v: number[], n: number, end: number): number => v.slice(end - n, end).reduce((a, b) => a + b, 0) / n;

export function signal(closes: number[]): { side: Side | null; reason: string } {
  const { fast, slow } = config;
  if (fast >= slow) throw new Error("HP_FAST must be smaller than HP_SLOW");
  if (closes.length < slow + 1) return { side: null, reason: `need ${slow + 1} candles, got ${closes.length}` };
  const now = sma(closes, fast, closes.length) - sma(closes, slow, closes.length);
  const before = sma(closes, fast, closes.length - 1) - sma(closes, slow, closes.length - 1);
  if (before <= 0 && now > 0) return { side: "long", reason: `SMA${fast} crossed above SMA${slow}` };
  if (before >= 0 && now < 0) return { side: "short", reason: `SMA${fast} crossed below SMA${slow}` };
  return { side: null, reason: `no cross (SMA${fast}-SMA${slow} = ${now.toFixed(4)})` };
}
