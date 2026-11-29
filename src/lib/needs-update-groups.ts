import type { FlagRow } from "./queries";

/** One wrong fact on a page: the claim it causes and what the deciding page says instead. */
export type WrongFact = Pick<
  FlagRow,
  | "flagId"
  | "propositionId"
  | "statement"
  | "reason"
  | "authoritativeQuote"
  | "authoritativeUrl"
  | "authoritativeTitle"
  | "authoritativePageId"
  | "authoritativePageType"
  | "mentions"
>;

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
      authoritativeTitle: f.authoritativeTitle,
      authoritativePageId: f.authoritativePageId,
      authoritativePageType: f.authoritativePageType,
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

/** What is correct instead: one deciding quote, and the wrong facts it settles. */
export type Correction = {
  quote: string | null;
  url: string | null;
  title: string | null;
  pageId: string | null;
  pageType: string | null;
  facts: WrongFact[];
};

/**
 * The wrong facts of one sentence grouped by the quote that settles them, so a deciding
 * sentence that corrects two facts is shown once. Facts with no deciding quote (marked wrong
 * by you) form their own group, last.
 */
export function corrections(s: WrongSentence): Correction[] {
  const out: Correction[] = [];
  for (const f of s.facts) {
    let c = out.find((x) => x.quote === f.authoritativeQuote && x.url === f.authoritativeUrl);
    if (!c) {
      c = { quote: f.authoritativeQuote, url: f.authoritativeUrl, title: f.authoritativeTitle, pageId: f.authoritativePageId, pageType: f.authoritativePageType, facts: [] };
      out.push(c);
    }
    c.facts.push(f);
  }
  return out.sort((a, b) => Number(a.quote === null) - Number(b.quote === null));
}

/** "your pricing page", "your docs and pricing pages": the kinds of page that settle a page's facts. */
export function authorityPhrase(p: PageToUpdate): string {
  const types = [...new Set(p.sentences.flatMap((s) => s.facts.map((f) => f.authoritativePageType)).filter((t): t is string => !!t))].sort();
  if (!types.length) return "your marks";
  const names = types.map((t) => (t === "faq" ? "FAQ" : t));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `your ${list} page${names.length === 1 ? "" : "s"}`;
}

/**
 * A plain-text brief for whoever edits the page: where, which sentence, and what is correct
 * with its source. Pasted into a ticket or a message as is.
 */
export function fixNotes(p: PageToUpdate): string {
  const lines = [`Please update ${p.pageTitle ? `"${p.pageTitle}" (${p.pageUrl})` : p.pageUrl}.`, ""];
  for (const s of p.sentences) {
    lines.push(`This sentence is out of date:`, `"${s.quote}"`, "");
    for (const c of corrections(s)) {
      const wrong = c.facts.map((f) => `- Wrong: ${f.statement}`);
      if (c.quote) lines.push(...wrong, `  Correct, per ${c.title ? `"${c.title}" ` : ""}(${c.url}):`, `  "${c.quote}"`, "");
      else lines.push(...wrong, "  Marked wrong in our fact check; no source quote.", "");
    }
  }
  return lines.join("\n").trimEnd();
}
