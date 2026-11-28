import { isHostOf } from "@/lib/authority";
import { canonicalUrl } from "@/lib/crawl/select-pages";

/**
 * "Cited sources": which websites the models link to when they answer the project's prompts,
 * grouped by site, and whether the pages they cite agree with what the brand's own site settles.
 * Pure: the page loads the rows and this groups them.
 */

export type CitedAnswer = { runId: string; model: string; citations: Array<{ url: string; title?: string }> };
export type CitedPage = { id: string; url: string; finalUrl: string | null; title: string | null; fetched: boolean };
/**
 * A fact a fetched page takes a side on: the page supports or contradicts the proposition,
 * and `truth` is what the brand's own site (or the user's mark) settled for it.
 */
export type PageFact = { pageId: string; propositionId: string; statement: string; verdict: "supports" | "contradicts"; truth: boolean };

export type SiteKind = "brand" | "competitor" | "other";

export type Disagreement = { propositionId: string; statement: string; says: "states" | "denies" };

export type CitedSitePage = {
  url: string;
  title: string | null;
  /** Answers that cite this page. */
  answers: number;
  pageId: string | null;
  fetched: boolean;
  agrees: number;
  disagrees: Disagreement[];
};

export type CitedSite = {
  host: string;
  kind: SiteKind;
  competitor: string | null;
  /** Answers that cite at least one page of this site. */
  answers: number;
  /** Citations: one per page per answer. */
  citations: number;
  byModel: Record<string, number>;
  pages: CitedSitePage[];
  agrees: number;
  disagrees: number;
};

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** One key per page: canonical URL, with "www." dropped so both spellings count as one page. */
export function pageKey(url: string): string {
  const u = canonicalUrl(url);
  return u.replace(/^(https?:\/\/)www\./i, "$1");
}

/**
 * Whether a page agrees with the settled fact: stating a false proposition or denying a true
 * one disagrees.
 */
export function sideOf(f: Pick<PageFact, "verdict" | "truth">): "agrees" | "disagrees" {
  return (f.verdict === "supports") === f.truth ? "agrees" : "disagrees";
}

export function citedSites(input: {
  answers: CitedAnswer[];
  brandDomains: string[];
  competitors: Array<{ name: string; domain?: string | null }>;
  pages: CitedPage[];
  facts: PageFact[];
}) {
  const pageByUrl = new Map<string, CitedPage>();
  for (const p of input.pages) {
    pageByUrl.set(pageKey(p.url), p);
    if (p.finalUrl) pageByUrl.set(pageKey(p.finalUrl), p);
  }
  const factsByPage = new Map<string, PageFact[]>();
  for (const f of input.facts) factsByPage.set(f.pageId, [...(factsByPage.get(f.pageId) ?? []), f]);

  type Acc = {
    host: string;
    kind: SiteKind;
    competitor: string | null;
    answers: Set<string>;
    citations: number;
    byModel: Map<string, Set<string>>;
    pages: Map<string, { key: string; url: string; title: string | null; answers: Set<string> }>;
  };
  const sites = new Map<string, Acc>();
  let citations = 0;
  let withCitations = 0;

  for (const a of input.answers) {
    const seen = new Set<string>();
    for (const c of a.citations) {
      const url = canonicalUrl(c.url);
      const key = pageKey(url);
      const host = hostOf(url);
      if (!host || seen.has(key)) continue;
      seen.add(key);
      let site = sites.get(host);
      if (!site) {
        const competitor = input.competitors.find((x) => x.domain && isHostOf(url, [x.domain]));
        const kind: SiteKind = isHostOf(url, input.brandDomains) ? "brand" : competitor ? "competitor" : "other";
        site = { host, kind, competitor: kind === "competitor" ? competitor!.name : null, answers: new Set(), citations: 0, byModel: new Map(), pages: new Map() };
        sites.set(host, site);
      }
      site.answers.add(a.runId);
      site.citations++;
      site.byModel.set(a.model, (site.byModel.get(a.model) ?? new Set()).add(a.runId));
      const page = site.pages.get(key) ?? { key, url, title: null, answers: new Set<string>() };
      page.answers.add(a.runId);
      page.title ||= c.title?.trim() || null;
      site.pages.set(key, page);
    }
    citations += seen.size;
    if (seen.size) withCitations++;
  }

  const out: CitedSite[] = [...sites.values()].map((s) => {
    const pages: CitedSitePage[] = [...s.pages.values()]
      .map((p) => {
        const stored = pageByUrl.get(p.key);
        // The brand's own pages are compared with each other on Needs update, not here.
        const facts = stored && s.kind !== "brand" ? (factsByPage.get(stored.id) ?? []) : [];
        const disagrees = facts
          .filter((f) => sideOf(f) === "disagrees")
          .map((f) => ({ propositionId: f.propositionId, statement: f.statement, says: f.verdict === "supports" ? ("states" as const) : ("denies" as const) }));
        return {
          url: p.url,
          title: stored?.title || p.title,
          answers: p.answers.size,
          pageId: stored?.id ?? null,
          fetched: stored?.fetched ?? false,
          agrees: facts.length - disagrees.length,
          disagrees,
        };
      })
      .sort((a, b) => b.answers - a.answers || a.url.localeCompare(b.url));
    return {
      host: s.host,
      kind: s.kind,
      competitor: s.competitor,
      answers: s.answers.size,
      citations: s.citations,
      byModel: Object.fromEntries([...s.byModel].map(([m, ids]) => [m, ids.size])),
      pages,
      agrees: pages.reduce((n, p) => n + p.agrees, 0),
      disagrees: pages.reduce((n, p) => n + p.disagrees.length, 0),
    };
  });
  out.sort((a, b) => b.answers - a.answers || b.citations - a.citations || a.host.localeCompare(b.host));

  const share = (k: SiteKind) => out.filter((s) => s.kind === k).reduce((n, s) => n + s.citations, 0);
  return {
    sites: out,
    totals: {
      answers: input.answers.length,
      withCitations,
      citations,
      brand: share("brand"),
      competitor: share("competitor"),
      other: share("other"),
      otherSites: out.filter((s) => s.kind === "other").length,
    },
  };
}
