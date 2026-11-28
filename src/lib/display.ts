/**
 * Display helpers: turn stored identifiers into what a person reads.
 * Pure, so the rules are unit-tested; the components in src/components/ui.tsx use them.
 */

/** A page's name for display: its title (minus a " | Brand" suffix), else its last path segment. */
export function pageName(url: string, title?: string | null): string {
  // Drop a " | Brand" or " – Brand Docs" suffix; a hyphen inside a word ("Credit-based") stays.
  const t = (title ?? "").replace(/\s+[|·–—-]\s+[^|·–—]{1,40}$/, "").trim();
  if (t && t.length <= 90) return t;
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    return url;
  }
  const last = decodeURIComponent(path.split("/").filter(Boolean).pop() ?? "");
  if (!last) return hostOf(url);
  const words = last.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "https://www.netlify.com/pricing" → "netlify.com". */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Model excerpts for display: markdown emphasis, headings and table pipes removed, spaces
 * collapsed. The stored text is untouched (quotes are verified against it).
 */
export function plainExcerpt(text: string): string {
  return text
    .replace(/\*\*|__|`/g, "")
    .replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=\s|[.,;:!?)]|$)/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\s*\|\s*/g, " · ")
    .replace(/^[\s·]+|[\s·]+$/g, "")
    .replace(/(\s·)+\s/g, " · ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "1 claim", "3 claims". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

const PROVIDER_NAME: Record<string, string> = { anthropic: "Anthropic", google: "Google", openai: "OpenAI", perplexity: "Perplexity" };

/** "anthropic:claude-sonnet-5-5" → "anthropic"; a bare id → "". */
export function providerOf(ref: string): string {
  return ref.includes(":") ? ref.split(":")[0] : "";
}

export function providerName(provider: string): string {
  return PROVIDER_NAME[provider] ?? (provider ? provider.charAt(0).toUpperCase() + provider.slice(1) : "");
}

export type VerdictSource = { isBrand: boolean; pageType: string; verdict: string; date?: Date | null };

const TYPE_WORD: Record<string, string> = { pricing: "pricing page", docs: "docs page", legal: "legal page", faq: "FAQ page", blog: "blog post", changelog: "changelog entry", product: "product page", other: "page" };

/**
 * One plain sentence for the claim page: what the brand's pages say, strongest first.
 * "3 brand pages contradict this; a blog post supports it." Third-party pages only count
 * when no brand page has a verdict.
 */
export function verdictSentence(sources: VerdictSource[]): string {
  const decided = sources.filter((s) => s.verdict === "supports" || s.verdict === "contradicts" || s.verdict === "mixed");
  const brand = decided.filter((s) => s.isBrand);
  const pool = brand.length ? brand : decided;
  if (!pool.length) return "No page read for this claim says it is true or false.";
  const who = brand.length ? "brand" : "third-party";
  const part = (v: string, verb1: string, verbN: string) => {
    const list = pool.filter((s) => s.verdict === v);
    if (!list.length) return null;
    if (list.length === 1) return `${aOrAn(TYPE_WORD[list[0].pageType] ?? "page", who)} ${verb1}`;
    return `${list.length} ${who} pages ${verbN}`;
  };
  const parts = [
    part("contradicts", "contradicts it", "contradict it"),
    part("supports", "supports it", "support it"),
    part("mixed", "says both", "say both"),
  ].filter(Boolean) as string[];
  // Contradictions first when there are more of them; otherwise support first.
  const nC = pool.filter((s) => s.verdict === "contradicts").length;
  const nS = pool.filter((s) => s.verdict === "supports").length;
  if (nS > nC && parts.length > 1 && parts[0].includes("contradict")) parts.push(parts.shift()!);
  const s = parts.join("; ");
  return s.charAt(0).toUpperCase() + s.slice(1) + ".";
}

function aOrAn(word: string, who: string): string {
  const w = who === "brand" ? word : `third-party ${word}`;
  return `${/^[aeiouAEIOU]|^FAQ/.test(w) ? "an" : "a"} ${w}`;
}

/**
 * The verdict's reason for display. The stored explanation is kept when it states a rule's
 * reason in plain words (e.g. "Pricing pages cover this topic but don't settle it; …"); when it
 * is a list of URLs ("Supported by … Also: …"), a plain sentence is built from the sources.
 */
export function verdictReason(explanation: string | null | undefined, sources: VerdictSource[]): string {
  const first = (explanation ?? "").split(/(?<=\.)\s/)[0] ?? "";
  if (first && !/^(Supported|Contradicted) by /.test(first) && !/https?:|\.(com|io|dev|net|org)\//.test(first)) return first;
  return verdictSentence(sources);
}
