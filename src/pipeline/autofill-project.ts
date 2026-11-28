import { env } from "@/env";
import { fetchPage, fetchText } from "@/lib/crawl/fetch";
import { htmlToText } from "@/lib/crawl/html-to-text";
import { isAllowed, parseRobots } from "@/lib/crawl/robots";
import { callStructured } from "@/lib/llm/call";
import { cleanAutofill, projectAutofillSchema, type AutofillResult, type Page } from "@/lib/project-autofill";

const SYSTEM = `You help set up brand tracking in AI assistants. From a company's website text, fill in:
- name: the brand as the company writes it.
- category: the market in 2–5 words (e.g. "transactional email API", "serverless Postgres").
- brandDomains: the company's own hostnames you can see (main site, docs, app).
- aliases: only other names people use for the company or brand itself (a former name, the legal name, a common
  short form). NOT product, feature or app names ("Acme Console", "Acme CLI", "Acme Dashboard" are not aliases).
  If the main name is also an everyday English word (like Neon, Linear, Notion, Resend), always list the main name
  itself first with caseSensitive true; otherwise don't list it. Other aliases are caseSensitive false.
- competitors: 3–6 DIRECT competitors, with their main domain and other names. Direct means same category and same
  buyer: a product a buyer would pick instead of this one. A neighbouring tool doesn't count (for a transactional
  email API, a marketing-email tool like Mailchimp is not direct; for serverless Postgres, a generic cloud database
  service is only direct if it is the same kind of product). One entry per company: don't list two products
  of the same vendor. Prefer ones the pages name (comparison pages, "vs", "alternatives"), then add well-known
  direct competitors from your own knowledge to reach at least 3. Don't list the company itself or its own products.`;

const FAKE = {
  name: "Example",
  category: "example widgets",
  brandDomains: [],
  aliases: [],
  competitors: [{ name: "Fake Rival", domain: "fake-rival.example", aliases: [] }],
};

/** Links on the homepage most likely to name the category or competitors, same host only. */
export function candidateLinks(html: string, base: string): string[] {
  const origin = new URL(base).origin;
  const found = new Map<string, number>();
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    let u: URL;
    try {
      u = new URL(m[1], base);
    } catch {
      continue;
    }
    if (u.origin !== origin) continue;
    const path = u.pathname.toLowerCase();
    const score = /\/(compare|vs|alternatives?)(\/|-|$)|-vs-|\/vs\//.test(path) ? 3 : /\/pricing\/?$/.test(path) ? 2 : /\/about(-us)?\/?$/.test(path) ? 1 : 0;
    if (score) found.set(u.origin + u.pathname, Math.max(score, found.get(u.origin + u.pathname) ?? 0));
  }
  return [...found.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u);
}

/**
 * Reads the homepage and up to two linked pages (comparison, pricing, about), respecting
 * robots.txt, then makes one model call. If the site can't be read, the model answers from
 * the URL alone and `note` says so.
 */
export async function autofillFromWebsite(
  websiteUrl: string,
  existing: Array<{ name: string; domain?: string | null }> = [],
): Promise<AutofillResult & { read: string[]; note: string | null }> {
  // For the UI smoke test only: a fixed answer, no fetch and no model call.
  if (process.env.E2E_FAKE_AUTOFILL === "1") return { ...cleanAutofill(FAKE, websiteUrl, [], existing), read: [], note: "Test answer (E2E_FAKE_AUTOFILL)." };
  const ua = env().CRAWL_USER_AGENT;
  const origin = new URL(websiteUrl).origin;
  const robotsBody = await fetchText(`${origin}/robots.txt`, ua);
  const robots = robotsBody ? parseRobots(robotsBody, ua) : null;
  const allowed = (u: string) => !robots || isAllowed(robots, u);
  const pages: Page[] = [];
  let note: string | null = null;
  if (allowed(websiteUrl)) {
    const home = await fetchPage(websiteUrl, { userAgent: ua, timeoutMs: 12_000 });
    if (home.status === "ok" && home.body) {
      const text = htmlToText(home.body).text;
      pages.push({ url: home.finalUrl ?? websiteUrl, text: text.slice(0, 6000) });
      if (text.length < 200) note = "The homepage has almost no text without JavaScript, so the answer leans on the model's own knowledge.";
      const extra = candidateLinks(home.body, home.finalUrl ?? websiteUrl).filter(allowed).slice(0, 2);
      for (const u of extra) {
        const r = await fetchPage(u, { userAgent: ua, timeoutMs: 12_000 });
        if (r.status === "ok" && r.body) pages.push({ url: r.finalUrl ?? u, text: htmlToText(r.body).text.slice(0, 5000) });
      }
    } else note = `Couldn't read the website (${home.error ?? home.status}), so this comes from the model's own knowledge. Please check it.`;
  } else note = "robots.txt doesn't allow reading the homepage, so this comes from the model's own knowledge. Please check it.";

  const known = existing.length
    ? `Competitors already listed (suggest others, not these or other products of the same vendors): ${existing.map((e) => (e.domain ? `${e.name} (${e.domain})` : e.name)).join(", ")}`
    : "";
  const prompt = [`Website: ${websiteUrl}`, known, ...pages.map((p) => `--- Text of ${p.url} ---\n${p.text}`)].filter(Boolean).join("\n\n");
  const { output } = await callStructured({
    modelRef: env().EXTRACT_MODEL,
    schema: projectAutofillSchema,
    system: SYSTEM,
    prompt,
    // No project exists yet on the New project page; the call is still logged, without one.
    ctx: { purpose: "extract", projectId: null, refType: "project_autofill" },
    maxAttempts: 2,
    maxOutputTokens: 2000,
  });
  return { ...cleanAutofill(output, websiteUrl, pages, existing), read: pages.map((p) => p.url), note };
}
