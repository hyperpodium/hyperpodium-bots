import { createHmac, timingSafeEqual } from "node:crypto";
import { HyperPodiumError } from "./errors.js";
import type { WebhookEvent } from "./types.js";

export const DEFAULT_TOLERANCE_MS = 5 * 60 * 1000;

export interface VerifyOptions {
  /** How far the signed time may be from now (either side). Default 5 minutes. */
  toleranceMs?: number;
  /** Clock override for tests (ms since epoch). */
  now?: number;
}

function parseHeader(header: string): { t: number; signatures: string[] } | null {
  let t: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "t" && /^\d{1,16}$/.test(value)) t = Number(value);
    else if (key === "v1" && /^[0-9a-fA-F]{64}$/.test(value)) signatures.push(value.toLowerCase());
  }
  return t === null || signatures.length === 0 ? null : { t, signatures };
}

/**
 * Checks a webhook's `HyperPodium-Signature` header: `t=<unix ms>,v1=<hex HMAC-SHA256(secret, t + "." + rawBody)>`.
 * `rawBody` must be the bytes exactly as received (before any JSON parsing). The whole `whsec_...` string is the key.
 * Never throws on bad input: returns false.
 */
export function verifyWebhook(rawBody: string | Uint8Array, header: string | null | undefined, secret: string, opts: VerifyOptions = {}): boolean {
  if (!header || !secret) return false;
  const parsed = parseHeader(header);
  if (!parsed) return false;
  const tolerance = opts.toleranceMs ?? DEFAULT_TOLERANCE_MS;
  const now = opts.now ?? Date.now();
  if (!Number.isFinite(tolerance) || Math.abs(now - parsed.t) > tolerance) return false;
  const body = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : Buffer.from(rawBody);
  const expected = createHmac("sha256", secret).update(`${parsed.t}.`).update(body).digest();
  let ok = false;
  for (const sig of parsed.signatures) {
    const got = Buffer.from(sig, "hex");
    if (got.length === expected.length && timingSafeEqual(got, expected)) ok = true;
  }
  return ok;
}

/** Verifies, then parses. Throws `HyperPodiumError` (code WEBHOOK_INVALID) when the signature or the time is wrong. */
export function constructEvent<T = Record<string, unknown>>(rawBody: string | Uint8Array, header: string | null | undefined, secret: string, opts: VerifyOptions = {}): WebhookEvent<T> {
  if (!verifyWebhook(rawBody, header, secret, opts)) {
    throw new HyperPodiumError("WEBHOOK_INVALID", 400, { message: "The webhook signature does not match, or its time is too old: ignore this request." });
  }
  const text = typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8");
  try {
    return JSON.parse(text) as WebhookEvent<T>;
  } catch {
    throw new HyperPodiumError("BAD_RESPONSE", 400, { message: "The webhook body is not JSON." });
  }
}
