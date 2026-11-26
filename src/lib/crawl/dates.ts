import * as cheerio from "cheerio";

/**
 * Page dates, in order of preference:
 * 1. article:published_time / article:modified_time
 * 2. JSON-LD datePublished / dateModified
 * 3. <time datetime>
 * 4. Last-Modified header
 * 5. sitemap lastmod
 */

export type PageDates = {
  publishedAt: Date | null;
  modifiedAt: Date | null;
  lastModified: Date | null;
  /** The best single date to compare pages by. */
  effective: Date | null;
  source: "meta" | "json-ld" | "time" | "header" | "sitemap" | null;
};

export function parseDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const d = new Date(v.trim());
  if (Number.isNaN(d.getTime())) return null;
  // Reject obviously wrong dates (before the web, or far in the future).
  const y = d.getUTCFullYear();
  if (y < 1995 || d.getTime() > Date.now() + 2 * 86400_000) return null;
  return d;
}

function walkJsonLd(node: unknown, found: { published?: Date; modified?: Date }) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) walkJsonLd(n, found);
    return;
  }
  const o = node as Record<string, unknown>;
  found.published ??= parseDate(o.datePublished) ?? undefined;
  found.modified ??= parseDate(o.dateModified) ?? undefined;
  if (o["@graph"]) walkJsonLd(o["@graph"], found);
}

export function extractDates(
  html: string,
  opts: { lastModifiedHeader?: string | null; sitemapLastmod?: Date | null } = {},
): PageDates {
  const $ = cheerio.load(html);
  const metaPublished = parseDate(
    $("meta[property='article:published_time'], meta[name='article:published_time']").attr("content"),
  );
  const metaModified = parseDate(
    $(
      "meta[property='article:modified_time'], meta[name='article:modified_time'], meta[property='og:updated_time']",
    ).attr("content"),
  );

  const ld: { published?: Date; modified?: Date } = {};
  $("script[type='application/ld+json']").each((_, el) => {
    try {
      walkJsonLd(JSON.parse($(el).text()), ld);
    } catch {
      /* malformed JSON-LD is common; ignore it */
    }
  });

  const timeDates = $("time[datetime]")
    .toArray()
    .map((el) => parseDate($(el).attr("datetime")))
    .filter((d): d is Date => d !== null);
  const timeDate = timeDates.length ? new Date(Math.max(...timeDates.map((d) => d.getTime()))) : null;

  const lastModified = parseDate(opts.lastModifiedHeader ?? undefined);

  const publishedAt = metaPublished ?? ld.published ?? null;
  const modifiedAt = metaModified ?? ld.modified ?? null;

  let effective: Date | null = null;
  let source: PageDates["source"] = null;
  if (metaModified || metaPublished) {
    effective = metaModified ?? metaPublished;
    source = "meta";
  } else if (ld.modified || ld.published) {
    effective = ld.modified ?? ld.published ?? null;
    source = "json-ld";
  } else if (timeDate) {
    effective = timeDate;
    source = "time";
  } else if (lastModified) {
    effective = lastModified;
    source = "header";
  } else if (opts.sitemapLastmod) {
    effective = opts.sitemapLastmod;
    source = "sitemap";
  }
  return { publishedAt, modifiedAt: modifiedAt ?? (source === "time" ? timeDate : null), lastModified, effective, source };
}

/** The date used to compare pages: modified, then published, then header, then sitemap. */
export function effectiveDate(p: {
  modifiedAt?: Date | null;
  publishedAt?: Date | null;
  lastModified?: Date | null;
  sitemapLastmod?: Date | null;
}): Date | null {
  return p.modifiedAt ?? p.publishedAt ?? p.lastModified ?? p.sitemapLastmod ?? null;
}
