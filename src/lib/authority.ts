import type { PageType } from "./crawl/page-type";

/**
 * Authority tier for a page. 1 is the most authoritative.
 * - Tier 1: pricing, legal, docs
 * - Tier 2: product, faq, other
 * - Tier 3: blog, changelog
 * Third-party pages have no tier.
 */
export function tierFor(pageType: PageType, isBrand: boolean): 1 | 2 | 3 | null {
  if (!isBrand) return null;
  switch (pageType) {
    case "pricing":
    case "legal":
    case "docs":
      return 1;
    case "product":
    case "faq":
    case "other":
      return 2;
    case "blog":
    case "changelog":
      return 3;
  }
}

/** A page is "newer" for tie-breaking only when it is more than this much newer. */
export const FRESHNESS_MARGIN_DAYS = 30;

export function isHostOf(url: string, domains: string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  return domains.some((d) => {
    const dom = d.toLowerCase().replace(/^www\./, "");
    return host === dom || host.endsWith("." + dom);
  });
}
