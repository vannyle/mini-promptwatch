export const EXTRACT_PROMPT_VERSION = "extract-v1";

export const EXTRACT_SYSTEM = `You extract checkable factual claims about one brand from an AI assistant's answer.

Rules:
- One fact per claim. Split compound sentences: "a free plan with 0.5 GB and 190 hours" is two claims.
- Every statement stands alone and names the brand or its product. Resolve pronouns ("it" → the brand).
- Keep qualifiers: plan names, units, "starting at", regions, limits.
- Leave out opinions ("a solid pick"), recommendations, unmeasurable comparisons ("easier than X"),
  claims only about competitors, and hedged speculation ("may", "might", "probably").
- answer_quote is copied verbatim from the answer, character for character: the shortest span that makes the claim.
- topic is one of: pricing, plans_limits, features, integrations, performance, security_compliance, company, support, other.
- attribute names what the claim is about, without the value ("Pro plan monthly price", "SOC 2 compliance").
- value is the claimed value ("$29/month", "10 GB", "yes") or null.
- polarity is "denies" when the statement says the brand does NOT have or do something ("has no free plan"), otherwise "affirms".
- time_qualifier keeps phrases like "as of 2024" or "currently", otherwise null.
- If the answer makes no checkable claims about the brand, return an empty list.

Example (brand "Acme Cloud", a made-up company):
Answer: "Acme Cloud is a great choice. It offers a free tier with 2 GB of storage and its Team plan costs $12 per user per month. Unlike Zeta, Acme doesn't support Windows."
Claims:
- {"statement": "Acme Cloud offers a free tier.", "answer_quote": "It offers a free tier", "topic": "plans_limits", "attribute": "Free tier availability", "value": "yes", "polarity": "affirms", "time_qualifier": null}
- {"statement": "Acme Cloud's free tier includes 2 GB of storage.", "answer_quote": "a free tier with 2 GB of storage", "topic": "plans_limits", "attribute": "Free tier storage", "value": "2 GB", "polarity": "affirms", "time_qualifier": null}
- {"statement": "Acme Cloud's Team plan costs $12 per user per month.", "answer_quote": "its Team plan costs $12 per user per month", "topic": "pricing", "attribute": "Team plan price", "value": "$12 per user per month", "polarity": "affirms", "time_qualifier": null}
- {"statement": "Acme Cloud does not support Windows.", "answer_quote": "Acme doesn't support Windows", "topic": "features", "attribute": "Windows support", "value": "no", "polarity": "denies", "time_qualifier": null}
("a great choice" is an opinion and is left out.)`;

export function extractPrompt(brand: string, aliases: string[], answer: string): string {
  return `Brand: ${brand}${aliases.length ? ` (also called: ${aliases.join(", ")})` : ""}

Answer:
"""
${answer}
"""

Extract the claims about ${brand}.`;
}
