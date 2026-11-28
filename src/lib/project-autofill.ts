import { z } from "zod";

/**
 * "Fill with AI" for the project form: what the model returns after reading the website,
 * and the checks applied in code before anything reaches the form.
 */
export const projectAutofillSchema = z.object({
  name: z.string().trim().min(1).max(100).describe("The brand name as the company writes it"),
  category: z.string().trim().min(2).max(80).describe("The market in 2–5 words, e.g. 'transactional email API'"),
  brandDomains: z.array(z.string().trim().min(3).max(100)).max(5).describe("The brand's own hostnames"),
  aliases: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(60),
        caseSensitive: z.boolean().describe("true only when the name is also a common word (e.g. Neon, Linear)"),
      }),
    )
    .max(6)
    .describe("Other names people use for the company or brand (not product or feature names); include the main name if it is a common word, marked case-sensitive"),
  competitors: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        domain: z.string().trim().max(100).nullable(),
        aliases: z.array(z.string().trim().min(1).max(60)).max(4),
      }),
    )
    .max(10)
    .describe("3–6 direct competitors: same category, same buyer, a product a buyer would pick instead of this one; most relevant first"),
});
export type ProjectAutofill = z.infer<typeof projectAutofillSchema>;

export type CompetitorSuggestion = { name: string; domain: string; aliases: string[]; source: string; named: boolean };
export type AutofillResult = {
  name: string;
  category: string;
  brandDomains: string[];
  aliases: Array<{ text: string; caseSensitive: boolean }>;
  competitors: CompetitorSuggestion[];
};
export type Page = { url: string; text: string };

