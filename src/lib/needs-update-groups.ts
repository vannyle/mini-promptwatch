import type { FlagRow } from "./queries";

/** One wrong fact on a page: the claim it causes and what the deciding page says instead. */
export type WrongFact = Pick<FlagRow, "flagId" | "propositionId" | "statement" | "reason" | "authoritativeQuote" | "authoritativeUrl" | "mentions">;

/** One sentence on the page, with every wrong fact it states. */
export type WrongSentence = { quoteId: string; quote: string; facts: WrongFact[] };

/** A brand page to update: its wrong sentences, and how many model mentions it affects. */
export type PageToUpdate = {
  pageId: string;
  pageUrl: string;
  pageTitle: string | null;
  pageType: string;
  sentences: WrongSentence[];
  facts: number;
  mentions: number;
};

/**
 * Groups Needs update flags by page, then by wrong sentence (one sentence can state several
 * wrong facts, e.g. "100 GB bandwidth, 300 build minutes"). Pages are sorted by the model
 * mentions they affect, then by number of facts.
 */
export function groupByPage(flags: FlagRow[]): PageToUpdate[] {
  const pages = new Map<string, PageToUpdate>();
  for (const f of flags) {
    let p = pages.get(f.pageId);
    if (!p) {
      p = { pageId: f.pageId, pageUrl: f.pageUrl, pageTitle: f.pageTitle, pageType: f.pageType, sentences: [], facts: 0, mentions: 0 };
      pages.set(f.pageId, p);
    }
    let s = p.sentences.find((x) => x.quote === f.quote);
    if (!s) {
      s = { quoteId: f.quoteId, quote: f.quote, facts: [] };
      p.sentences.push(s);
    }
    // The same claim flagged twice on one sentence counts once.
    if (s.facts.some((x) => x.propositionId === f.propositionId)) continue;
    s.facts.push({
      flagId: f.flagId,
      propositionId: f.propositionId,
      statement: f.statement,
      reason: f.reason,
      authoritativeQuote: f.authoritativeQuote,
      authoritativeUrl: f.authoritativeUrl,
      mentions: f.mentions,
    });
    p.facts++;
    p.mentions += f.mentions;
  }
  for (const p of pages.values()) {
    for (const s of p.sentences) s.facts.sort((a, b) => b.mentions - a.mentions);
    p.sentences.sort((a, b) => sum(b) - sum(a));
  }
  return [...pages.values()].sort((a, b) => b.mentions - a.mentions || b.facts - a.facts);
}

const sum = (s: WrongSentence) => s.facts.reduce((n, f) => n + f.mentions, 0);

/** "1 page · 2 wrong facts" */
export function pagesAndFacts(pages: PageToUpdate[]): string {
  const facts = pages.reduce((n, p) => n + p.facts, 0);
  return `${pages.length} page${pages.length === 1 ? "" : "s"} · ${facts} wrong fact${facts === 1 ? "" : "s"}`;
}
