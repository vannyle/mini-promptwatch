import { normalize, normalizeWithMap, toOriginalRange } from "./normalize";
import type { Span } from "./sentences";

/**
 * Check a quote the model proposed against the stored page text.
 *
 * The result always carries offsets into pageText, and the caller stores
 * pageText.slice(start, end), never the model's string. So every stored quote is a
 * verbatim substring of the page by construction.
 */

export type MatchMethod = "exact" | "normalized" | "repaired";

export type VerifyResult =
  | { ok: true; method: MatchMethod; start: number; end: number; quote: string; similarity: number }
  | { ok: false; reason: "empty" | "ellipsis" | "too_short" | "not_found" | "number_mismatch" };

export const REPAIR_THRESHOLD = 0.9;
const MIN_QUOTE_CHARS = 12;

const NUMBER_TOKEN =
  /(?:[$€£¥]\s?)?\d[\d,]*(?:\.\d+)?\s?(?:%|k\b|m\b|b\b|gb\b|mb\b|tb\b|kb\b|gib\b|mib\b|tib\b|ms\b|s\b|hours?\b|hrs?\b|days?\b|months?\b|years?\b|users?\b|seats?\b|cu\b|vcpus?\b|x\b)?/gi;

/** Numbers with their currency and unit, normalized for comparison ("$19 / month" → "$19"). */
export function numberTokens(s: string): string[] {
  const n = normalize(s, { lowercase: true });
  return (n.match(NUMBER_TOKEN) ?? []).map((t) => t.replace(/\s+/g, "").replace(/,/g, "")).sort();
}

function sameNumbers(a: string, b: string): boolean {
  const x = numberTokens(a);
  const y = numberTokens(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** The words of a text, lowercased, without punctuation: what a repair must keep identical. */
export function wordKey(s: string): string {
  return (normalize(s, { lowercase: true }).match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
}

/** Levenshtein similarity in [0, 1]. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (m === 0 || n === 0) return 0;
  // Cheap early exit: the length difference alone bounds the similarity.
  if (1 - Math.abs(m - n) / Math.max(m, n) < REPAIR_THRESHOLD - 0.05) return 0;
  let prev = new Array<number>(n + 1);
  let cur = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return 1 - prev[n] / Math.max(m, n);
}

export type VerifyOptions = {
  /** Sentences of the page the judge saw (from retrieved chunks). Used for repair only. */
  candidates?: Span[];
};

export function verifyQuote(pageText: string, rawQuote: string, opts: VerifyOptions = {}): VerifyResult {
  const quote = rawQuote.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  if (!quote) return { ok: false, reason: "empty" };
  if (/\.\.\.|…|\[\s*\.\.\.\s*\]/.test(quote)) return { ok: false, reason: "ellipsis" };
  if (quote.length < MIN_QUOTE_CHARS) return { ok: false, reason: "too_short" };

  // 1. Exact substring.
  const exact = pageText.indexOf(quote);
  if (exact >= 0) {
    return { ok: true, method: "exact", start: exact, end: exact + quote.length, quote, similarity: 1 };
  }

  // 2. Normalized match, mapped back to original offsets.
  const page = normalizeWithMap(pageText);
  const q = normalize(quote);
  const at = q ? page.text.indexOf(q) : -1;
  if (at >= 0) {
    const [start, end] = toOriginalRange(page, at, at + q.length);
    return { ok: true, method: "normalized", start, end, quote: pageText.slice(start, end), similarity: 1 };
  }

  // 3. Repair: a page sentence (or two neighbouring sentences) with the same words in the same
  // order, differing only in case, punctuation or spacing ("Free plan: 3 projects" for
  // "free plan — 3 projects"). A different word is refused, even one letter apart: "now
  // available" must never be matched to "not available", or the model's label would land on a
  // sentence that says the opposite.
  const cands = opts.candidates ?? [];
  const key = wordKey(quote);
  for (let i = 0; key && i < cands.length; i++) {
    const options: Array<[number, number]> = [[cands[i].start, cands[i].end]];
    if (i + 1 < cands.length && cands[i + 1].start - cands[i].end <= 2) {
      options.push([cands[i].start, cands[i + 1].end]);
    }
    for (const [s, e] of options) {
      const candText = pageText.slice(s, e);
      if (wordKey(candText) !== key) continue;
      // Same words, but "$19" and "€19" are the same word too: currencies and units must match.
      if (!sameNumbers(quote, candText)) return { ok: false, reason: "number_mismatch" };
      const sim = similarity(normalize(quote, { lowercase: true }), normalize(candText, { lowercase: true }));
      return { ok: true, method: "repaired", start: s, end: e, quote: candText, similarity: sim };
    }
  }
  return { ok: false, reason: "not_found" };
}
