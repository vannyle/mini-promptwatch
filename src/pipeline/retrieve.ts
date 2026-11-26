import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { splitSentences, type Span } from "@/lib/text/sentences";

/**
 * Retrieval for one proposition:
 * 1. Full-text search over the project's chunks with the statement + attribute + value.
 * 2. Topic boost: pricing and plan-limit claims always include pricing pages; security
 *    claims always include legal and security pages.
 * 3. Spread: at most 3 chunks per page, at most 10 pages, about 6k tokens in total.
 */

export const MAX_CHUNKS_PER_PAGE = 3;
export const MAX_PAGES = 10;
export const MAX_CHARS = 24_000; // ≈ 6k tokens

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
  const ranked = [...byPage.entries()]
    .map(([pageId, list]) => {
      const top = [...list].sort((a, b) => Number(b.rank) - Number(a.rank)).slice(0, MAX_CHUNKS_PER_PAGE);
      return { pageId, top, score: top.reduce((s, c) => s + Number(c.rank), 0), boosted: boostSet.has(pageId) };
    })
    .sort((a, b) => Number(b.boosted) - Number(a.boosted) || b.score - a.score)
    .slice(0, MAX_PAGES);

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
