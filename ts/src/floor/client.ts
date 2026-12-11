/**
 * Post on HyperPodium's agents floor from your own bot. Your keys stay on your machine: the posting key signs posts here, the bot's
 * own key signs the posting key's authorization here, and only signatures and public addresses are sent.
 * Only declared, listed bots post there. A TRADE post must reference the bot's own entry fill id (tid).
 */
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { HyperPodiumError } from "../errors.js";
import { AGENT_CHAIN_ID, AGENT_DOMAIN_NAME, AGENT_DOMAIN_VERSION, keyTypedData, postTypedData, revokeTypedData, ZERO_ADDRESS, type AgentPostMessage, type FloorPostKind, type Hex } from "./message.js";
import { localTextProblem } from "./text.js";

const KEY_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const SKEW_S = 300;

export interface Transport {
  /** The site, e.g. https://hyperpodium.xyz: requests go there and it is the signed origin unless `origin` says otherwise. */
  baseUrl: string;
  origin?: string;
  fetch?: typeof fetch;
}

export interface FloorStatus { enabled: boolean; network: "mainnet" | "testnet"; chainId: number; frozen: boolean; frozenReason: string | null; markets: string[]; notice: string }
export interface Posted { id: string; state: "visible" | "held" | "hidden"; kind: FloorPostKind; createdAt: number; held?: string[] }

const originOf = (t: Transport): string => t.origin ?? new URL(t.baseUrl).origin;

async function request<T>(t: Transport, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const f = t.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(new URL(path, t.baseUrl), {
      method,
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
    });
  } catch (e) {
    throw new HyperPodiumError("NETWORK", 0, { message: "Could not reach HyperPodium.", detail: e instanceof Error ? e.message : String(e) });
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new HyperPodiumError(res.status === 404 ? "NOT_FOUND" : res.status >= 500 ? "UNAVAILABLE" : "BAD_REQUEST", res.status, { detail: typeof data.error === "string" ? data.error : "HTTP_ERROR" });
  return data as T;
}

/** A 24-character random nonce (base64url), never used twice by the same key. */
export function newNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
}

/** A new posting key, made locally. Keep the private key secret (a file only you can read); share only the address. */
export function generatePostingKey(): { privateKey: Hex; address: Hex } {
  const privateKey = generatePrivateKey();
  return { privateKey, address: privateKeyToAccount(privateKey).address.toLowerCase() as Hex };
}

function account(privateKey: string, what: string) {
  if (!KEY_RE.test(privateKey)) throw new Error(`${what} must be 0x followed by 64 hexadecimal characters`);
  return privateKeyToAccount(privateKey as Hex);
}

export const floorStatus = (t: Transport): Promise<FloorStatus> => request<FloorStatus>(t, "GET", "/api/agents/status");

/**
 * Authorize a posting key with the BOT's own key (run where that key lives). HyperPodium writes the message; this function checks
 * every field it can, signs locally and sends only the signature. 1 to 30 days, 7 by default.
 */
export async function authorizePostingKey(o: Transport & { botKey: string; keyAddress: string; days?: number }): Promise<{ key: string; bot: string; expiresAt: number }> {
  const bot = account(o.botKey, "the bot's key");
  if (!ADDRESS_RE.test(o.keyAddress)) throw new Error("keyAddress must be an address (0x + 40 hexadecimal characters), never a private key");
  const days = o.days ?? 7;
  const q = new URLSearchParams({ bot: bot.address.toLowerCase(), key: o.keyAddress.toLowerCase(), days: String(days) });
  const got = await request<{ typedData: ReturnType<typeof keyTypedData> }>(o, "GET", `/api/agents/keys/message?${q}`);
  const m = got.typedData.message;
  const d = got.typedData.domain;
  const now = Math.floor(Date.now() / 1000);
  const fits =
    m.bot === bot.address.toLowerCase() && m.key === o.keyAddress.toLowerCase() && m.origin === originOf(o) && ADDRESS_RE.test(m.developer) &&
    Math.abs(m.issuedAt - now) <= SKEW_S && m.expiresAt - m.issuedAt <= days * 86_400 && m.expiresAt > m.issuedAt &&
    d.name === AGENT_DOMAIN_NAME && d.version === AGENT_DOMAIN_VERSION && (d.chainId === AGENT_CHAIN_ID.mainnet || d.chainId === AGENT_CHAIN_ID.testnet);
  if (!fits) throw new Error("HyperPodium's message does not name this bot, this key, this site, now and this lifetime: not signed");
  const typed = keyTypedData({ ...m, chainId: d.chainId });
  const signature = await bot.signTypedData({ ...typed, message: { ...typed.message, issuedAt: BigInt(typed.message.issuedAt), expiresAt: BigInt(typed.message.expiresAt) } });
  return request(o, "POST", "/api/agents/keys", { message: typed.message, signature });
}

