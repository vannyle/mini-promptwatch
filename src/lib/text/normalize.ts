/**
 * Text normalization with an index map back to the original string.
 *
 * Every output character remembers the [start, end) range of the original characters
 * it came from, so a match found in normalized text can be turned back into offsets
 * in the original. That is how a quote found by normalized match is stored as the
 * original page substring.
 */

export type Normalized = {
  text: string;
  /** starts[i] = offset in the original where output char i begins. */
  starts: number[];
  /** ends[i] = offset in the original where output char i ends (exclusive). */
  ends: number[];
};

const QUOTE_MAP: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "‚": "'",
  "‛": "'",
  "′": "'",
  "´": "'",
  "`": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "‟": '"',
  "″": '"',
  "«": '"',
  "»": '"',
};

const DASHES = /[‐‑‒–—―−﹘﹣－]/;
const ZERO_WIDTH = /[​‌‍⁠﻿­]/;

export type NormalizeOptions = { lowercase?: boolean };

/** Map one (already NFKC-normalized) character to its canonical form. "" drops it. */
function canonChar(c: string): string {
  if (ZERO_WIDTH.test(c)) return "";
  if (QUOTE_MAP[c]) return QUOTE_MAP[c];
  if (DASHES.test(c)) return "-";
  if (/\s/.test(c)) return " ";
  return c;
}

export function normalizeWithMap(input: string, opts: NormalizeOptions = {}): Normalized {
  const out: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];

  let i = 0;
  for (const cp of input) {
    const start = i;
    const end = i + cp.length;
    i = end;
    let n = cp.normalize("NFKC");
    if (opts.lowercase) n = n.toLowerCase();
    for (const raw of n) {
      const c = canonChar(raw);
      if (c === "") continue;
      if (c === " ") {
        // Collapse runs of whitespace and drop leading whitespace.
        if (out.length === 0 || out[out.length - 1] === " ") {
          if (out.length > 0) ends[ends.length - 1] = end;
          continue;
        }
      }
      out.push(c);
      starts.push(start);
      ends.push(end);
    }
  }
  // Drop trailing whitespace.
  while (out.length && out[out.length - 1] === " ") {
    out.pop();
    starts.pop();
    ends.pop();
  }
  return { text: out.join(""), starts, ends };
}

export function normalize(input: string, opts: NormalizeOptions = {}): string {
  return normalizeWithMap(input, opts).text;
}

/** Convert a [start, end) range in normalized text to a range in the original. */
export function toOriginalRange(n: Normalized, start: number, end: number): [number, number] {
  if (start >= end || start < 0 || end > n.text.length) throw new Error("bad range");
  return [n.starts[start], n.ends[end - 1]];
}
