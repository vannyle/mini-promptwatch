/**
 * Cuts a stored page down to the passages that evidence quotes point at, for the demo seed:
 * the repo then ships what the verdicts need, not full copies of other people's pages.
 * Each kept passage is the whole line (paragraph) around a quote; passages are joined with
 * a visible gap marker, and quote offsets are remapped so every quote still equals
 * text.slice(start, end). Pure, so it is unit-tested.
 */

export const GAP = "\n[…]\n";

export type Span = { id: string; start: number; end: number };

export function excerptPage(text: string, quotes: Span[]): { text: string; quotes: Span[] } {
  if (!quotes.length) return { text: "", quotes: [] };
  // Expand each quote to the full lines around it, then merge overlapping or touching ranges.
  const ranges = quotes
    .map((q) => {
      const s = text.lastIndexOf("\n", Math.max(0, q.start - 1)) + 1;
      const nl = text.indexOf("\n", q.end);
      return [q.start === 0 ? 0 : s, nl === -1 ? text.length : nl] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  // Build the new text and an offset map from each kept range to its new position.
  let out = merged[0][0] > 0 ? GAP.trimStart() : "";
  const placed: Array<{ from: number; to: number; at: number }> = [];
  merged.forEach(([from, to], i) => {
    if (i > 0) out += GAP;
    placed.push({ from, to, at: out.length });
    out += text.slice(from, to);
  });
  if (merged[merged.length - 1][1] < text.length) out += GAP.trimEnd();
  const remapped = quotes.map((q) => {
    const p = placed.find((x) => q.start >= x.from && q.end <= x.to)!;
    return { id: q.id, start: q.start - p.from + p.at, end: q.end - p.from + p.at };
  });
  return { text: out, quotes: remapped };
}
