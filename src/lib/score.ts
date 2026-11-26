import type { Outcome } from "./verdict";
import type { Mark } from "./needs-update";

/**
 * Accuracy score = mentions of confirmed claims ÷ all claim mentions.
 * A mention is one answer making one claim. Inconclusive claims stay in the
 * denominator. A user mark replaces the evidence outcome.
 *
 * Companion numbers:
 * - Verifiable accuracy = confirmed ÷ (confirmed + conflicting)
 * - Coverage = (confirmed + conflicting) ÷ all
 */

export type MentionInput = { model: string; outcome: Outcome | null; mark?: Mark | null };

export type ScoreNumbers = {
  mentions: number;
  confirmed: number;
  conflicting: number;
  inconclusive: number;
  accuracy: number | null;
  verifiableAccuracy: number | null;
  coverage: number | null;
};

export function effectiveOutcome(outcome: Outcome | null, mark?: Mark | null): Outcome {
  if (mark === "accurate") return "confirmed";
  if (mark === "inaccurate") return "conflicting";
  return outcome ?? "inconclusive";
}

function numbers(items: MentionInput[]): ScoreNumbers {
  let confirmed = 0;
  let conflicting = 0;
  let inconclusive = 0;
  for (const m of items) {
    const o = effectiveOutcome(m.outcome, m.mark);
    if (o === "confirmed") confirmed++;
    else if (o === "conflicting") conflicting++;
    else inconclusive++;
  }
  const all = items.length;
  const checked = confirmed + conflicting;
  return {
    mentions: all,
    confirmed,
    conflicting,
    inconclusive,
    accuracy: all ? confirmed / all : null,
    verifiableAccuracy: checked ? confirmed / checked : null,
    coverage: all ? checked / all : null,
  };
}

export function score(items: MentionInput[]): { overall: ScoreNumbers; byModel: Record<string, ScoreNumbers> } {
  const byModel: Record<string, MentionInput[]> = {};
  for (const m of items) (byModel[m.model] ??= []).push(m);
  return {
    overall: numbers(items),
    byModel: Object.fromEntries(Object.entries(byModel).map(([k, v]) => [k, numbers(v)])),
  };
}

/** Visibility = successful answers mentioning the brand ÷ successful answers. */
export function visibility(runs: Array<{ ok: boolean; mentionsBrand: boolean }>): number | null {
  const ok = runs.filter((r) => r.ok);
  if (!ok.length) return null;
  return ok.filter((r) => r.mentionsBrand).length / ok.length;
}
