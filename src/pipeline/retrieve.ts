import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { splitSentences, type Span } from "@/lib/text/sentences";

/**
 * Retrieval for one proposition:
 * 1. Full-text search over the project's chunks with the statement + attribute + value.
 * 2. Topic boost: pricing and plan-limit claims always include pricing pages; security
 *    claims always include legal and security pages.
 * 3. Spread: at most 3 chunks per page, at most 10 pages, about 6k tokens in total.
 * 4. Page order (selectPages): the project's extra evidence URLs that match the claim come
 *    first, then boosted pages, then the brand's own pages up to BRAND_PAGE_RESERVE, then the
 *    best remaining pages of any kind. Third-party pages (often from web-search citations) can
 *    therefore never crowd the brand's pages out.
 */

export const MAX_CHUNKS_PER_PAGE = 3;
/** Pages the judge sees per claim. */
export const MAX_PAGES = 10;
/** Of those, slots kept for the brand's own pages when there are that many. */
export const BRAND_PAGE_RESERVE = 6;
export const MAX_CHARS = 24_000; // ≈ 6k tokens

export type PageCandidate = {
  pageId: string;
  score: number;
  boosted: boolean;
  isBrand: boolean;
  /** An extra evidence URL from Settings. */
  isExtra: boolean;
  /** Carried a supports or contradicts quote in this claim's previous check. */
  isPrevious?: boolean;
  /** Found for this claim by claim-driven discovery. */
  isDiscovered?: boolean;
};

/**
 * Which pages the judge sees, in order (earlier pages also get the excerpt budget first):
 * 1. on a re-check, the pages that carried the previous verdict, so new pages never push out
 *    the evidence that settled the claim before;
 * 2. extra evidence URLs from Settings that match the claim at all;
 * 3. pages found for this claim by claim-driven discovery, in the slots left;
 * 4. topic-boosted pages, then brand pages up to BRAND_PAGE_RESERVE, then the rest by score.
 */
export function selectPages(candidates: PageCandidate[], maxPages = MAX_PAGES, brandReserve = BRAND_PAGE_RESERVE): PageCandidate[] {
  const byScore = [...candidates].sort((a, b) => b.score - a.score);
  const picked: PageCandidate[] = [];
  const take = (c: PageCandidate) => {
    if (picked.length < maxPages && !picked.includes(c)) picked.push(c);
  };
  byScore.filter((c) => c.isPrevious).forEach(take);
  byScore.filter((c) => c.isExtra).forEach(take);
  byScore.filter((c) => c.isDiscovered).forEach(take);
  byScore.filter((c) => c.boosted).forEach(take);
  for (const c of byScore.filter((x) => x.isBrand)) {
    if (picked.filter((x) => x.isBrand).length >= brandReserve) break;
    take(c);
  }
  byScore.forEach(take);
  return picked;
}

/** "https://www.Netlify.com/blog/x/" → "netlify.com/blog/x", for matching extra evidence URLs. */
export function normalizeUrl(u: string): string {
  try {
    const x = new URL(u.trim());
    return (x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname).replace(/\/+$/, "");
  } catch {
    return u.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  }
}

const STOPWORDS = new Set(
  "a an and are as at be by can does for from has have in is it its of on or per the to with without your you than that this which up".split(" "),
);

export function queryTerms(texts: Array<string | null | undefined>, exclude: string[] = []): string[] {
  const ex = new Set(exclude.map((w) => w.toLowerCase()));
  const terms = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const raw of t.toLowerCase().split(/[^\p{L}\p{N}.$]+/u)) {
      const w = raw.replace(/^[.$]+|[.]+$/g, "");
      if (w.length < 2 || STOPWORDS.has(w) || ex.has(w)) continue;
      terms.add(w);
    }
  }
  return [...terms].slice(0, 24);
}

export type RetrievedPage = {
  pageId: string;
  url: string;
  pageType: string;
  isBrand: boolean;
  tier: number | null;
  date: Date | null;
  text: string;
  /** Merged excerpt ranges in pages.text. */
  excerpts: Array<{ start: number; end: number; text: string }>;
  /** Sentences inside the excerpts: the candidates for quote repair. */
  sentences: Span[];
  boosted: boolean;
  score: number;
};

type ChunkRow = { id: string; page_id: string; idx: number; start_offset: number; end_offset: number; rank: number };

