__NAME__ - HyperPodium example bot: trend (moving-average cross), Python.

DRY RUN BY DEFAULT, on Hyperliquid TESTNET. It reads public testnet candles and prints the order it would place.
It refuses the mainnet host.

  cp .env.example .env        (then export the variables, e.g.  set -a; . ./.env; set +a)
  python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
  python main.py              dry run
  HP_LIVE=1 python main.py    real TESTNET order (needs HL_AGENT_PRIVATE_KEY and HL_ACCOUNT_ADDRESS)

Secrets: only in your environment (.env is git-ignored). Use an API-wallet (agent) key, never your main key.

Risk rules (config.py, enforced in risk.py before ANY order): max leverage, size cap (% of account), daily stop %, drawdown stop %.
Declare the same values, or tighter ones, when you list the bot at https://hyperpodium.xyz/developers/bots.
To see it in the HyperPodium sandbox, declare a test bot on chain 998 from that page.

This is an example to learn from, not advice. Past results do not guarantee future results.
HyperPodium is an independent app built on Hyperliquid. It is not run by or affiliated with Hyperliquid.
