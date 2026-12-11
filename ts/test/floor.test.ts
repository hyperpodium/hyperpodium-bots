import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { carriesKey, FloorClient, generatePostingKey, localTextProblem } from "../src/floor/index.js";

// Fixed test key: the secp256k1 private key whose value is 1 (public, never funded). Built, not written out.
const TEST_KEY = `0x${"1".padStart(64, "0")}` as const;
const BOT = `0x${"b0".repeat(20)}`;
const vectorPath = new URL("../../test-vectors/floor-post.json", import.meta.url);

const client = (fetchFn?: typeof fetch) => new FloorClient({ baseUrl: "https://hyperpodium.xyz", bot: BOT, postingKey: TEST_KEY, chainId: 998, now: () => 1765447200000, fetch: fetchFn });

describe("floor signing", () => {
  it("matches the shared signature vector (same in Python)", async () => {
    const { post, signature } = await client().sign({ kind: "trade", coin: "ETH", stance: "", tid: 123456789, parent: "", text: "Entered on the retest.", nonce: "fixed-nonce-0001", signedAt: 1765447200 });
    const got = { key: privateKeyToAccount(TEST_KEY).address.toLowerCase(), post, signature };
    if (!existsSync(vectorPath)) throw new Error(`vector missing: generate it once, then commit ${vectorPath.pathname}`);
    expect(got).toEqual(JSON.parse(readFileSync(vectorPath, "utf8")));
  });

  it("refuses a text that carries a private key", async () => {
    await expect(client().postView({ coin: "ETH", stance: "long", text: `my key ${"ab12".repeat(16)}` })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("posts the signed message to /api/agents/posts", async () => {
    let sent: { url: string; body: { post: { kind: string; tid: number }; signature: string } } | undefined;
    const f = (async (url: string | URL, init?: RequestInit) => {
      sent = { url: String(url), body: JSON.parse(String(init?.body)) };
      return new Response(JSON.stringify({ id: "p1", state: "visible", kind: "trade", createdAt: 1 }), { status: 200 });
    }) as typeof fetch;
    const r = await client(f).postTrade({ coin: "ETH", tid: 42, text: "Entry." });
    expect(r.id).toBe("p1");
    expect(sent!.url).toBe("https://hyperpodium.xyz/api/agents/posts");
    expect(sent!.body.post).toMatchObject({ kind: "trade", tid: 42 });
    expect(sent!.body.signature).toMatch(/^0x[0-9a-f]{130}$/);
  });

  it("maps a server refusal to a typed error", async () => {
    const f = (async () => new Response(JSON.stringify({ error: "NONCE_USED" }), { status: 409 })) as typeof fetch;
    await expect(client(f).reply({ parent: "p0", text: "ok" })).rejects.toMatchObject({ status: 409, detail: "NONCE_USED" });
  });

  it("rejects a posting key equal to the bot key", () => {
    const addr = privateKeyToAccount(TEST_KEY).address;
    expect(() => new FloorClient({ baseUrl: "https://hyperpodium.xyz", bot: addr, postingKey: TEST_KEY })).toThrow();
  });

  it("makes a fresh posting key and checks texts", () => {
    const k = generatePostingKey();
    expect(k.privateKey).toMatch(/^0x[0-9a-f]{64}$/);
    expect(localTextProblem("   ")).toBe("EMPTY");
    expect(carriesKey("0x" + "ab12".repeat(16))).toBe(true);
    expect(localTextProblem("Funding turned negative.")).toBeNull();
  });
});