export async function retrieve(
  projectId: string,
  prop: { statement: string; attribute: string; value: string | null; topic: string },
  brandWords: string[] = [],
  extraUrls: string[] = [],
  opts: {
    /** Quotes that carried the claim's previous verdict (supports or contradicts, current or past). */
    previous?: Array<{ pageId: string; start: number; end: number }>;
    /** Pages found for this claim by claim-driven discovery. */
    discoveredUrls?: string[];
  } = {},
): Promise<RetrievedPage[]> {
  const terms = queryTerms([prop.statement, prop.attribute, prop.value], brandWords);
  const q = terms.join(" or ");
  const hits: ChunkRow[] = q
    ? [
        ...(await db().execute<ChunkRow>(sql`
          select c.id, c.page_id, c.idx, c.start_offset, c.end_offset,
                 ts_rank_cd(c.tsv, websearch_to_tsquery('english', ${q})) as rank
          from page_chunks c join pages p on p.id = c.page_id
          where p.project_id = ${projectId} and p.fetch_status = 'ok'
            and c.tsv @@ websearch_to_tsquery('english', ${q})
          order by rank desc
          limit 120`)),
      ]
    : [];

  // Extra evidence URLs from Settings: search their chunks separately, so a weak match is not
  // lost behind the 120 best chunks of the whole project.
  // Discovered pages are searched the same way, but rank after the user's own URLs.
  let okPages: Array<{ id: string; url: string; finalUrl: string | null }> | null = null;
  const pageIdsFor = async (urls: string[]) => {
    const set = new Set(urls.map(normalizeUrl).filter(Boolean));
    if (!set.size || !q) return [];
    okPages ??= await db()
      .select({ id: schema.pages.id, url: schema.pages.url, finalUrl: schema.pages.finalUrl })
      .from(schema.pages)
      .where(and(eq(schema.pages.projectId, projectId), eq(schema.pages.fetchStatus, "ok")));
    const ids = okPages.filter((r) => set.has(normalizeUrl(r.url)) || (r.finalUrl && set.has(normalizeUrl(r.finalUrl)))).map((r) => r.id);
    if (ids.length) {
      const seen = new Set(hits.map((h) => h.id));
      const extra = await db().execute<ChunkRow>(sql`
        select c.id, c.page_id, c.idx, c.start_offset, c.end_offset,
               ts_rank_cd(c.tsv, websearch_to_tsquery('english', ${q})) as rank
        from page_chunks c
        where c.page_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
          and c.tsv @@ websearch_to_tsquery('english', ${q})`);
      for (const h of extra) if (!seen.has(h.id)) hits.push(h);
    }
    return ids;
  };
  const extraPageIds = await pageIdsFor(extraUrls);
  const discoveredPageIds = await pageIdsFor(opts.discoveredUrls ?? []);

  // Pages behind the previous verdict: always include the chunks that hold those quotes,
  // ranked first on their page, so the judge sees the same sentences again.
  const previous = opts.previous ?? [];
  const previousPageIds = [...new Set(previous.map((p) => p.pageId))];
  if (previousPageIds.length) {
    const chunks = await db()
      .select({
        id: schema.pageChunks.id,
        page_id: schema.pageChunks.pageId,
        idx: schema.pageChunks.idx,
        start_offset: schema.pageChunks.startOffset,
        end_offset: schema.pageChunks.endOffset,
      })
      .from(schema.pageChunks)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageChunks.pageId))
      .where(and(inArray(schema.pageChunks.pageId, previousPageIds), eq(schema.pages.fetchStatus, "ok")));
    const holding = chunks.filter((c) => previous.some((p) => p.pageId === c.page_id && p.start < c.end_offset && c.start_offset < p.end));
    const seen = new Set(holding.map((c) => c.id));
    for (let i = hits.length - 1; i >= 0; i--) if (seen.has(hits[i].id)) hits.splice(i, 1);
    hits.push(...holding.map((c) => ({ ...c, rank: 1000 })));
  }

  // Topic boost.
  const boostTypes =
    prop.topic === "pricing" || prop.topic === "plans_limits"
      ? ["pricing"]
      : prop.topic === "security_compliance"
        ? ["legal"]
        : [];
  let boostPageIds: string[] = [];
  if (boostTypes.length || prop.topic === "security_compliance") {
    const rows = await db()
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.projectId, projectId),
          eq(schema.pages.fetchStatus, "ok"),
          eq(schema.pages.isBrand, true),
          prop.topic === "security_compliance"
            ? sql`(${schema.pages.pageType} = 'legal' or ${schema.pages.url} ilike '%security%' or ${schema.pages.url} ilike '%trust%')`
            : inArray(schema.pages.pageType, boostTypes as ["pricing"]),
        ),
      )
      .limit(4);
    boostPageIds = rows.map((r) => r.id);
  }

  // Boosted pages with no FTS hit still contribute their first chunks.
  const hitPages = new Set(hits.map((h) => h.page_id));
  const missingBoost = boostPageIds.filter((id) => !hitPages.has(id));
  if (missingBoost.length) {
    const extra = await db()
      .select({
        id: schema.pageChunks.id,
        page_id: schema.pageChunks.pageId,
        idx: schema.pageChunks.idx,
        start_offset: schema.pageChunks.startOffset,
        end_offset: schema.pageChunks.endOffset,
      })
      .from(schema.pageChunks)
      .where(and(inArray(schema.pageChunks.pageId, missingBoost), sql`${schema.pageChunks.idx} < ${MAX_CHUNKS_PER_PAGE}`));
    hits.push(...extra.map((e) => ({ ...e, rank: 0 })));
  }
  if (!hits.length) return [];

  // Group by page, keep the best chunks per page, rank pages.
  const byPage = new Map<string, ChunkRow[]>();
  for (const h of hits) {
    const list = byPage.get(h.page_id) ?? [];
    list.push(h);
    byPage.set(h.page_id, list);
  }
  const boostSet = new Set(boostPageIds);
  const extraIds = new Set(extraPageIds);
  const discoveredIds = new Set(discoveredPageIds);
  const previousIds = new Set(previousPageIds);
  const brandRows = await db()
    .select({ id: schema.pages.id, isBrand: schema.pages.isBrand })
    .from(schema.pages)
    .where(inArray(schema.pages.id, [...byPage.keys()]));
  const brandIds = new Set(brandRows.filter((r) => r.isBrand).map((r) => r.id));
  const scored = [...byPage.entries()].map(([pageId, list]) => {
    const top = [...list].sort((a, b) => Number(b.rank) - Number(a.rank)).slice(0, MAX_CHUNKS_PER_PAGE);
    return {
      pageId,
      top,
      score: top.reduce((s, c) => s + Number(c.rank), 0),
      boosted: boostSet.has(pageId),
      isBrand: brandIds.has(pageId),
      isExtra: extraIds.has(pageId),
      isDiscovered: discoveredIds.has(pageId),
      isPrevious: previousIds.has(pageId),
    };
  });
  const ranked = selectPages(scored) as typeof scored;

  const pageRows = await db()
    .select()
    .from(schema.pages)
    .where(inArray(schema.pages.id, ranked.map((r) => r.pageId)));
  const pagesById = new Map(pageRows.map((p) => [p.id, p]));

  let budget = MAX_CHARS;
  const out: RetrievedPage[] = [];
  for (const r of ranked) {
    const p = pagesById.get(r.pageId);
    if (!p?.text || budget <= 0) continue;
    // Merge overlapping or adjacent chunk ranges into excerpts.
    const ranges = r.top.map((c) => [c.start_offset, c.end_offset] as [number, number]).sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const rg of ranges) {
      const last = merged[merged.length - 1];
      if (last && rg[0] <= last[1] + 1) last[1] = Math.max(last[1], rg[1]);
      else merged.push([rg[0], rg[1]]);
    }
    const excerpts: RetrievedPage["excerpts"] = [];
    for (const [s, e] of merged) {
      if (budget <= 0) break;
      const end = Math.min(e, s + budget);
      excerpts.push({ start: s, end, text: p.text.slice(s, end) });
      budget -= end - s;
    }
    const sentences = splitSentences(p.text).filter((sn) => excerpts.some((x) => sn.start >= x.start && sn.end <= x.end));
    out.push({
      pageId: p.id,
      url: p.finalUrl ?? p.url,
      pageType: p.pageType,
      isBrand: p.isBrand,
      tier: p.tier,
      date: p.modifiedAt ?? p.publishedAt ?? p.lastModified ?? p.sitemapLastmod ?? null,
      text: p.text,
      excerpts,
      sentences,
      boosted: r.boosted,
      score: r.score,
    });
  }
  return out;
}
