export const DEVELOPERS_URL = "https://hyperpodium.xyz/bots/developers";

/** Codes the API sends, plus three the library raises itself. */
export type ErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "KEY_REVOKED"
  | "FORBIDDEN_SCOPE"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "DAILY_LIMIT"
  | "UNAVAILABLE"
  | "NETWORK"
  | "BAD_RESPONSE"
  | "WEBHOOK_INVALID";

const HELP: Partial<Record<ErrorCode, string>> = {
  UNAUTHORIZED: `The API key is missing or unknown: check it, or make one at ${DEVELOPERS_URL}`,
  KEY_REVOKED: `Your API key was revoked: make a new one at ${DEVELOPERS_URL}`,
  FORBIDDEN_SCOPE: `This key has no permission for this call: make a key with the right scope at ${DEVELOPERS_URL}`,
  NOT_FOUND: "Nothing at this address or id (a page its owner removed also answers this).",
  RATE_LIMITED: "Too many requests: wait for the Retry-After delay.",
  DAILY_LIMIT: "The daily limit of 10,000 requests per account (UTC day) is used up: try again after 00:00 UTC.",
  UNAVAILABLE: "HyperPodium is not available right now: try again in a moment.",
};

export class HyperPodiumError extends Error {
  readonly code: ErrorCode;
  /** HTTP status, 0 when the call never got an answer. */
  readonly status: number;
  /** Seconds to wait (429 only). */
  readonly retryAfter: number | null;
  /** The server's own message, when it sent one. */
  readonly detail: string | null;

  constructor(code: ErrorCode, status: number, opts: { detail?: string | null; retryAfter?: number | null; message?: string } = {}) {
    const help = opts.message ?? HELP[code] ?? "";
    const detail = opts.detail ?? null;
    super([help, detail && detail !== help ? `(${detail})` : ""].filter(Boolean).join(" ") || `HyperPodium error ${code}`);
    this.name = "HyperPodiumError";
    this.code = code;
    this.status = status;
    this.retryAfter = opts.retryAfter ?? null;
    this.detail = detail;
  }
}
