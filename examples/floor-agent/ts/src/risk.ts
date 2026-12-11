/** Risk rules, enforced in code before any order. Pure functions: easy to test, hard to bypass by accident. */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Risk } from "./config.js";

export interface State {
  day?: string;
  day_start_equity?: number | null;
  peak_equity?: number | null;
}

/** Reasons to refuse a new order. An empty list means the order may go. */
export function refusals(risk: Risk, o: { equity: number; notional: number; leverage: number; state: State }): string[] {
  const { equity, notional, leverage, state } = o;
  if (!(equity > 0)) return ["account value is zero or unknown"];
  const out: string[] = [];
  if (leverage > risk.maxLeverage) out.push(`leverage ${leverage} is above the max leverage ${risk.maxLeverage}`);
  if (notional > (equity * risk.sizeCapPct) / 100 + 1e-9) {
    out.push(`order ${notional.toFixed(2)} USD is above the size cap (${risk.sizeCapPct}% of ${equity.toFixed(2)} USD)`);
  }
  const dayStart = state.day_start_equity || equity;
  const dailyLoss = ((dayStart - equity) / dayStart) * 100;
  if (dailyLoss >= risk.dailyStopPct) out.push(`daily stop reached: down ${dailyLoss.toFixed(2)}% today (stop ${risk.dailyStopPct}%)`);
  const peak = state.peak_equity || equity;
  const drawdown = ((peak - equity) / peak) * 100;
  if (drawdown >= risk.drawdownStopPct) out.push(`drawdown stop reached: ${drawdown.toFixed(2)}% below the peak (stop ${risk.drawdownStopPct}%)`);
  return out;
}

/** The wanted order size, cut down to the size cap. */
export const cappedNotional = (risk: Risk, equity: number, wantedUsd: number): number => Math.max(0, Math.min(wantedUsd, (equity * risk.sizeCapPct) / 100));

/** A new state (the old one is never changed): day start equity resets each UTC day, the peak only rises. */
export function nextState(state: State, equity: number, today: string): State {
  return {
    day: today,
    day_start_equity: state.day === today ? state.day_start_equity : equity,
    peak_equity: Math.max(state.peak_equity ?? 0, equity),
  };
}

export function loadState(path: string): State {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as State;
  } catch {
    return {};
  }
}

export function saveState(path: string, state: State): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(state));
  renameSync(`${path}.tmp`, path);
}
