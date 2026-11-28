import { FRESHNESS_MARGIN_DAYS } from "./authority";

/**
 * Pure rules: verified quotes → verdict per source → outcome for the proposition.
 *
 * Everything here is about the affirmative proposition. A claim with polarity
 * "denies" inverts the outcome with invertOutcome().
 */

export type Stance = "supports" | "contradicts" | "related";
export type Hint = "toward_true" | "toward_false" | "none";
export type AsOf = "current" | "past";
export type SourceVerdict = "supports" | "contradicts" | "mixed" | "nothing_relevant";
export type Outcome = "confirmed" | "conflicting" | "inconclusive";
export type Leaning = "leans_confirmed" | "leans_conflicting";
export type Polarity = "affirms" | "denies";

export type QuoteLike = { stance: Stance; asOf: AsOf; hint?: Hint };

/** Verdict for one page, from its verified quotes. Only current quotes count. */
export function sourceVerdict(quotes: QuoteLike[]): SourceVerdict {
  const cur = quotes.filter((q) => q.asOf === "current");
  const sup = cur.filter((q) => q.stance === "supports").length;
  const con = cur.filter((q) => q.stance === "contradicts").length;
  if (sup > 0 && con === 0) return "supports";
  if (con > 0 && sup === 0) return "contradicts";
  if (sup > 0 && con > 0) return "mixed";
  return "nothing_relevant";
}

export type SourceInput = {
  pageId: string;
  url: string;
  pageType: string;
  isBrand: boolean;
  tier: number | null;
  date: Date | null;
  verdict: SourceVerdict;
  quotes: QuoteLike[];
};

export type OutcomeResult = {
  outcome: Outcome;
  leaning: Leaning | null;
  brandInconsistent: boolean;
  decidingPageId: string | null;
  decidingTier: number | null;
  explanation: string;
};

const DAY = 86400_000;

export function decideOutcome(sources: SourceInput[]): OutcomeResult {
  const brand = sources.filter((s) => s.isBrand && s.tier !== null && s.verdict !== "nothing_relevant");

  if (brand.length > 0) {
    const tier = Math.min(...brand.map((s) => s.tier!));
    const atTier = brand.filter((s) => s.tier === tier);

    // A higher tier that covers the topic (current "related" quotes) without settling it blocks
    // lower tiers: a blog alone can't confirm what the pricing pages leave open. The lower
    // tier only gives a lean. A higher tier with no quotes at all doesn't block.
    const coveringTiers = sources
      .filter((s) => s.isBrand && s.tier !== null && s.tier < tier && s.verdict === "nothing_relevant")
      .filter((s) => s.quotes.some((q) => q.asOf === "current" && q.stance === "related"))
      .map((s) => s.tier!);
    if (coveringTiers.length) {
      const higher = Math.min(...coveringTiers);
      const verdicts = new Set(atTier.map((s) => s.verdict));
      const leaning: Leaning | null =
        verdicts.size === 1 && verdicts.has("supports") ? "leans_confirmed" : verdicts.size === 1 && verdicts.has("contradicts") ? "leans_conflicting" : null;
      const higherTypes = [...new Set(sources.filter((s) => s.isBrand && s.tier === higher && s.verdict === "nothing_relevant").map((s) => s.pageType))];
      const lowerTypes = [...new Set(atTier.map((s) => s.pageType))];
      const verb = leaning === "leans_conflicting" ? "contradict" : leaning === "leans_confirmed" ? "confirm" : "settle";
      return {
        outcome: "inconclusive",
        leaning,
        brandInconsistent: false,
        decidingPageId: null,
        decidingTier: null,
        explanation:
          `${cap(plural(higherTypes))} cover this topic but don't settle it; the ${plural(lowerTypes, atTier.length)} alone can't ${verb} it. ` +
          atTier.map((s) => `${shortUrl(s.url)} ${verdictWord(s.verdict)}`).join("; ") +
          ". Mark this claim to settle it.",
      };
    }
    const verdicts = new Set(atTier.map((s) => s.verdict));

    if (verdicts.size === 1 && (verdicts.has("supports") || verdicts.has("contradicts"))) {
      const outcome: Outcome = verdicts.has("supports") ? "confirmed" : "conflicting";
      const deciding = newest(atTier);
      return {
        outcome,
        leaning: null,
        brandInconsistent: false,
        decidingPageId: deciding.pageId,
        decidingTier: tier,
        explanation: explain(outcome, sources, deciding),
      };
    }

    // The deciding tier disagrees with itself (or a page is mixed). A clearly newer,
    // unambiguous page wins; otherwise the brand site is inconsistent.
    const dated = atTier.every((s) => s.date !== null);
    if (dated) {
      const sorted = [...atTier].sort((a, b) => b.date!.getTime() - a.date!.getTime());
      const top = sorted[0];
      const others = sorted.filter((s) => s.verdict !== top.verdict);
      const clearlyNewer = others.every((o) => top.date!.getTime() - o.date!.getTime() > FRESHNESS_MARGIN_DAYS * DAY);
      if (top.verdict !== "mixed" && clearlyNewer && others.length > 0) {
        const outcome: Outcome = top.verdict === "supports" ? "confirmed" : "conflicting";
        return {
          outcome,
          leaning: null,
          brandInconsistent: false,
          decidingPageId: top.pageId,
          decidingTier: tier,
          explanation: explain(outcome, sources, top, "the newest page at this tier decides"),
        };
      }
    }
    return {
      outcome: "conflicting",
      leaning: null,
      brandInconsistent: true,
      decidingPageId: null,
      decidingTier: tier,
      explanation:
        `The brand site disagrees with itself at tier ${tier}: ` +
        atTier.map((s) => `${shortUrl(s.url)} ${verdictWord(s.verdict)}`).join("; ") +
        ". Mark this claim to settle it.",
    };
  }

  // No relevant brand page. Third-party evidence only gives a lean.
  const third = sources.filter((s) => !s.isBrand && s.verdict !== "nothing_relevant");
  if (third.length > 0) {
    const sup = third.filter((s) => s.verdict === "supports").length;
    const con = third.filter((s) => s.verdict === "contradicts").length;
    const leaning: Leaning | null = sup > con ? "leans_confirmed" : con > sup ? "leans_conflicting" : null;
    return {
      outcome: "inconclusive",
      leaning,
      brandInconsistent: false,
      decidingPageId: null,
      decidingTier: null,
      explanation:
        "No brand page settles this. Third-party pages: " +
        third.map((s) => `${shortUrl(s.url)} ${verdictWord(s.verdict)}`).join("; ") +
        ".",
    };
  }

  // Nothing anywhere. Related quotes with hints can still give a lean.
  const hints = sources.flatMap((s) => s.quotes).filter((q) => q.stance === "related");
  const t = hints.filter((q) => q.hint === "toward_true").length;
  const f = hints.filter((q) => q.hint === "toward_false").length;
  const leaning: Leaning | null = t > f ? "leans_confirmed" : f > t ? "leans_conflicting" : null;
  const pastOnly = sources.some((s) => s.quotes.some((q) => q.asOf === "past" && q.stance !== "related"));
  return {
    outcome: "inconclusive",
    leaning,
    brandInconsistent: false,
    decidingPageId: null,
    decidingTier: null,
    explanation:
      sources.length === 0
        ? "No relevant evidence was found."
        : pastOnly
          ? "Only past statements were found; nothing current settles this."
          : "No page says this is true or false.",
  };
}

