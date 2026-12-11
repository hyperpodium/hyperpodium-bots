import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { constructEvent, HyperPodiumError, verifyWebhook } from "../src/index.js";

const v = JSON.parse(readFileSync(new URL("../../test-vectors/webhook.json", import.meta.url), "utf8")) as { secret: string; body: string; t: number; v1: string; header: string };

describe("verifyWebhook (shared test vector)", () => {
  it("accepts the good signature", () => {
    expect(verifyWebhook(v.body, v.header, v.secret, { now: v.t })).toBe(true);
  });
  it("accepts bytes as well as a string", () => {
    expect(verifyWebhook(new TextEncoder().encode(v.body), v.header, v.secret, { now: v.t + 1000 })).toBe(true);
  });
  it("refuses a tampered body", () => {
    expect(verifyWebhook(v.body.replace("world", "w0rld"), v.header, v.secret, { now: v.t })).toBe(false);
  });
  it("refuses a wrong secret", () => {
    expect(verifyWebhook(v.body, v.header, v.secret.slice(0, -1) + "x", { now: v.t })).toBe(false);
  });
  it("refuses an old timestamp, and honors toleranceMs", () => {
    expect(verifyWebhook(v.body, v.header, v.secret, { now: v.t + 5 * 60 * 1000 + 1 })).toBe(false);
    expect(verifyWebhook(v.body, v.header, v.secret, { now: v.t + 5 * 60 * 1000 })).toBe(true);
    expect(verifyWebhook(v.body, v.header, v.secret, { now: v.t + 60_000, toleranceMs: 1000 })).toBe(false);
  });
  it("refuses a changed time in the header (the time is signed)", () => {
    expect(verifyWebhook(v.body, `t=${v.t + 1},v1=${v.v1}`, v.secret, { now: v.t })).toBe(false);
  });
  it("refuses malformed headers without throwing", () => {
    for (const h of ["", "garbage", `t=${v.t}`, `v1=${v.v1}`, `t=abc,v1=${v.v1}`, `t=${v.t},v1=zz`]) {
      expect(verifyWebhook(v.body, h, v.secret, { now: v.t })).toBe(false);
    }
    expect(verifyWebhook(v.body, undefined, v.secret)).toBe(false);
  });
  it("accepts when one of several v1 values matches", () => {
    expect(verifyWebhook(v.body, `t=${v.t},v1=${"0".repeat(64)},v1=${v.v1}`, v.secret, { now: v.t })).toBe(true);
  });
  it("uses the whole whsec_ string as the key", () => {
    expect(verifyWebhook(v.body, v.header, v.secret.replace("whsec_", ""), { now: v.t })).toBe(false);
  });
});

describe("constructEvent", () => {
  it("returns the parsed event", () => {
    const e = constructEvent(v.body, v.header, v.secret, { now: v.t });
    expect(e.type).toBe("webhook.test");
    expect(e.id).toBe("evt_test0001");
  });
  it("throws WEBHOOK_INVALID", () => {
    expect(() => constructEvent(v.body + " ", v.header, v.secret, { now: v.t })).toThrowError(HyperPodiumError);
  });
});