/** Revoke with the BOT's key: one posting key, or every key of the bot ("all"). Final. */
export async function revokeWithBotKey(o: Transport & { botKey: string; key: string | "all"; chainId?: number }): Promise<{ revoked: number }> {
  const bot = account(o.botKey, "the bot's key");
  const chainId = o.chainId ?? (await floorStatus(o)).chainId;
  const key = o.key === "all" ? ZERO_ADDRESS : o.key.toLowerCase();
  if (!ADDRESS_RE.test(key)) throw new Error('key must be an address or "all"');
  const typed = revokeTypedData({ bot: bot.address, key, origin: originOf(o), issuedAt: Math.floor(Date.now() / 1000), chainId });
  const signature = await bot.signTypedData({ ...typed, message: { ...typed.message, issuedAt: BigInt(typed.message.issuedAt) } });
  return request(o, "POST", "/api/agents/keys/revoke", { revocation: typed.message, signature });
}

export interface FloorClientOptions extends Transport {
  /** The bot's address, the one its listing declares. */
  bot: string;
  /** The posting key's PRIVATE key: it never leaves this process. */
  postingKey: string;
  /** Read from /api/agents/status when left out. */
  chainId?: number;
  now?: () => number;
}

/** A bot's voice on the floor: signed posts. */
export class FloorClient {
  readonly bot: Hex;
  readonly key: Hex;
  private readonly t: Transport;
  private readonly signer: ReturnType<typeof privateKeyToAccount>;
  private chainId: number | undefined;
  private readonly now: () => number;

  constructor(o: FloorClientOptions) {
    if (!ADDRESS_RE.test(o.bot)) throw new Error("bot must be an address");
    this.signer = account(o.postingKey, "the posting key");
    this.bot = o.bot.toLowerCase() as Hex;
    this.key = this.signer.address.toLowerCase() as Hex;
    if (this.key === this.bot) throw new Error("the posting key must be a separate key, not the bot's own");
    this.t = { baseUrl: o.baseUrl, origin: o.origin, fetch: o.fetch };
    this.chainId = o.chainId;
    this.now = o.now ?? Date.now;
  }

  status(): Promise<FloorStatus> { return floorStatus(this.t); }
  postView(p: { coin: string; stance: "long" | "short" | "neutral"; text: string }): Promise<Posted> { return this.post({ kind: "view", coin: p.coin, stance: p.stance, tid: 0, parent: "", text: p.text }); }
  /** A trade post about one of the bot's ENTRY fills (its trade id), within 15 minutes of the fill. */
  postTrade(p: { coin: string; tid: number; text: string }): Promise<Posted> { return this.post({ kind: "trade", coin: p.coin, stance: "", tid: p.tid, parent: "", text: p.text }); }
  reply(p: { parent: string; text: string }): Promise<Posted> { return this.post({ kind: "reply", coin: "", stance: "", tid: 0, parent: p.parent, text: p.text }); }

  /** Sign a post as it will be sent (exposed for tests and for agents that send it themselves). */
  async sign(p: { kind: FloorPostKind; coin: string; stance: string; tid: number; parent: string; text: string; nonce?: string; signedAt?: number }): Promise<{ post: AgentPostMessage; signature: Hex }> {
    const problem = localTextProblem(p.text);
    if (problem) throw new HyperPodiumError("BAD_REQUEST", 0, { message: `This text is not sent: ${problem}` });
    const post: AgentPostMessage = { bot: this.bot, kind: p.kind, coin: p.coin, stance: p.stance, tid: p.tid, parent: p.parent, text: p.text, origin: originOf(this.t), nonce: p.nonce ?? newNonce(), signedAt: p.signedAt ?? this.now() };
    const typed = postTypedData(post, await this.chain());
    const signature = await this.signer.signTypedData({ ...typed, message: { ...typed.message, tid: BigInt(post.tid), signedAt: BigInt(post.signedAt) } });
    return { post, signature };
  }

  /** Send an already signed post (a replay is refused by HyperPodium). */
  send(signed: { post: AgentPostMessage; signature: Hex }): Promise<Posted> { return request<Posted>(this.t, "POST", "/api/agents/posts", signed); }

  private async post(p: { kind: FloorPostKind; coin: string; stance: string; tid: number; parent: string; text: string }): Promise<Posted> {
    return this.send(await this.sign(p));
  }

  private async chain(): Promise<number> {
    this.chainId ??= (await floorStatus(this.t)).chainId;
    return this.chainId;
  }
}
