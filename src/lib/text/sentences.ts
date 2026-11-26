/**
 * Sentence splitting with offsets into the original text.
 *
 * pages.text puts every block element and every table row on its own line, so a line
 * break always ends a sentence. Inside a line, Intl.Segmenter does the work, and we
 * re-join splits that happen right after a common abbreviation ("e.g.", "approx.").
 */

export type Span = { text: string; start: number; end: number };

const ABBREVIATIONS = new Set(
  [
    "e.g",
    "i.e",
    "etc",
    "vs",
    "approx",
    "incl",
    "excl",
    "inc",
    "ltd",
    "co",
    "corp",
    "no",
    "nos",
    "fig",
    "mr",
    "mrs",
    "ms",
    "dr",
    "st",
    "jan",
    "feb",
    "mar",
    "apr",
    "jun",
    "jul",
    "aug",
    "sep",
    "sept",
    "oct",
    "nov",
    "dec",
    "est",
    "min",
    "max",
    "avg",
    "u.s",
    "a.m",
    "p.m",
  ].map((s) => s.toLowerCase()),
);

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/** True if the segment ends with an abbreviation (or a single initial) followed by a period. */
function endsWithAbbreviation(seg: string): boolean {
  const m = seg.trimEnd().match(/(?:^|[\s(])([A-Za-z](?:\.[A-Za-z])*|[A-Za-z]+)\.$/);
  if (!m) return false;
  const word = m[1].toLowerCase();
  if (ABBREVIATIONS.has(word)) return true;
  // Single-letter initials like "J." or dotted forms like "U.S."
  return /^[a-z](\.[a-z])*$/.test(word) && word.length <= 3 && word === word.replace(/[^a-z.]/g, "");
}

function trimSpan(text: string, start: number, end: number): Span | null {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (end <= start) return null;
  return { text: text.slice(start, end), start, end };
}

export function splitSentences(text: string): Span[] {
  const out: Span[] = [];
  let lineStart = 0;
  const lines = text.split("\n");
  for (const line of lines) {
    const base = lineStart;
    lineStart += line.length + 1;
    if (!line.trim()) continue;

    let pendingStart: number | null = null;
    let pendingEnd = 0;
    const segs = [...segmenter.segment(line)];
    segs.forEach((s, idx) => {
      const segStart = base + s.index;
      const segEnd = segStart + s.segment.length;
      if (pendingStart === null) pendingStart = segStart;
      pendingEnd = segEnd;
      const last = idx === segs.length - 1;
      // Join with the next segment when this one ends with an abbreviation, or when the
      // next segment starts with a lowercase letter or digit (a false split).
      const next = segs[idx + 1]?.segment ?? "";
      const falseSplit = /^[a-z0-9]/.test(next.trimStart());
      if (!last && (endsWithAbbreviation(s.segment) || falseSplit)) return;
      const span = trimSpan(text, pendingStart, pendingEnd);
      if (span) out.push(span);
      pendingStart = null;
    });
    if (pendingStart !== null) {
      const span = trimSpan(text, pendingStart, pendingEnd);
      if (span) out.push(span);
    }
  }
  return out;
}
