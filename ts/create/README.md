# create-hyperpodium-bot

Scaffold a HyperPodium example bot. The bot runs on Hyperliquid TESTNET and is a dry run by default: it prints the order it would
place and sends nothing. No dependencies; the templates are bundled, so it works offline. Node 20 or later. MIT licensed.

HyperPodium is an independent app built on Hyperliquid.

Past results do not guarantee future results. The examples are learning material, not advice, and promise nothing.

## Install and run

```sh
npx create-hyperpodium-bot my-bot
cd my-bot
cp .env.example .env     # fill in your own values, never commit .env
npm install
npm start                # dry run
```

Options:

```sh
npx create-hyperpodium-bot my-bot --template trend|mean-reversion|floor-agent --lang ts|py
```

The default is `--template trend --lang ts`. The project name uses lowercase letters, digits, `.`, `-` or `_`. An existing
non-empty folder is never overwritten.

To place real TESTNET orders, set `HP_LIVE=1`, `HL_AGENT_PRIVATE_KEY` (an API-wallet key made on the Hyperliquid testnet site,
never your main wallet key) and `HL_ACCOUNT_ADDRESS`.

## Documentation

- Developer portal (read keys, declaring a test bot): <https://hyperpodium.xyz/developers/bots>
- API reference: <https://hyperpodium.xyz/developers/bots/api>

## License

MIT, see `LICENSE`.
