import { z } from "zod";

/**
 * Prompt suggestions: instant templates (no model call) and the schema for model research.
 *
 * Groups say what a prompt measures:
 * - discovery: the buyer's question before they know any vendor. Never names the brand, a
 *   competitor or a brand-specific product, feature or term, so it measures visibility honestly
 *   ("does the model bring us up on its own?").
 * - comparison, alternatives: how the brand fares next to named competitors.
 * - pricing, features: questions about the brand itself; their answers carry the factual
 *   claims the fact check verifies.
 */

export const PROMPT_GROUPS = ["discovery", "comparison", "alternatives", "pricing", "features"] as const;
export type PromptGroup = (typeof PROMPT_GROUPS)[number];

export const GROUP_LABEL: Record<PromptGroup, string> = {
  discovery: "Discovery",
  comparison: "Comparison",
  alternatives: "Alternatives",
  pricing: "Pricing and plans",
  features: "Features and limits",
};

export const GROUP_HELP: Record<PromptGroup, string> = {
  discovery: "Never names the brand: measures whether models bring it up on their own.",
  comparison: "Brand versus a competitor: how the models weigh them.",
  alternatives: "Alternatives to a competitor: whether the brand is offered instead.",
  pricing: "Prices and plans: concrete claims the fact check can verify.",
  features: "Features and limits: concrete claims the fact check can verify.",
};

export type Suggestion = { text: string; group: PromptGroup; intent: string; reason: string; selected: boolean };

/** Templates from the brand, its competitors and a category ("transactional email API"). */
export function templatePrompts(input: { brand: string; competitors: string[]; category: string | null }): Suggestion[] {
  const { brand } = input;
  const cat = input.category?.trim() || "tool";
  const rivals = input.competitors.filter(Boolean).slice(0, 3);
  const out: Suggestion[] = [
    s(`What is the best ${cat} for a startup?`, "discovery", "Shortlist", "The most common way buyers start; shows whether the brand is recommended unprompted.", true),
    s(`Which ${cat} is easiest to set up for a small team?`, "discovery", "Shortlist", "A buying criterion question that never names the brand.", true),
    s(`What are the most reliable ${cat} options in 2026?`, "discovery", "Shortlist", "Reliability framing; competitors tend to appear here.", false),
    ...rivals.slice(0, 2).map((c, i) => s(`${brand} vs ${c}: which should I choose?`, "comparison", "Decide", `Head-to-head with ${c}; shows which side the models take.`, i === 0)),
    ...rivals.slice(0, 2).map((c, i) => s(`What are the best alternatives to ${c}?`, "alternatives", "Switch", `Buyers leaving ${c}; is ${brand} offered as the alternative?`, i === 0)),
    s(`How much does ${brand} cost? Is there a free plan?`, "pricing", "Price check", "Pricing claims are concrete and easy to check against the pricing page.", true),
    s(`What do ${brand}'s paid plans include and what are their limits?`, "pricing", "Plan fit", "Plan limits are where answers most often go out of date.", false),
    s(`What are ${brand}'s main features?`, "features", "Capability", "Feature claims the fact check can confirm or contradict.", true),
    s(`What are the limitations of ${brand}?`, "features", "Risk check", "Shows which weaknesses the models repeat, true or not.", true),
  ];
  return dedupe(out);
}

function s(text: string, group: PromptGroup, intent: string, reason: string, selected: boolean): Suggestion {
  return { text, group, intent, reason, selected };
}

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function dedupe(list: Suggestion[], existing: string[] = []): Suggestion[] {
  const seen = new Set(existing.map(norm));
  return list.filter((x) => {
    const k = norm(x.text);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** What the research model must return. */
export const suggestionsSchema = z.object({
  category: z.string().trim().min(2).max(80).describe("The market in 2–5 words, e.g. 'transactional email API'"),
  prompts: z
    .array(
      z.object({
        text: z.string().trim().min(8).max(300),
        group: z.enum(PROMPT_GROUPS),
        intent: z.string().trim().min(2).max(60),
        reason: z.string().trim().min(4).max(200),
      }),
    )
    .min(1)
    .max(20),
  brandTerms: z
    .array(z.string().trim().min(2).max(60))
    .max(20)
    .default([])
    .describe("Names only this brand uses: its products, features, plan names and coined terms"),
});
export type ResearchOutput = z.infer<typeof suggestionsSchema>;

/** True when the text names the brand (case-insensitive, word boundary). */
export function namesBrand(text: string, brand: string): boolean {
  const b = brand.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return b.length > 0 && new RegExp(`(^|[^\\p{L}\\p{N}])${b}([^\\p{L}\\p{N}]|$)`, "iu").test(text);
}

/**
 * Checks on the model's suggestions. A discovery prompt is dropped when it names the brand,
 * one of its aliases, a competitor, or a brand-specific term (product, feature, plan name):
 * any of those would tell the model which vendor to talk about and inflate visibility.
 * Duplicates of existing prompts are dropped, at most 15 are kept, and about eight are
 * pre-ticked, spread across groups.
 */
export function cleanSuggestions(
  out: ResearchOutput,
  brand: string,
  existing: string[],
  known: { aliases?: string[]; competitors?: string[] } = {},
): Suggestion[] {
  const vendorTerms = [brand, ...(known.aliases ?? []), ...(known.competitors ?? []), ...(out.brandTerms ?? [])].filter((t) => t.trim().length >= 2);
  const kept = dedupe(
    out.prompts
      .filter((p) => !(p.group === "discovery" && vendorTerms.some((t) => namesBrand(p.text, t))))
      .map((p) => ({ ...p, selected: false })),
    existing,
  ).slice(0, 15);
  return preselect(kept, 8);
}

/** Pre-ticks up to `n`, round-robin across groups so every group is represented. */
export function preselect(list: Suggestion[], n: number): Suggestion[] {
  const byGroup = PROMPT_GROUPS.map((g) => list.filter((x) => x.group === g));
  const picked = new Set<Suggestion>();
  for (let round = 0; picked.size < n && byGroup.some((g) => g.length > round); round++)
    for (const g of byGroup) if (g[round] && picked.size < n) picked.add(g[round]);
  return list.map((x) => ({ ...x, selected: picked.has(x) }));
}

/** Removes suggestions that duplicate existing prompts (for templates shown on a project with prompts). */
export function withoutExisting(list: Suggestion[], existing: string[]): Suggestion[] {
  return dedupe(list, existing);
}

/**
 * One line on what the prompt set is missing, or null when it covers the essentials:
 * at least one discovery prompt (not naming the brand) and at least one pricing or features prompt.
 */
export function coverageHint(prompts: Array<{ text: string; group: PromptGroup | null }>, brand: string): string | null {
  if (!prompts.length) return null;
  const discovery = prompts.filter((p) => (p.group ? p.group === "discovery" : !namesBrand(p.text, brand)));
  const factual = prompts.filter((p) => p.group === "pricing" || p.group === "features" || (!p.group && namesBrand(p.text, brand)));
  if (!discovery.length)
    return `Every prompt names ${brand}, so visibility will look perfect. Add discovery prompts that don't name it ("best … for …").`;
  if (!factual.length) return `No prompt asks about ${brand} itself, so there will be few claims to check. Add pricing or feature prompts.`;
  if (prompts.length < 5) return `Only ${prompts.length} prompt${prompts.length === 1 ? "" : "s"}: start with 8–15 for a stable picture.`;
  return null;
}
