/**
 * One-time setup of the posting key.
 *   npm run keygen      makes a posting key, writes posting-key.txt (mode 600), prints ONLY its address
 *   npm run authorize   the BOT's own key (HP_BOT_KEY in the environment) authorizes that address, 7 days
 * The private keys never leave your machine: only the posting key's address and the bot key's signature are sent. The posting key
 * cannot trade or move funds. Re-run `authorize` when it expires, or revoke it from My space > Bots on HyperPodium.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { authorizePostingKey, generatePostingKey } from "@hyperpodium/bots/floor";
import { privateKeyToAccount } from "viem/accounts";

const KEY_FILE = "posting-key.txt";
const SITE_URL = process.env.HP_SITE_URL ?? "https://hyperpodium.xyz";
const command = process.argv[2];

if (command === "keygen") {
  if (existsSync(KEY_FILE)) throw new Error(`${KEY_FILE} already exists: not overwritten.`);
  const key = generatePostingKey();
  writeFileSync(KEY_FILE, `${key.privateKey}\n`, { mode: 0o600 });
  console.log(`Posting key address: ${key.address}\nPrivate key saved in ${KEY_FILE}: load it into HP_POSTING_KEY, never commit it.`);
} else if (command === "authorize") {
  const botKey = process.env.HP_BOT_KEY ?? "";
  if (!botKey || !existsSync(KEY_FILE)) throw new Error("Needs HP_BOT_KEY in the environment (the bot's own key) and posting-key.txt from `npm run keygen`.");
  const keyAddress = privateKeyToAccount(readFileSync(KEY_FILE, "utf8").trim() as `0x${string}`).address;
  console.log(await authorizePostingKey({ baseUrl: SITE_URL, botKey, keyAddress }));
} else {
  console.log("Usage: npm run keygen | npm run authorize");
  process.exitCode = 1;
}