/** ["pricing"] → "pricing pages"; ["blog"] with one page → "blog page"; two types → "pricing and docs pages". */
function plural(types: string[], count = 2): string {
  const t = types.length ? types : ["brand"];
  const joined = t.length > 1 ? `${t.slice(0, -1).join(", ")} and ${t[t.length - 1]}` : t[0];
  return `${joined} ${count === 1 ? "page" : "pages"}`;
}

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

function newest(sources: SourceInput[]): SourceInput {
  return [...sources].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))[0];
}

function verdictWord(v: SourceVerdict): string {
  return v === "supports" ? "supports" : v === "contradicts" ? "contradicts" : v === "mixed" ? "is mixed" : "says nothing";
}

export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, "");
  } catch {
    return url;
  }
}

function describe(s: SourceInput): string {
  const date = s.date ? s.date.toISOString().slice(0, 10) : "undated";
  return `${shortUrl(s.url)} (${s.pageType} page, ${date})`;
}

/** Template explanation, never written by a model. */
function explain(outcome: Outcome, sources: SourceInput[], deciding: SourceInput, note?: string): string {
  const head = `${outcome === "confirmed" ? "Supported" : "Contradicted"} by ${describe(deciding)}`;
  const other = sources
    .filter((s) => s.pageId !== deciding.pageId && s.verdict !== "nothing_relevant")
    .slice(0, 3)
    .map((s) => `${describe(s)} ${verdictWord(s.verdict)}`);
  const past = sources.filter((s) => s.quotes.some((q) => q.asOf === "past" && q.stance !== "related"));
  const parts = [head + (note ? `; ${note}` : "") + "."];
  if (other.length) parts.push(`Also: ${other.join("; ")}.`);
  if (past.length) parts.push(`Past statements on ${past.map((s) => shortUrl(s.url)).join(", ")} were not counted.`);
  return parts.join(" ");
}

/** Outcome of a claim, given the outcome of its proposition and the claim's polarity. */
export function invertOutcome(outcome: Outcome | null, polarity: Polarity): Outcome | null {
  if (!outcome || polarity === "affirms") return outcome;
  if (outcome === "confirmed") return "conflicting";
  if (outcome === "conflicting") return "confirmed";
  return outcome;
}

export function invertLeaning(leaning: Leaning | null, polarity: Polarity): Leaning | null {
  if (!leaning || polarity === "affirms") return leaning;
  return leaning === "leans_confirmed" ? "leans_conflicting" : "leans_confirmed";
}
