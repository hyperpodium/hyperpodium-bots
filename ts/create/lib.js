// Scaffolder logic of create-hyperpodium-bot. Plain ESM, no dependencies, works offline: the templates are bundled in the package.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TEMPLATES = ["trend", "mean-reversion", "floor-agent"];
export const LANGS = ["ts", "py"];
const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,59}$/;
const RENAMED = { "env.example": ".env.example", gitignore: ".gitignore" };
const SUBSTITUTED = new Set(["package.json", "README.txt"]);
const SKIP = new Set(["node_modules", "__pycache__", ".venv", "dist"]);

/** `templates/` inside the published package, else `examples/` of a repository checkout. */
export function templatesDir() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const c of [join(here, "templates"), resolve(here, "..", "..", "examples")]) {
    if (existsSync(join(c, "trend"))) return c;
  }
  throw new Error("the bundled templates are missing: reinstall create-hyperpodium-bot");
}

function copyTree(src, dest, name) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    if (SKIP.has(entry)) continue;
    const from = join(src, entry);
    const to = join(dest, RENAMED[entry] ?? entry);
    if (statSync(from).isDirectory()) copyTree(from, to, name);
    else if (SUBSTITUTED.has(entry)) writeFileSync(to, readFileSync(from, "utf8").replaceAll("__NAME__", name));
    else copyFileSync(from, to);
  }
}

/** Creates `cwd/name` from a template and returns its path. Never overwrites a non-empty folder. */
export function scaffold({ name, template = "trend", lang = "ts", cwd = process.cwd(), source } = {}) {
  if (!NAME_RE.test(name ?? "")) throw new Error("the project name must be lowercase letters, digits, '.', '-' or '_' (1-60 characters, starting with a letter or digit)");
  if (!TEMPLATES.includes(template)) throw new Error(`unknown template "${template}": choose one of ${TEMPLATES.join(", ")}`);
  if (!LANGS.includes(lang)) throw new Error(`unknown language "${lang}": choose ts or py`);
  const src = join(source ?? templatesDir(), template, lang);
  if (!existsSync(src)) throw new Error(`template ${template}/${lang} not found`);
  const dest = join(cwd, name);
  if (existsSync(dest) && readdirSync(dest).length > 0) throw new Error(`${dest} already exists and is not empty`);
  copyTree(src, dest, name);
  return dest;
}

export function nextSteps(name, template, lang) {
  const install = lang === "ts" ? "npm install" : "python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt";
  const run = lang === "ts" ? "npm start" : "python main.py";
  const extra = template === "floor-agent" ? (lang === "ts" ? "\n  The floor helpers come from @hyperpodium/bots (/floor), installed by npm install." : "\n  The floor helpers come from hyperpodium-bots[floor], installed by pip install -r requirements.txt.") : "";
  return (
    `\nCreated ${name} (${template}, ${lang}). It runs on Hyperliquid TESTNET, as a DRY RUN: it prints the order it would place.\n` +
    `\nNext steps:\n  cd ${name}\n  cp .env.example .env     # names only: fill in your own values, never commit .env\n  ${install}\n  ${run}              # dry run\n` +
    "\nTo place real TESTNET orders: set HP_LIVE=1, HL_AGENT_PRIVATE_KEY (an API-wallet key, never your main key) and HL_ACCOUNT_ADDRESS." +
    `${extra}\nDeclare a test bot on chain 998 from https://hyperpodium.xyz/developers/bots to see it in the sandbox.\nPast results do not guarantee future results.\n`
  );
}

export function parseArgs(argv) {
  const out = { name: undefined, template: "trend", lang: "ts" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--template" || a === "-t") out.template = argv[++i];
    else if (a === "--lang" || a === "-l") out.lang = argv[++i];
    else if (a.startsWith("--template=")) out.template = a.slice(11);
    else if (a.startsWith("--lang=")) out.lang = a.slice(7);
    else if (a.startsWith("-")) throw new Error(`unknown option ${a}`);
    else if (out.name === undefined) out.name = a;
    else throw new Error(`unexpected argument ${a}`);
  }
  if (out.name === undefined) throw new Error("usage: create-hyperpodium-bot <name> [--template trend|mean-reversion|floor-agent] [--lang ts|py]");
  return out;
}
