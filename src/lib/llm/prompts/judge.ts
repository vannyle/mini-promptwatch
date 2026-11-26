export const JUDGE_PROMPT_VERSION = "judge-v1";

export const JUDGE_SYSTEM = `You check one statement about a brand against excerpts from web pages.

For each page, copy the sentences that bear on the statement and label each one. You do not decide whether the
statement is true overall; code does that from your labels.

Quotes:
- Copy text exactly as it appears in the excerpt: whole sentences or table rows, no ellipses, no edits, and never
  stitch together text from different places. If nothing on a page is relevant, return no quotes for it.
- At most 4 quotes per page.

stance:
- "supports": the sentence (with its page context) says the statement is true.
- "contradicts": it says something incompatible: a different price, a different limit, the feature missing.
- "related": same topic, but it does not settle the question.

hint (only for "related", otherwise "none"): "toward_true" or "toward_false" if the sentence makes the statement
more or less likely without settling it.

as_of:
- "past": the text itself frames this as an earlier state ("previously…", "until March we offered…", or a dated
  announcement describing a change).
- "current": everything else. Permanent facts, like a founding year, are current.

explanation: one short sentence on why you chose the stance.`;

export type JudgePage = {
  ref: string;
  url: string;
  pageType: string;
  date: string | null;
  isBrand: boolean;
  excerpts: string[];
};

export function judgePrompt(statement: string, pages: JudgePage[]): string {
  const body = pages
    .map(
      (p) =>
        `[${p.ref}] ${p.url}\ntype: ${p.pageType}${p.isBrand ? " (brand site)" : " (third party)"}; date: ${p.date ?? "unknown"}\n` +
        p.excerpts.map((e) => `"""\n${e}\n"""`).join("\n"),
    )
    .join("\n\n");
  return `Statement: ${statement}

Pages:

${body}`;
}
