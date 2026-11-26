import type { AsOf, Outcome, Polarity, Stance } from "./verdict";

/**
 * "Needs update": brand pages that currently state something the established truth
 * contradicts. Pure.
 */

export type Mark = "accurate" | "inaccurate";

/**
 * The truth for the affirmative proposition: true, false, or unknown (null).
 * A user mark wins. Otherwise the evidence outcome, unless the brand site disagrees
 * with itself or there is only third-party evidence.
 */
export function propositionTruth(input: {
  outcome: Outcome | null;
  brandInconsistent: boolean;
  marks: Array<{ polarity: Polarity; mark: Mark }>;
}): { truth: boolean | null; source: "mark" | "evidence" | null } {
  const fromMarks = new Set(
    input.marks.map((m) => (m.mark === "accurate") === (m.polarity === "affirms")),
  );
  if (fromMarks.size === 1) return { truth: [...fromMarks][0], source: "mark" };
  if (fromMarks.size > 1) return { truth: null, source: null }; // contradictory marks
  if (input.brandInconsistent) return { truth: null, source: null };
  if (input.outcome === "confirmed") return { truth: true, source: "evidence" };
  if (input.outcome === "conflicting") return { truth: false, source: "evidence" };
  return { truth: null, source: null };
}

export type FlagQuote = {
  id: string;
  pageId: string;
  isBrand: boolean;
  tier: number | null;
  stance: Stance;
  asOf: AsOf;
};

export type Flag = { pageId: string; quoteId: string; authoritativeQuoteId: string | null; reason: string };

export function needsUpdate(input: {
  truth: boolean | null;
  truthSource: "mark" | "evidence" | null;
  quotes: FlagQuote[];
  decidingPageId: string | null;
  decidingTier: number | null;
  brandInconsistent: boolean;
}): Flag[] {
  const { truth } = input;
  if (truth === null) return [];
  const wrongStance: Stance = truth ? "contradicts" : "supports";
  const rightStance: Stance = truth ? "supports" : "contradicts";

  const current = input.quotes.filter((q) => q.asOf === "current");
  const authoritative =
    current.find((q) => q.pageId === input.decidingPageId && q.stance === rightStance) ??
    current
      .filter((q) => q.isBrand && q.stance === rightStance && q.tier !== null)
      .sort((a, b) => a.tier! - b.tier!)[0] ??
    null;

  const flags: Flag[] = [];
  for (const q of current) {
    if (!q.isBrand || q.tier === null) continue; // never flag third-party pages
    if (q.stance !== wrongStance) continue;
    // When the deciding tier disagrees with itself and only evidence decides, we do
    // not know which page is wrong, so its pages are not flagged.
    if (input.brandInconsistent && input.truthSource !== "mark" && q.tier === input.decidingTier) continue;
    flags.push({
      pageId: q.pageId,
      quoteId: q.id,
      authoritativeQuoteId: authoritative?.id ?? null,
      reason:
        input.truthSource === "mark"
          ? `States the opposite of what you marked as true.`
          : `Disagrees with the authoritative page${authoritative ? "" : " at the deciding tier"}.`,
    });
  }
  return flags;
}
