__NAME__ - HyperPodium example bot: trend (moving-average cross), TypeScript.

DRY RUN BY DEFAULT, on Hyperliquid TESTNET. It reads public testnet candles and prints the order it would place.
It refuses the mainnet host. Needs Node 22.12 or later (the Hyperliquid SDK requires it).

  cp .env.example .env        (npm start loads .env if it exists)
  npm install
  npm start                   dry run
  HP_LIVE=1 npm start         real TESTNET order (needs HL_AGENT_PRIVATE_KEY and HL_ACCOUNT_ADDRESS in .env)

Secrets: only in your environment (.env is git-ignored). Use an API-wallet (agent) key, never your main key.

Risk rules (src/config.ts, enforced in src/risk.ts before ANY order): max leverage, size cap (% of account), daily stop %, drawdown stop %.
Declare the same values, or tighter ones, when you list the bot at https://hyperpodium.xyz/bots/developers.
To see it in the HyperPodium sandbox, declare a test bot on chain 998 from that page.

This is an example to learn from, not advice. Past results do not guarantee future results.
HyperPodium is an independent app built on Hyperliquid. It is not run by or affiliated with Hyperliquid.
