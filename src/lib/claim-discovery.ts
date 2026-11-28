import { tierFor } from "@/lib/authority";
import { pageTypeFor } from "@/lib/crawl/page-type";

/**
 * Claim-driven page discovery: for a claim the evidence didn't settle, find the brand pages
 * most likely to settle it by matching the claim's key terms against page URLs and titles.
 * Pure: the pipeline step (src/pipeline/discover-for-claims.ts) does the fetching.
 */

/** New pages fetched per weak claim. */
export const DISCOVERY_PAGES_PER_CLAIM = 5;
/** New pages fetched per project in one re-check pass. */
export const DISCOVERY_PAGES_PER_PASS = 40;

const STOP = new Set(
  (
    "a an and are as at be by can does do for from has have in is it its of on or per the to with without your you than that this which up " +
    "all any each every only also just more most much many some such very via into onto over under about after before when while where who whom " +
    "offers offer includes include included including supports support allows allow lets let provides provide uses use using based built " +
    "plan plans tier free paid month monthly per user users team teams new old previous current default typical"
  ).split(" "),
);

export type ClaimTerms = {
  /** Multi-word names, slugged: "AI Gateway" → "ai-gateway", "Edge Functions" → "edge-functions". */
  phrases: string[];
  /** Single meaningful words, lowercased and roughly singular: "deploys" → "deploy". */
  words: string[];
  /** Numbers with their unit, for title matching: "15 credits". */
  quantities: string[];
};

const singular = (w: string) => (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Key terms of a claim: capitalised names (minus the brand), other content words, and
 * numbers with units. Brand words never count, so "Netlify Edge Functions" gives "edge-functions".
 */
export function claimTerms(statement: string, brandWords: string[] = []): ClaimTerms {
  const brand = new Set(brandWords.map((w) => w.toLowerCase()));
  const tokens = statement.match(/[A-Za-z][A-Za-z0-9.+-]*|\d[\d,.]*/g) ?? [];
  const phrases: string[] = [];
  // Runs of capitalised words (or all-caps like "AI"), split at brand words.
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 2) phrases.push(slug(run.join(" ")));
    run = [];
  };
  for (const t of tokens) {
    const isCap = /^[A-Z]/.test(t) && !brand.has(t.toLowerCase());
    if (isCap) run.push(t);
    else flush();
  }
  flush();
  // Lower-case noun pairs worth matching as a phrase: "production deploy", "split testing".
  const lower = tokens.map((t) => t.toLowerCase().replace(/[.,]+$/, ""));
  for (let i = 0; i + 1 < lower.length; i++) {
    const [a, b] = [lower[i], lower[i + 1]];
    if (/^\d/.test(a) || /^\d/.test(b) || STOP.has(a) || STOP.has(b) || brand.has(a) || brand.has(b) || a.length < 4 || b.length < 4) continue;
    if (/^[a-z]/.test(tokens[i]) || /^[a-z]/.test(tokens[i + 1])) phrases.push(slug(`${a} ${singular(b)}`));
  }
  const words = [
    ...new Set(
      lower
        .filter((w) => !/^\d/.test(w) && w.length >= 3 && !STOP.has(w) && !brand.has(w))
        .map(singular),
    ),
  ];
  const quantities = [...statement.matchAll(/(\d[\d,.]*)\s*([A-Za-z]+)/g)].map((m) => `${m[1]} ${m[2].toLowerCase()}`);
  return { phrases: [...new Set(phrases)], words, quantities };
}

export type PageCandidate = { url: string; title?: string | null };

/**
 * Scores a page for a claim: a phrase in the URL path (as a segment or inside one) counts most,
 * then words in path segments, then terms in the title. Generic pages score nothing.
 */
export function scorePage(terms: ClaimTerms, page: PageCandidate): number {
  let path = "";
  try {
    path = new URL(page.url).pathname.toLowerCase();
  } catch {
    return 0;
  }
  const segs = path.split("/").filter(Boolean);
  const pieces = segs.flatMap((s) => s.split(/[-_.]/)).filter(Boolean).map(singular);
  const title = (page.title ?? "").toLowerCase();
  let score = 0;
  for (const p of terms.phrases) {
    if (segs.some((s) => s === p || s.includes(p) || singular(s) === p)) score += 10;
    else if (title.includes(p.replace(/-/g, " "))) score += 6;
  }
  for (const w of terms.words) {
    if (pieces.includes(w)) score += 3;
    else if (title && new RegExp(`\\b${w}`).test(title)) score += 1;
  }
  for (const q of terms.quantities) if (title.includes(q)) score += 2;
  if (score <= 0) return 0;
  // Prefer authoritative page types (docs, pricing) over blog posts and changelogs, and
  // shallow paths over deep ones.
  const tier = tierFor(pageTypeFor(page.url), true);
  return score + (tier === 1 ? 2 : tier === 3 ? -2 : 0) - Math.max(0, segs.length - 4) * 0.5;
}

/** The best-matching pages for a claim, best first, skipping URLs in `exclude`. */
export function matchPages(terms: ClaimTerms, pages: PageCandidate[], limit = DISCOVERY_PAGES_PER_CLAIM, exclude: Set<string> = new Set()): PageCandidate[] {
  return pages
    .filter((p) => !exclude.has(p.url))
    .map((p) => ({ p, s: scorePage(terms, p) }))
    .filter((x) => x.s >= 3)
    .sort((a, b) => b.s - a.s || a.p.url.length - b.p.url.length)
    .slice(0, limit)
    .map((x) => x.p);
}

/** Which weak claims a re-check pass covers. */
export type WeakScope = "all" | "inconclusive" | "inconclusive-and-single-conflicting";

/**
 * Filters weak claims by scope. `why` is "leans confirmed", "leans conflicting", "inconclusive",
 * or "<outcome>, one deciding page".
 */
export function selectWeak<T extends { why: string }>(weak: T[], scope: WeakScope): T[] {
  if (scope === "all") return weak;
  return weak.filter((w) => {
    const single = w.why.endsWith("one deciding page");
    if (!single) return true;
    return scope === "inconclusive-and-single-conflicting" && w.why.startsWith("conflicting");
  });
}
