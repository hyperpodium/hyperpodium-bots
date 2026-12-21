"""``create-hyperpodium-bot my-bot [--template trend|mean-reversion|floor-agent] [--lang ts|py]``: scaffold a TESTNET example bot.

Works offline: the templates are bundled in the wheel (``hyperpodium_bots/templates``). From a repository checkout they are read
from ``examples/``.
"""

from __future__ import annotations

import argparse
import re
import shutil
import sys
from pathlib import Path

TEMPLATES = ("trend", "mean-reversion", "floor-agent")
LANGS = ("ts", "py")
_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,59}$")
_RENAMED = {"env.example": ".env.example", "gitignore": ".gitignore"}
_SUBSTITUTED = {"package.json", "README.txt"}
_SKIP = {"node_modules", "__pycache__", ".venv", "dist"}


def templates_dir() -> Path:
    here = Path(__file__).resolve().parent
    for candidate in (here / "templates", here.parents[2] / "examples"):
        if (candidate / "trend").is_dir():
            return candidate
    raise FileNotFoundError("the bundled templates are missing: reinstall hyperpodium-bots")


def scaffold(name: str, template: str = "trend", lang: str = "ts", cwd: Path | None = None, source: Path | None = None) -> Path:
    """Create ``cwd/name`` from a template and return its path. Never overwrites a non-empty folder."""
    if not _NAME_RE.match(name):
        raise ValueError("the project name must be lowercase letters, digits, '.', '-' or '_' (1-60 characters, starting with a letter or digit)")
    if template not in TEMPLATES:
        raise ValueError(f"unknown template {template!r}: choose one of {', '.join(TEMPLATES)}")
    if lang not in LANGS:
        raise ValueError(f"unknown language {lang!r}: choose ts or py")
    src = (source or templates_dir()) / template / lang
    if not src.is_dir():
        raise FileNotFoundError(f"template {template}/{lang} not found in {src.parent.parent}")
    dest = (cwd or Path.cwd()) / name
    if dest.exists() and any(dest.iterdir()):
        raise FileExistsError(f"{dest} already exists and is not empty")
    for path in sorted(src.rglob("*")):
        rel = path.relative_to(src)
        if _SKIP & set(rel.parts):
            continue
        target = dest / rel.parent / _RENAMED.get(rel.name, rel.name)
        if path.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        if rel.name in _SUBSTITUTED:
            target.write_text(path.read_text(encoding="utf-8").replace("__NAME__", name), encoding="utf-8")
        else:
            shutil.copy2(path, target)
    return dest


def next_steps(name: str, template: str, lang: str) -> str:
    install = "npm install" if lang == "ts" else "python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt"
    run = "npm start" if lang == "ts" else "python main.py"
    extra = ""
    if template == "floor-agent":
        extra = (
            "\n  The floor helpers come from @hyperpodium/bots (/floor), installed by npm install."
            if lang == "ts"
            else "\n  The floor helpers come from hyperpodium-bots[floor], installed by pip install -r requirements.txt."
        )
    return (
        f"\nCreated {name} ({template}, {lang}). It runs on Hyperliquid TESTNET, as a DRY RUN: it prints the order it would place.\n"
        f"\nNext steps:\n  cd {name}\n  cp .env.example .env     # names only: fill in your own values, never commit .env\n"
        f"  {install}\n  {run}              # dry run\n"
        "\nTo place real TESTNET orders: set HP_LIVE=1, HL_AGENT_PRIVATE_KEY (an API-wallet key, never your main key) and HL_ACCOUNT_ADDRESS."
        f"{extra}\n"
        "Declare a test bot on chain 998 from https://hyperpodium.xyz/developers/bots to see it in the sandbox.\n"
        "Past results do not guarantee future results.\n"
    )


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="create-hyperpodium-bot", description="Scaffold a HyperPodium testnet example bot.")
    p.add_argument("name", help="project folder to create")
    p.add_argument("--template", "-t", choices=TEMPLATES, default="trend")
    p.add_argument("--lang", "-l", choices=LANGS, default="ts")
    args = p.parse_args(argv)
    try:
        scaffold(args.name, args.template, args.lang)
    except (ValueError, FileExistsError, FileNotFoundError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    print(next_steps(args.name, args.template, args.lang))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
