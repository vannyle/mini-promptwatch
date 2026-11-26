export const GROUP_PROMPT_VERSION = "group-v1";

export const GROUP_SYSTEM = `You decide whether a new claim about a brand is the same fact as an existing proposition.

Each proposition is a neutral, affirmative statement that can be true or false.

Answer with one decision:
- "same": the claim asserts the proposition (same subject, same attribute and the same value).
- "opposite": the claim asserts that the proposition is false. "Neon has no free plan" is opposite to "Neon has a free plan".
- "new": no candidate matches. Write new_statement as a neutral, affirmative statement of the fact
  (for "has no free plan", write "<Brand> has a free plan" and new_polarity "denies").

Same attribute with a different value is NOT the same: "Launch costs $19/month" and "Launch costs $5/month" are different propositions. Use "new".
Wording, plan-name casing and units written differently ("10GB" vs "10 GB") do not make a claim different.`;

export function groupPrompt(
  claim: { statement: string; attribute: string; value: string | null },
  candidates: Array<{ label: string; statement: string; attribute: string; value: string | null }>,
): string {
  const list = candidates.length
    ? candidates
        .map((c) => `${c.label}: ${c.statement}  [attribute: ${c.attribute}; value: ${c.value ?? "—"}]`)
        .join("\n")
    : "(none)";
  return `New claim: ${claim.statement}  [attribute: ${claim.attribute}; value: ${claim.value ?? "—"}]

Candidates:
${list}`;
}
