import * as cheerio from "cheerio";
import { parseDate } from "./dates";

export type SitemapEntry = { url: string; lastmod: Date | null };
export type ParsedSitemap = { kind: "urlset" | "index"; entries: SitemapEntry[] };

export function parseSitemap(xml: string): ParsedSitemap {
  const $ = cheerio.load(xml, { xml: true });
  const isIndex = $("sitemapindex").length > 0;
  const tag = isIndex ? "sitemap" : "url";
  const entries: SitemapEntry[] = [];
  $(tag).each((_, el) => {
    const loc = $(el).children("loc").first().text().trim();
    if (!loc) return;
    entries.push({ url: loc, lastmod: parseDate($(el).children("lastmod").first().text()) });
  });
  return { kind: isIndex ? "index" : "urlset", entries };
}

/**
 * Read sitemaps breadth-first, following sitemap indexes, up to `maxSitemaps` files and
 * `maxUrls` URLs. `fetchText` is injected so tests can run without the network.
 */
export async function collectSitemapUrls(
  roots: string[],
  fetchText: (url: string) => Promise<string | null>,
  opts: { maxSitemaps?: number; maxUrls?: number } = {},
): Promise<SitemapEntry[]> {
  const maxSitemaps = opts.maxSitemaps ?? 12;
  const maxUrls = opts.maxUrls ?? 5000;
  const queue = [...roots];
  const seen = new Set<string>();
  const urls = new Map<string, SitemapEntry>();
  while (queue.length && seen.size < maxSitemaps && urls.size < maxUrls) {
    const sm = queue.shift()!;
    if (seen.has(sm)) continue;
    seen.add(sm);
    const body = await fetchText(sm);
    if (!body) continue;
    const parsed = parseSitemap(body);
    if (parsed.kind === "index") {
      // Prefer sitemaps that look like they hold marketing pages and docs.
      const sorted = [...parsed.entries].sort((a, b) => sitemapPriority(b.url) - sitemapPriority(a.url));
      for (const e of sorted) queue.push(e.url);
    } else {
      for (const e of parsed.entries) {
        if (urls.size >= maxUrls) break;
        if (!urls.has(e.url)) urls.set(e.url, e);
      }
    }
  }
  return [...urls.values()];
}

function sitemapPriority(url: string): number {
  const u = url.toLowerCase();
  if (/(pages|main|marketing|static|pricing)/.test(u)) return 3;
  if (/docs/.test(u)) return 2;
  if (/(blog|posts|changelog)/.test(u)) return 1;
  return 0;
}
