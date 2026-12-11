/** Hyperliquid TESTNET access: public reads over HTTP (fetch), orders through @nktkas/hyperliquid (live mode only). */
import { config } from "./config.js";

const INTERVAL_MS: Record<string, number> = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 };

export function assertTestnet(): void {
  if (config.apiUrl.includes("api.hyperliquid.xyz")) {
    throw new Error("This template is for Hyperliquid TESTNET only. Set HL_API_URL to https://api.hyperliquid-testnet.xyz");
  }
}

export async function info<T>(body: object): Promise<T> {
  const res = await fetch(`${config.apiUrl}/info`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Hyperliquid info answered ${res.status}`);
  return (await res.json()) as T;
}

interface Candle { t: number; c: string }
/** Closing prices, oldest first (public candleSnapshot). */
export async function closes(coin: string, interval: string, count: number): Promise<number[]> {
  const step = INTERVAL_MS[interval];
  if (!step) throw new Error(`HP_INTERVAL must be one of ${Object.keys(INTERVAL_MS).join(", ")}`);
  const end = Date.now();
  const rows = await info<Candle[]>({ type: "candleSnapshot", req: { coin, interval, startTime: end - step * (count + 2), endTime: end } });
  return rows.sort((a, b) => a.t - b.t).map((r) => Number(r.c));
}

export interface AssetInfo { index: number; szDecimals: number }
export async function assetInfo(coin: string): Promise<AssetInfo> {
  const meta = await info<{ universe: Array<{ name: string; szDecimals: number }> }>({ type: "meta" });
  const index = meta.universe.findIndex((a) => a.name === coin);
  if (index < 0) throw new Error(`${coin} is not a market on this network`);
  return { index, szDecimals: meta.universe[index]!.szDecimals };
}

interface ClearinghouseState { marginSummary: { accountValue: string }; assetPositions: Array<{ position: { coin: string; szi: string } }> }
export const accountState = (address: string): Promise<ClearinghouseState> => info({ type: "clearinghouseState", user: address });
export async function equityUsd(address: string): Promise<number> {
  return Number((await accountState(address)).marginSummary.accountValue);
}
/** Signed size of the open position in `coin` (positive = long), 0 when flat. */
export async function positionSize(address: string, coin: string): Promise<number> {
  const p = (await accountState(address)).assetPositions.find((x) => x.position.coin === coin);
  return p ? Number(p.position.szi) : 0;
}

/** Trade id of the newest ENTRY fill (direction starting with "Open") of `coin` since `sinceMs`, or null. */
export async function latestEntryFillTid(address: string, coin: string, sinceMs: number): Promise<number | null> {
  const fills = await info<Array<{ coin: string; dir?: string; time: number; tid: number }>>({ type: "userFillsByTime", user: address, startTime: sinceMs });
  const entries = fills.filter((f) => f.coin === coin && (f.dir ?? "").startsWith("Open")).sort((a, b) => b.time - a.time);
  return entries[0]?.tid ?? null;
}

/** Hyperliquid prices: at most 5 significant figures and at most (6 - szDecimals) decimals. */
export const fmtPrice = (px: number, szDecimals: number): string => String(Number(Number(px.toPrecision(5)).toFixed(Math.max(0, 6 - szDecimals))));

async function exchange() {
  const key = process.env.HL_AGENT_PRIVATE_KEY ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(key) || !config.accountAddress) {
    throw new Error("HP_LIVE=1 needs HL_AGENT_PRIVATE_KEY (an API-wallet key, 0x + 64 hex) and HL_ACCOUNT_ADDRESS in the environment");
  }
  const { ExchangeClient, HttpTransport } = await import("@nktkas/hyperliquid");
  const { privateKeyToAccount } = await import("viem/accounts");
  return new ExchangeClient({ transport: new HttpTransport({ isTestnet: true }), wallet: privateKeyToAccount(key as `0x${string}`) });
}

/** LIVE: an IOC order priced 1% through the last price (market-style) on TESTNET. Returns the filled status. */
export async function placeOrder(a: AssetInfo, o: { isBuy: boolean; size: number; refPrice: number; reduceOnly?: boolean; leverage: number }): Promise<{ oid: number; totalSz: string; avgPx: string }> {
  const ex = await exchange();
  if (!o.reduceOnly) await ex.updateLeverage({ asset: a.index, isCross: true, leverage: o.leverage });
  const limit = o.refPrice * (o.isBuy ? 1.01 : 0.99);
  const res = await ex.order({ orders: [{ a: a.index, b: o.isBuy, p: fmtPrice(limit, a.szDecimals), s: String(o.size), r: o.reduceOnly ?? false, t: { limit: { tif: "Ioc" } } }], grouping: "na" });
  const status = res.response.data.statuses[0];
  if (!status || typeof status === "string" || "error" in status) throw new Error(`Hyperliquid refused the order: ${JSON.stringify(status)}`);
  if (!("filled" in status)) throw new Error(`The order did not fill (IOC): ${JSON.stringify(status)}`);
  return status.filled;
}
