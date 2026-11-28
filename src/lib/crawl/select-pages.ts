import type { SitemapEntry } from "./sitemap";

/**
 * Which brand pages to fetch as evidence.
 *
 * Fixed set: sitemap URLs scored by keywords in the path, plus the homepage and
 * /pricing. Claim-driven top-up: words from claim attributes matched against paths.
 */

const KEYWORDS: Array<[string, number]> = [
  ["pricing", 10],
  ["plans", 8],
  ["billing", 6],
  ["limits", 6],
  ["free", 5],
  ["faq", 5],
  ["features", 4],
  ["compare", 3],
  ["security", 4],
  ["compliance", 4],
  ["about", 3],
  ["changelog", 2],
  ["introduction", 3],
  ["quotas", 4],
  ["sla", 3],
];

export function scoreUrl(url: string): number {
  let path: string;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    return 0;
  }
  const segments = path.split("/").filter(Boolean);
  let score = 0;
  for (const [kw, w] of KEYWORDS) {
    if (segments.some((s) => s === kw || s.split(/[-_.]/).includes(kw))) score += w;
  }
  // Shallow pages are more often the canonical source; deep blog posts less so.
  score -= Math.max(0, segments.length - 2);
  if (segments[0] === "blog") score -= 3;
  return score;
}

export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(k) || ["ref", "gclid", "fbclid"].includes(k.toLowerCase())) u.searchParams.delete(k);
    }
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString();
  } catch {
    return url;
  }
}

export function selectFixedSet(
  websiteUrl: string,
  sitemap: SitemapEntry[],
  limit = 20,
  seedUrls: string[] = [],
): string[] {
  const home = canonicalUrl(new URL("/", websiteUrl).toString());
  const pricing = canonicalUrl(new URL("/pricing", websiteUrl).toString());
  const picked = new Set<string>([home, pricing, ...seedUrls.map(canonicalUrl)]);
  const scored = sitemap
    .map((e) => ({ url: canonicalUrl(e.url), score: scoreUrl(e.url) }))
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || a.url.length - b.url.length);
  for (const e of scored) {
    if (picked.size >= limit) break;
    picked.add(e.url);
  }
  return [...picked];
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "plan",
  "plans",
  "per",
  "monthly",
  "price",
  "support",
  "number",
  "of",
  "a",
  "in",
  "on",
  "to",
]);

/** Words from claim attributes that are worth matching against URL paths. */
export function attributeWords(attributes: string[], brandWords: string[] = []): string[] {
  const brand = new Set(brandWords.map((w) => w.toLowerCase()));
  const words = new Set<string>();
  for (const a of attributes) {
    for (const w of a.toLowerCase().split(/[^a-z0-9]+/)) {
      if (w.length >= 4 && !STOP.has(w) && !brand.has(w)) words.add(w);
    }
  }
  return [...words];
}

export function selectClaimDriven(
  sitemap: SitemapEntry[],
  attributes: string[],
  already: Set<string>,
  limit = 10,
  brandWords: string[] = [],
): string[] {
  const words = attributeWords(attributes, brandWords);
  if (!words.length) return [];
  const scored = sitemap
    .map((e) => {
      const url = canonicalUrl(e.url);
      let path = "";
      try {
        path = new URL(url).pathname.toLowerCase();
      } catch {
        /* skip */
      }
      const segs = path.split(/[^a-z0-9]+/).filter(Boolean);
      const hits = words.filter((w) => segs.some((s) => s === w || s.startsWith(w) || (w.startsWith(s) && s.length >= 5)));
      return { url, score: hits.length * 10 - segs.length };
    })
    .filter((e) => e.score > 0 && !already.has(e.url))
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((e) => e.url);
}

/** Subdomains that often hold a brand's docs and help pages, tried during discovery. */
export const SUPPORT_HOST_PREFIXES = ["docs", "help", "support"] as const;

/**
 * Origins to try for docs and help pages: docs., help. and support. on each brand domain,
 * minus the website's own host and duplicates. "www.netlify.com" → https://docs.netlify.com, …
 */
export function supportOrigins(websiteUrl: string, brandDomains: string[] = []): string[] {
  let site = "";
  try {
    site = new URL(websiteUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    /* ignore */
  }
  const bases = [...new Set([site, ...brandDomains].map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")).filter(Boolean))]
    // A brand domain that is itself a docs or help host has no further subdomains to try.
    .filter((d) => !SUPPORT_HOST_PREFIXES.some((p) => d.startsWith(`${p}.`)))
    // IP addresses, localhost and single-label hosts have no subdomains to try.
    .filter((d) => d.includes(".") && !/^[\d.:]+$/.test(d.replace(/:\d+$/, "")) && !d.endsWith("localhost"));
  const out = new Set<string>();
  for (const b of bases) for (const p of SUPPORT_HOST_PREFIXES) if (`${p}.${b}` !== site) out.add(`https://${p}.${b}`);
  return [...out];
}
