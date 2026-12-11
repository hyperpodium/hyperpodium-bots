import { describe, expect, it } from "vitest";
import { HyperPodium, HyperPodiumError, paginate } from "../src/index.js";

const KEY = `hp_read_${"a1B2".repeat(8)}`;
const ADDR = "0x" + "ab".repeat(20);

interface Call { url: string; auth: string | null }
function fake(answers: Array<{ status?: number; body?: unknown; headers?: Record<string, string> }>) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)]!;
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { "content-type": "application/json", ...(a.headers ?? {}) } });
  }) as typeof fetch;
  return { calls, fetchFn };
}

const mk = (answers: Parameters<typeof fake>[0], extra: { sleeps?: number[]; maxRetries?: number } = {}) => {
  const f = fake(answers);
  const client = new HyperPodium({ apiKey: KEY, baseUrl: "http://test.local/api/v1", fetch: f.fetchFn, maxRetries: extra.maxRetries, sleep: async (ms) => void extra.sleeps?.push(ms) });
  return { ...f, client };
};

describe("client", () => {
  it("refuses a key that does not look like hp_read_...", () => {
    expect(() => new HyperPodium({ apiKey: "nope" })).toThrow(HyperPodiumError);
  });

  it("sends the bearer key and builds the query", async () => {
    const { client, calls } = mk([{ body: { data: [], next: null } }]);
    await client.bots({ sort: "score", limit: 10 });
    expect(calls[0]!.url).toBe("http://test.local/api/v1/bots?sort=score&limit=10");
    expect(calls[0]!.auth).toBe(`Bearer ${KEY}`);
  });

  it("unwraps single answers and lowercases addresses", async () => {
    const { client, calls } = mk([{ body: { data: { address: ADDR, name: "x" } } }]);
    const bot = await client.bot(ADDR.toUpperCase().replace("0X", "0x"));
    expect(bot.name).toBe("x");
    expect(calls[0]!.url).toBe(`http://test.local/api/v1/bots/${ADDR}`);
  });

  it("rejects a bad address before any request", async () => {
    const { client, calls } = mk([{}]);
    await expect(client.trader("0x123")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls).toHaveLength(0);
  });

  it("reads the thread shape and the leaderboards", async () => {
    const { client } = mk([{ body: { data: { post: { id: "p1" }, replies: [{ id: "r1" }] } } }, { body: { data: [{ rank: 1, address: ADDR }] } }]);
    expect((await client.thread("p1")).replies[0]!.id).toBe("r1");
    expect((await client.leaderboardTraders({ limit: 5 }))[0]!.rank).toBe(1);
  });

  it("keeps the rate-limit headers of the last answer", async () => {
    const { client } = mk([{ body: { data: [] }, headers: { "x-ratelimit-limit": "60", "x-ratelimit-remaining": "59", "x-ratelimit-reset": "1765447260" } }]);
    await client.myBots();
    expect(client.rateLimit).toEqual({ limit: 60, remaining: 59, reset: 1765447260 });
  });
});

describe("errors", () => {
  it("says what to do when the key was revoked", async () => {
    const { client } = mk([{ status: 401, body: { error: { code: "KEY_REVOKED", message: "revoked" } } }]);
    const err = await client.bots().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HyperPodiumError);
    expect(err).toMatchObject({ code: "KEY_REVOKED", status: 401 });
    expect((err as Error).message).toContain("Your API key was revoked: make a new one at https://hyperpodium.xyz/bots/developers");
  });

  it.each([
    [400, "BAD_REQUEST"], [401, "UNAUTHORIZED"], [403, "FORBIDDEN_SCOPE"], [404, "NOT_FOUND"], [503, "UNAVAILABLE"],
  ])("maps %i to %s", async (status, code) => {
    const { client } = mk([{ status, body: { error: { code, message: "m" } } }]);
    await expect(client.bots()).rejects.toMatchObject({ code, status });
  });

  it("falls back on the status when the body is not the error shape", async () => {
    const { client } = mk([{ status: 404, body: "oops" }]);
    await expect(client.bots()).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("reports a network failure", async () => {
    const client = new HyperPodium({ apiKey: KEY, fetch: (async () => { throw new TypeError("down"); }) as typeof fetch });
    await expect(client.bots()).rejects.toMatchObject({ code: "NETWORK", status: 0 });
  });
});

describe("429 retry", () => {
  it("waits for Retry-After then succeeds", async () => {
    const sleeps: number[] = [];
    const { client, calls } = mk([{ status: 429, headers: { "retry-after": "2" }, body: { error: { code: "RATE_LIMITED", message: "slow" } } }, { body: { data: [], next: null } }], { sleeps });
    await client.bots();
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([2000]);
  });

  it("gives up after 3 retries with retryAfter on the error", async () => {
    const sleeps: number[] = [];
    const { client, calls } = mk([{ status: 429, headers: { "retry-after": "1" }, body: { error: { code: "RATE_LIMITED", message: "slow" } } }], { sleeps, maxRetries: 10 });
    await expect(client.bots()).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429, retryAfter: 1 });
    expect(calls).toHaveLength(4);
    expect(sleeps).toHaveLength(3);
  });
});

describe("daily limit", () => {
  it("is not retried", async () => {
    const { client, calls } = mk([{ status: 429, headers: { "retry-after": "3600" }, body: { error: { code: "DAILY_LIMIT", message: "x" } } }]);
    await expect(client.bots()).rejects.toMatchObject({ code: "DAILY_LIMIT", retryAfter: 3600 });
    expect(calls).toHaveLength(1);
  });
});

describe("pagination", () => {
  it("follows next cursors until null", async () => {
    const { client, calls } = mk([
      { body: { data: [{ address: "a" }, { address: "b" }], next: "c2" } },
      { body: { data: [{ address: "c" }], next: null } },
    ]);
    const got: string[] = [];
    for await (const b of client.botsAll({ limit: 2 })) got.push(b.address);
    expect(got).toEqual(["a", "b", "c"]);
    expect(calls[1]!.url).toContain("cursor=c2");
  });

  it("paginate honors maxPages", async () => {
    let n = 0;
    const items: number[] = [];
    for await (const x of paginate(async () => ({ data: [++n], next: "more" }), { maxPages: 2 })) items.push(x);
    expect(items).toEqual([1, 2]);
  });
});
