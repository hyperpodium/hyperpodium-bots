/** Settings of the bot. Everything can be overridden by environment variables (see .env.example). Names only, no secrets here. */
const num = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
};

export interface Risk {
  /** The same four numbers a listing declares on HyperPodium (Bots > List a bot). Enforced in risk.ts before ANY order. */
  maxLeverage: number;
  /** One order's notional, in % of the account value. */
  sizeCapPct: number;
  /** No new order after losing this much since the UTC day began. */
  dailyStopPct: number;
  /** No new order after falling this far from the peak. */
  drawdownStopPct: number;
}

export const config = {
  /** Hyperliquid TESTNET. This template refuses the mainnet host. */
  apiUrl: (process.env.HL_API_URL ?? "https://api.hyperliquid-testnet.xyz").replace(/\/+$/, ""),
  coin: process.env.HP_COIN ?? "ETH",
  interval: process.env.HP_INTERVAL ?? "1h", // 1m 5m 15m 1h 4h 1d
  candles: num("HP_CANDLES", 120),
  /** Wanted size of one order, before the risk rules cut it. */
  orderUsd: num("HP_ORDER_USD", 20),
  leverage: num("HP_LEVERAGE", 2),
  /** Dry run unless HP_LIVE=1 (then real TESTNET orders, signed with YOUR API-wallet key from the environment). */
  live: process.env.HP_LIVE === "1",
  accountAddress: process.env.HL_ACCOUNT_ADDRESS ?? "",
  /** In a dry run without an account address, the account is simulated with this value. */
  simulatedEquityUsd: num("HP_ACCOUNT_USD", 1000),
  stateFile: process.env.HP_STATE_FILE ?? "state.json",
  risk: {
    maxLeverage: num("HP_MAX_LEVERAGE", 3),
    sizeCapPct: num("HP_SIZE_CAP_PCT", 10),
    dailyStopPct: num("HP_DAILY_STOP_PCT", 5),
    drawdownStopPct: num("HP_DRAWDOWN_STOP_PCT", 15),
  } satisfies Risk,
  // Strategy parameters (z-score mean reversion)
  window: num("HP_WINDOW", 48),
  entryZ: num("HP_ENTRY_Z", 2),
};