/** "https://www.Resend.com/pricing" → "resend.com". */
export function hostOf(value: string): string {
  const v = value.trim().toLowerCase();
  if (!v) return "";
  try {
    return new URL(v.includes("://") ? v : `https://${v}`).hostname.replace(/^www\./, "");
  } catch {
    return v.replace(/^www\./, "").replace(/\/.*$/, "");
  }
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Same domain, or one is a subdomain of the other ("aws.amazon.com" and "amazon.com"). */
export function sameDomain(a: string, b: string): boolean {
  const x = hostOf(a);
  const y = hostOf(b);
  return !!x && !!y && (x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`));
}

/**
 * Product or feature names are not aliases: "Neon Console", "Acme CLI", "Stripe Dashboard".
 * An alias that is the brand name followed by one of these words is dropped.
 */
const SURFACE = /^(console|dashboard|app|apps|cli|sdk|sdks|api|apis|docs|studio|portal|platform|cloud|editor|extension|plugin|mobile)$/i;
export function isProductName(alias: string, brand: string): boolean {
  const a = alias.trim().toLowerCase();
  const b = brand.trim().toLowerCase();
  if (!b || !a.startsWith(`${b} `)) return false;
  const rest = a.slice(b.length + 1).trim().split(/\s+/);
  return rest.length <= 2 && rest.some((w) => SURFACE.test(w));
}

/** Fewer than three competitors: a short note asking for more by hand, else null. */
export function fewCompetitorsNote(n: number): string | null {
  if (n >= 3) return null;
  return n === 0 ? "No competitors found; add them by hand." : `Only ${n} found; add more by hand.`;
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, "");
  } catch {
    return url;
  }
}

/** Where a competitor came from: the first fetched page that names it, or the model's own knowledge. */
export function sourceFor(names: string[], pages: Page[]): { source: string; named: boolean } {
  for (const p of pages) {
    const text = p.text.toLowerCase();
    if (names.some((n) => n.trim().length >= 2 && new RegExp(`(^|[^\\p{L}\\p{N}])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{N}]|$)`, "u").test(text)))
      return { source: `named on ${shortUrl(p.url)}`, named: true };
  }
  return { source: "from the model's knowledge, please check", named: false };
}

/**
 * Cleans the model output: the website's host is always a brand domain; competitors that are
 * the brand itself (same name, alias or domain) are dropped, duplicates removed, at most 6 kept,
 * each with a source label; aliases that repeat the name are dropped unless case-sensitive.
 */
export function cleanAutofill(
  out: ProjectAutofill,
  websiteUrl: string,
  pages: Page[] = [],
  existing: Array<{ name: string; domain?: string | null }> = [],
): AutofillResult {
  const site = hostOf(websiteUrl);
  const domains = [...new Set([site, ...out.brandDomains.map(hostOf)].filter(Boolean))].slice(0, 5);
  const brandKeys = new Set([key(out.name), ...out.aliases.map((a) => key(a.text))]);
  const seen = new Set<string>(existing.map((e) => key(e.name)));
  // Domains already taken: the brand's own, existing competitors' and those kept so far.
  const taken = [...domains, ...existing.map((e) => e.domain ?? "").filter(Boolean)];
  const competitors = out.competitors
    .map((c) => ({ name: c.name.trim(), domain: c.domain ? hostOf(c.domain) : "", aliases: c.aliases.map((a) => a.trim()).filter(Boolean) }))
    .filter((c) => {
      const k = key(c.name);
      if (!k || brandKeys.has(k) || seen.has(k) || (c.domain && taken.some((d) => sameDomain(c.domain, d)))) return false;
      seen.add(k);
      if (c.domain) taken.push(c.domain);
      return true;
    })
    .slice(0, 6)
    .map((c) => ({ ...c, ...sourceFor([c.name, ...c.aliases], pages) }));
  const aliasSeen = new Set<string>();
  const aliases = out.aliases
    .map((a) => ({ text: a.text.trim(), caseSensitive: a.caseSensitive }))
    .filter((a) => {
      const k = key(a.text);
      if (!k || aliasSeen.has(k) || (k === key(out.name) && !a.caseSensitive) || isProductName(a.text, out.name)) return false;
      aliasSeen.add(k);
      return true;
    })
    .slice(0, 6);
  return { name: out.name.trim(), category: out.category.trim(), brandDomains: domains, aliases, competitors };
}

export type Change =
  | { kind: "competitor"; competitor: CompetitorSuggestion }
  | { kind: "alias"; alias: { text: string; caseSensitive: boolean } }
  | { kind: "category"; value: string; replaces: string | null }
  | { kind: "name"; value: string; replaces: string };

/**
 * For Settings: proposed changes only. Additions (competitors and aliases not already there, a
 * category when empty) are pre-ticked; anything that would replace an existing value is listed
 * but not ticked.
 */
export function changesFor(
  current: { name: string; category: string | null; aliases: string[]; competitors: Array<{ name: string; domain?: string | null }> },
  s: AutofillResult,
): Array<{ change: Change; ticked: boolean }> {
  const haveA = new Set(current.aliases.map(key));
  const haveC = new Set(current.competitors.map((c) => key(c.name)));
  const haveD = current.competitors.map((c) => c.domain ?? "").filter(Boolean);
  const out: Array<{ change: Change; ticked: boolean }> = [];
  for (const c of s.competitors)
    if (!haveC.has(key(c.name)) && !(c.domain && haveD.some((d) => sameDomain(c.domain, d))))
      out.push({ change: { kind: "competitor", competitor: c }, ticked: true });
  for (const a of s.aliases) if (!haveA.has(key(a.text)) && key(a.text) !== key(current.name)) out.push({ change: { kind: "alias", alias: a }, ticked: true });
  const cat = current.category?.trim() ?? "";
  if (!cat) out.push({ change: { kind: "category", value: s.category, replaces: null }, ticked: true });
  else if (key(cat) !== key(s.category)) out.push({ change: { kind: "category", value: s.category, replaces: cat }, ticked: false });
  if (key(s.name) !== key(current.name)) out.push({ change: { kind: "name", value: s.name, replaces: current.name }, ticked: false });
  return out;
}

/**
 * A string that changes whenever the saved settings change. The Settings form uses it as its
 * React key so client-side editors reset to the saved values after AI changes are applied.
 */
export function settingsVersion(p: {
  name: string;
  websiteUrl: string;
  category: string | null;
  brandDomains: string[];
  aliases: Array<{ text: string; caseSensitive: boolean }>;
  competitors: Array<{ name: string; domain?: string | null; aliases: Array<{ text: string }> }>;
  extraEvidenceUrls?: string[];
}): string {
  return JSON.stringify([p.name, p.websiteUrl, p.category, p.brandDomains, p.aliases, p.competitors, p.extraEvidenceUrls ?? []]);
}
