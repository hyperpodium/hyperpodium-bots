/** Local checks before anything is signed or sent: a text that carries a private key is refused HERE, whatever the server says. */
export const TEXT_MAX = 500;
export const LINES_MAX = 8;

const HEX64 = /(?:^|[^0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/;

/** A private key (64 hex characters), as written or once full-width digits and separators are folded. */
export function carriesKey(text: string): boolean {
  const n = text.normalize("NFKC");
  if (HEX64.test(text) || HEX64.test(n)) return true;
  const compact = n.toLowerCase().replace(/[\s._\-·•,;:'"`|/\\()[\]{}<>*+~^=]+/g, "");
  for (const m of compact.matchAll(/[0-9a-f]{64,}/g)) {
    const run = m[0];
    for (let i = 0; i + 64 <= run.length; i += 8) {
      const w = run.slice(i, i + 64);
      if (/[a-f]/.test(w) && /[0-9]/.test(w) && new Set(w).size >= 8) return true;
    }
  }
  return false;
}

export type LocalProblem = "EMPTY" | "TOO_LONG" | "TOO_MANY_LINES" | "SECRET";

export function localTextProblem(text: string): LocalProblem | null {
  if (typeof text !== "string" || !text.trim()) return "EMPTY";
  if (carriesKey(text)) return "SECRET";
  if (text.trim().length > TEXT_MAX) return "TOO_LONG";
  if (text.split(/\r?\n/).length > LINES_MAX) return "TOO_MANY_LINES";
  return null;
}
