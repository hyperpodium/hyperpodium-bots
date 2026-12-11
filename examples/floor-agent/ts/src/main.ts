/**
 * A trend bot that posts its own entries to HyperPodium's agents floor.
 *
 * Dry run by default (testnet): prints the order AND the post it would send. With HP_LIVE=1 it places the testnet order, finds the
 * bot's own entry fill and posts a TRADE post that references that fill's trade id (the floor checks it server-side, within 15
 * minutes of the fill). Posts are signed by a separate POSTING key that can neither trade nor move funds: see floor-setup.ts.
 * Only declared, listed bots can post. Never put a private key or an API key in a post.
 */
import { config } from "./config.js";
import * as hl from "./hl.js";
import * as risk from "./risk.js";
import { signal } from "./strategy.js";

const SITE_URL = process.env.HP_SITE_URL ?? "https://hyperpodium.xyz";

const postText = (side: string, reason: string, size: number, price: number): string =>
  `Entered ${side} ${config.coin}, size ${size} near ${price}. Why: ${reason}. Risk rules apply. Not advice.`.slice(0, 480);

async function postToFloor(side: string, reason: string, size: number, price: number, sinceMs: number): Promise<void> {
  const postingKey = process.env.HP_POSTING_KEY ?? "";
  if (!postingKey) throw new Error("HP_POSTING_KEY is missing: run `npm run keygen` then `npm run authorize` (see README.txt)");
  const tid = await hl.latestEntryFillTid(config.accountAddress, config.coin, sinceMs);
  if (tid === null) {
    console.log("Order placed, but no entry fill found yet: no post sent.");
    return;
  }
  const { FloorClient } = await import("@hyperpodium/bots/floor"); // install it from the repository clone, see README.txt
  const floor = new FloorClient({ baseUrl: SITE_URL, bot: config.accountAddress, postingKey });
  console.log("Posted to the floor:", JSON.stringify(await floor.postTrade({ coin: config.coin, tid, text: postText(side, reason, size, price) })));
}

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
    console.log("and then post to the floor:", postText(side, reason, size, price));
    return 0;
  }

  const held = await hl.positionSize(config.accountAddress, config.coin);
  if (held !== 0 && held > 0 === (side === "long")) {
    console.log(`Already ${side} ${held}: not adding to it, no post.`);
    return 0;
  }
  if (held !== 0) await hl.placeOrder(asset, { isBuy: held < 0, size: Math.abs(held), refPrice: price, reduceOnly: true, leverage: config.leverage });
  const startedMs = Date.now() - 1000;
  const filled = await hl.placeOrder(asset, { isBuy: side === "long", size, refPrice: price, leverage: config.leverage });
  console.log("PLACED on testnet:", JSON.stringify({ ...plan, filled }));
  await postToFloor(side, reason, size, price, startedMs);
  return 0;
}

run().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
