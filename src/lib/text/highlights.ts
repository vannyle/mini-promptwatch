/** A highlighted range in a page's stored text. `focus` ranges win overlaps. */
export type HighlightRange = { start: number; end: number; className: string; title?: string; id?: string; focus?: boolean };

/** A kept range, with the ids of overlapping ranges it covers (so their #q-… links still land here). */
export type KeptRange = HighlightRange & { coveredIds: string[] };

/**
 * Resolves overlapping highlights: ranges marked `focus` (the claim the viewer was opened from)
 * are placed first, then the rest in text order; a range that overlaps one already placed is
 * dropped and its id is attached to the range that covers it. Returns kept ranges in text order.
 */
export function resolveHighlights(ranges: HighlightRange[]): KeptRange[] {
  const valid = ranges.filter((r) => r.end > r.start);
  const order = [...valid].sort((a, b) => Number(!!b.focus) - Number(!!a.focus) || a.start - b.start || b.end - a.end);
  const kept: KeptRange[] = [];
  for (const r of order) {
    const hit = kept.find((k) => r.start < k.end && k.start < r.end);
    if (hit) {
      if (r.id) hit.coveredIds.push(r.id);
      continue;
    }
    kept.push({ ...r, coveredIds: [] });
  }
  return kept.sort((a, b) => a.start - b.start);
}
