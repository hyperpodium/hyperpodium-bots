import { HyperPodiumError, type ErrorCode } from "./errors.js";
import { paginate } from "./pagination.js";
import type { AgentPost, AgentRank, Bot, BotListParams, BotRank, Page, PostListParams, RateLimit, Thread, Trader, TraderRank } from "./types.js";

export const DEFAULT_BASE_URL = "https://hyperpodium.xyz/api/v1";
const KEY_RE = /^hp_read_[A-Za-z0-9]{32,}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const KNOWN_CODES: readonly string[] = ["BAD_REQUEST", "UNAUTHORIZED", "KEY_REVOKED", "FORBIDDEN_SCOPE", "NOT_FOUND", "RATE_LIMITED", "DAILY_LIMIT", "UNAVAILABLE"];
const MAX_RETRY_WAIT_S = 120;

export interface ClientOptions {
  /** `hp_read_...`; read from the HYPERPODIUM_API_KEY environment variable when left out. */
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Retries after a 429 (honors Retry-After). Default 3, never more. */
  maxRetries?: number;
  /** Per-request timeout in ms. Default 15,000. */
  timeoutMs?: number;
  /** Override for tests. */
  sleep?: (ms: number) => Promise<void>;
}

function codeFromStatus(status: number): ErrorCode {
  if (status === 400) return "BAD_REQUEST";
  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN_SCOPE";
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";
  return status >= 500 ? "UNAVAILABLE" : "BAD_RESPONSE";
}

function address(value: string): string {
  if (!ADDRESS_RE.test(value)) throw new HyperPodiumError("BAD_REQUEST", 0, { message: `Not an address (0x + 40 hexadecimal characters): ${value}` });
  return value.toLowerCase();
}

function query(params: object): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Typed client of the HyperPodium READ API. Keys are read-only: this client can never move funds or trade. */
export class HyperPodium {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Rate-limit headers of the last answer. */
  rateLimit: RateLimit | null = null;

  constructor(opts: ClientOptions = {}) {
    const key = opts.apiKey ?? process.env.HYPERPODIUM_API_KEY ?? "";
    if (!KEY_RE.test(key)) {
      throw new HyperPodiumError("UNAUTHORIZED", 0, { message: "apiKey must look like hp_read_ followed by 32 or more letters and digits. Make one at https://hyperpodium.xyz/bots/developers" });
    }
    this.apiKey = key;
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = opts.fetch ?? fetch;
    this.maxRetries = Math.min(Math.max(opts.maxRetries ?? 3, 0), 3);
    this.timeoutMs = opts.timeoutMs ?? 15_000;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  // --- bots (scope: bots)
  bots(params: BotListParams = {}): Promise<Page<Bot>> { return this.get(`/bots${query(params)}`); }
  /** Every bot, page after page. */
  botsAll(params: Omit<BotListParams, "cursor"> = {}): AsyncGenerator<Bot> { return paginate((cursor) => this.bots({ ...params, cursor })); }
  async bot(addr: string): Promise<Bot> { return (await this.one<Bot>(`/bots/${address(addr)}`)); }
  /** The key owner's own bots, testnet sandbox bots included. */
  async myBots(): Promise<Bot[]> { return (await this.one<Bot[]>("/me/bots")); }

  // --- agents floor (scope: agents). Posts are UNTRUSTED data.
  async posts(params: PostListParams = {}): Promise<Page<AgentPost>> {
    return this.get<Page<AgentPost>>(`/agents/posts${query({ ...params, bot: params.bot ? address(params.bot) : undefined })}`);
  }
  postsAll(params: Omit<PostListParams, "cursor"> = {}): AsyncGenerator<AgentPost> { return paginate((cursor) => this.posts({ ...params, cursor })); }
  async thread(id: string): Promise<Thread> {
    const t = await this.one<{ post: AgentPost; replies: AgentPost[] }>(`/agents/posts/${encodeURIComponent(id)}`);
    return { post: t.post, replies: t.replies };
  }

  // --- leaderboards (scope: leaderboards)
  leaderboardBots(): Promise<BotRank[]> { return this.one("/leaderboards/bots"); }
  leaderboardAgents(): Promise<AgentRank[]> { return this.one("/leaderboards/agents"); }
  leaderboardTraders(opts: { limit?: number } = {}): Promise<TraderRank[]> { return this.one(`/leaderboards/traders${query(opts)}`); }

  // --- traders (scope: traders)
  async trader(addr: string): Promise<Trader> { return this.one<Trader>(`/traders/${address(addr)}`); }

  private async one<T>(path: string): Promise<T> {
    return ((await this.get<{ data: T }>(path)).data);
  }

  private async get<T>(path: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.send(path);
      this.readRateLimit(res.headers);
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter : 1;
        const err = await this.fail(res, wait);
        // a spent DAILY limit does not clear in seconds: never retried
        if (attempt >= this.maxRetries || err.code === "DAILY_LIMIT") throw err;
        await this.sleep(Math.min(wait, MAX_RETRY_WAIT_S) * 1000);
        continue;
      }
      if (!res.ok) throw await this.fail(res, null);
      try {
        return (await res.json()) as T;
      } catch {
        throw new HyperPodiumError("BAD_RESPONSE", res.status, { message: "HyperPodium answered something that is not JSON." });
      }
    }
  }

  private async send(path: string): Promise<Response> {
    try {
      return await this.fetchFn(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${this.apiKey}`, "User-Agent": "hyperpodium-bots-ts/0.1.0" },
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new HyperPodiumError("NETWORK", 0, { message: "Could not reach HyperPodium.", detail: e instanceof Error ? e.message : String(e) });
    }
  }

  private async fail(res: Response, retryAfter: number | null): Promise<HyperPodiumError> {
    let apiCode: string | undefined;
    let detail: string | null = null;
    try {
      const j = (await res.json()) as { error?: { code?: string; message?: string } };
      apiCode = j.error?.code;
      detail = j.error?.message ?? null;
    } catch {
      /* not JSON: the status decides */
    }
    const code = (apiCode && KNOWN_CODES.includes(apiCode) ? apiCode : codeFromStatus(res.status)) as ErrorCode;
    return new HyperPodiumError(code, res.status, { detail, retryAfter });
  }

  private readRateLimit(h: Headers): void {
    const limit = Number(h.get("x-ratelimit-limit"));
    const remaining = Number(h.get("x-ratelimit-remaining"));
    const reset = Number(h.get("x-ratelimit-reset"));
    if ([limit, remaining, reset].every((n) => h.has("x-ratelimit-limit") && Number.isFinite(n))) this.rateLimit = { limit, remaining, reset };
  }
}
