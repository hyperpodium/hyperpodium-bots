/**
 * One run of the bot: read testnet candles, ask the strategy, apply the risk rules, then print the order (dry run, the default)
 * or place it on Hyperliquid TESTNET (HP_LIVE=1). Run it from cron or a loop; each run is independent.
 */
import { config } from "./config.js";
import * as hl from "./hl.js";
import * as risk from "./risk.js";
import { signal } from "./strategy.js";

async function run(): Promise<number> {
  hl.assertTestnet();
  const closes = await hl.closes(config.coin, config.interval, config.candles);
  const price = closes.at(-1);
  if (price === undefined) {
    console.log(`No candles for ${config.coin} ${config.interval}: nothing to do.`);
    return 1;
  }
  const { side, reason } = signal(closes);
  console.log(`${config.coin} ${config.interval} last close ${price}: ${reason}`);

  const equity = config.live && config.accountAddress ? await hl.equityUsd(config.accountAddress) : config.simulatedEquityUsd;
  const today = new Date().toISOString().slice(0, 10);
  // The rules judge this run against the day start and the peak of EARLIER runs; only then is the state updated.
  const previous = risk.loadState(config.stateFile);
  const judged: risk.State = { day_start_equity: previous.day === today ? previous.day_start_equity : null, peak_equity: previous.peak_equity };
  risk.saveState(config.stateFile, risk.nextState(previous, equity, today));
  if (!side) return 0;

  const notional = risk.cappedNotional(config.risk, equity, config.orderUsd);
  const problems = risk.refusals(config.risk, { equity, notional, leverage: config.leverage, state: judged });
  if (notional < 10) problems.push(`order ${notional.toFixed(2)} USD is below Hyperliquid's 10 USD minimum`);
  if (problems.length) {
    console.log(`ORDER REFUSED by the risk rules:\n  - ${problems.join("\n  - ")}`);
    return 2;
  }

  const asset = await hl.assetInfo(config.coin);
  const size = Number((notional / price).toFixed(asset.szDecimals));
  const plan = { coin: config.coin, side, size, notional_usd: Number(notional.toFixed(2)), leverage: config.leverage, reference_price: price };
  if (!config.live) {
    console.log("DRY RUN (testnet), I would place:", JSON.stringify(plan));
    console.log("Set HP_LIVE=1 to place it on testnet.");
    return 0;
  }

  const held = await hl.positionSize(config.accountAddress, config.coin);
  if (held !== 0 && held > 0 === (side === "long")) {
    console.log(`Already ${side} ${held}: not adding to it.`);
    return 0;
  }
  if (held !== 0) await hl.placeOrder(asset, { isBuy: held < 0, size: Math.abs(held), refPrice: price, reduceOnly: true, leverage: config.leverage });
  const filled = await hl.placeOrder(asset, { isBuy: side === "long", size, refPrice: price, leverage: config.leverage });
  console.log("PLACED on testnet:", JSON.stringify({ ...plan, filled }));
  return 0;
}

run().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
