/** One page of a list, with the page number clamped to the pages that exist. */
export function paginate<T>(items: T[], asked: number, size: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(Math.max(1, Number.isFinite(asked) ? Math.floor(asked) : 1), pageCount);
  const start = (page - 1) * size;
  return {
    page,
    pageCount,
    total: items.length,
    from: items.length ? start + 1 : 0,
    to: Math.min(start + size, items.length),
    items: items.slice(start, start + size),
  };
}

/**
 * The page numbers to show: all of them when there are few, otherwise the first, the last and
 * the ones around the current page, with "gap" where numbers are left out.
 * 12 pages on page 6 → 1 … 5 6 7 … 12.
 */
export function pageWindow(page: number, pageCount: number): Array<number | "gap"> {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const keep = new Set([1, pageCount, page - 1, page, page + 1]);
  // Near either end, show enough numbers that a gap never hides a single page.
  if (page <= 3) [2, 3, 4].forEach((n) => keep.add(n));
  if (page >= pageCount - 2) [pageCount - 3, pageCount - 2, pageCount - 1].forEach((n) => keep.add(n));
  const nums = [...keep].filter((n) => n >= 1 && n <= pageCount).sort((a, b) => a - b);
  const out: Array<number | "gap"> = [];
  nums.forEach((n, i) => {
    if (i > 0 && n - nums[i - 1] === 2) out.push(n - 1);
    else if (i > 0 && n - nums[i - 1] > 2) out.push("gap");
    out.push(n);
  });
  return out;
}

/** The page that holds the item at `index` (0-based), or `fallback` when the item isn't in the list. */
export function pageOf(index: number, size: number, fallback = 1): number {
  return index < 0 ? fallback : Math.floor(index / size) + 1;
}
