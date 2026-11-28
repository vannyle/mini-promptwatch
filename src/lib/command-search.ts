/**
 * Ranking for the ⌘K command menu. Pure, so it is unit-tested.
 * An item matches when every word of the query starts a word in its label (or its keywords),
 * or appears inside the label. Earlier and whole-word matches rank higher; ties keep the
 * original order, so groups stay in the order they were given.
 */

export type CommandItem = {
  id: string;
  group: string;
  label: string;
  /** Extra words that should match, e.g. "dark" for the theme actions. */
  keywords?: string;
  hint?: string;
};

function words(s: string): string[] {
  return s.toLowerCase().split(/[^\p{L}\p{N}$.]+/u).filter(Boolean);
}

export function scoreItem(item: CommandItem, query: string): number {
  const q = words(query);
  if (!q.length) return 1;
  const label = item.label.toLowerCase();
  const hay = words(`${item.label} ${item.keywords ?? ""}`);
  let score = 0;
  for (const w of q) {
    const exact = hay.indexOf(w);
    const prefix = hay.findIndex((h) => h.startsWith(w));
    if (exact >= 0) score += 30 - Math.min(exact, 20);
    else if (prefix >= 0) score += 20 - Math.min(prefix, 15);
    else if (label.includes(w)) score += 5;
    else return 0;
  }
  if (label.startsWith(query.trim().toLowerCase())) score += 15;
  return score;
}

/** Matching items, best first, at most `limit` per group. */
export function searchCommands(items: CommandItem[], query: string, limit = 8): CommandItem[] {
  const scored = items
    .map((item, i) => ({ item, i, s: scoreItem(item, query) }))
    .filter((x) => x.s > 0);
  if (!query.trim()) {
    const perGroup = new Map<string, number>();
    return scored
      .filter(({ item }) => {
        const n = perGroup.get(item.group) ?? 0;
        perGroup.set(item.group, n + 1);
        return n < limit;
      })
      .map((x) => x.item);
  }
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  const perGroup = new Map<string, number>();
  const out: CommandItem[] = [];
  for (const { item } of scored) {
    const n = perGroup.get(item.group) ?? 0;
    if (n >= limit) continue;
    perGroup.set(item.group, n + 1);
    out.push(item);
  }
  // Keep results grouped, groups ordered by their best match.
  const order = [...new Set(out.map((x) => x.group))];
  return order.flatMap((g) => out.filter((x) => x.group === g));
}
