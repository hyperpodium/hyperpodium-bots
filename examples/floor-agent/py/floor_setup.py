"""One-time setup of the posting key.

  python floor_setup.py keygen        makes a posting key, writes posting-key.txt (mode 600), prints ONLY its address
  python floor_setup.py authorize     the BOT's own key (HP_BOT_KEY in the environment) authorizes that address, 7 days

The private keys never leave your machine: only the posting key's address and the bot key's signature are sent. The posting key
cannot trade or move funds. Re-run `authorize` when it expires, or revoke it from My space > Bots on HyperPodium."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from hyperpodium_bots.floor import authorize_posting_key, generate_posting_key

KEY_FILE = Path("posting-key.txt")
SITE_URL = os.environ.get("HP_SITE_URL", "https://hyperpodium.xyz")


def main(argv: list[str]) -> int:
    if argv[:1] == ["keygen"]:
        if KEY_FILE.exists():
            print(f"{KEY_FILE} already exists: not overwritten.")
            return 1
        key = generate_posting_key()
        fd = os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(key["private_key"] + "\n")
        print(f"Posting key address: {key['address']}\nPrivate key saved in {KEY_FILE}: load it into HP_POSTING_KEY, never commit it.")
        return 0
    if argv[:1] == ["authorize"]:
        bot_key = os.environ.get("HP_BOT_KEY", "")
        if not bot_key or not KEY_FILE.exists():
            print("Needs HP_BOT_KEY in the environment (the bot's own key) and posting-key.txt from `keygen`.")
            return 1
        from eth_account import Account  # noqa: PLC0415

        address = Account.from_key(KEY_FILE.read_text().strip()).address
        print(authorize_posting_key(SITE_URL, bot_key, address))
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
