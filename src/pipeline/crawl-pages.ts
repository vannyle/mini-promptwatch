import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import pLimit from "p-limit";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { isHostOf, tierFor } from "@/lib/authority";
import { extractDates } from "@/lib/crawl/dates";
import { fetchPage, fetchText } from "@/lib/crawl/fetch";
import { htmlToText } from "@/lib/crawl/html-to-text";
import { pageTypeFor, type PageType } from "@/lib/crawl/page-type";
import { isAllowed, parseRobots, type Robots } from "@/lib/crawl/robots";
import { canonicalUrl, selectClaimDriven, selectFixedSet, supportOrigins } from "@/lib/crawl/select-pages";
import { collectSitemapUrls, type SitemapEntry } from "@/lib/crawl/sitemap";
import { chunkText } from "@/lib/text/chunks";
import { noProgress, type Progress } from "./jobs";

type Origin = (typeof schema.pageOriginEnum.enumValues)[number];

export const REFETCH_AFTER_MS = 24 * 3600_000;
export const CLIENT_RENDERED_CHARS = 200;
export const MAX_CITED_PAGES = 40;

const robotsCache = new Map<string, Promise<Robots | null>>();

async function robotsFor(url: string, ua: string): Promise<Robots | null> {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return null;
  }
  let p = robotsCache.get(origin);
  if (!p) {
    p = fetchText(`${origin}/robots.txt`, ua).then((body) => (body ? parseRobots(body, ua) : null));
    robotsCache.set(origin, p);
  }
  return p;
}

export function clearRobotsCache() {
  robotsCache.clear();
}

/** Upsert a page row; the first origin wins, except that "manual" is never overwritten. */
export async function ensurePage(projectId: string, url: string, origin: Origin, isBrand: boolean, sitemapLastmod: Date | null) {
  const [row] = await db()
    .insert(schema.pages)
    .values({ projectId, url, origin, isBrand, sitemapLastmod })
    .onConflictDoUpdate({
      target: [schema.pages.projectId, schema.pages.url],
      set: { sitemapLastmod: sql`coalesce(excluded.sitemap_lastmod, ${schema.pages.sitemapLastmod})` },
    })
    .returning();
  return row;
}

/** Fetch one page, store text, dates, type, tier and chunks. Never throws. */
export async function fetchAndStore(pageId: string, opts: { force?: boolean } = {}): Promise<string> {
  const [page] = await db().select().from(schema.pages).where(eq(schema.pages.id, pageId));
  if (!page) return "missing";
  if (!opts.force && page.fetchStatus === "ok" && page.fetchedAt && Date.now() - page.fetchedAt.getTime() < REFETCH_AFTER_MS) {
    return "fresh";
  }
  const ua = env().CRAWL_USER_AGENT;
  const robots = await robotsFor(page.url, ua);
  if (robots && !isAllowed(robots, page.url)) {
    await db()
      .update(schema.pages)
      .set({ fetchStatus: "robots_disallowed", fetchError: "robots.txt disallows this URL", fetchedAt: new Date() })
      .where(eq(schema.pages.id, page.id));
    return "robots_disallowed";
  }
  const r = await fetchPage(page.url, { userAgent: ua, etag: page.fetchStatus === "ok" ? page.etag : null });
  if (r.status === "not_modified") {
    await db().update(schema.pages).set({ fetchedAt: new Date() }).where(eq(schema.pages.id, page.id));
    return "not_modified";
  }
  if (r.status !== "ok" || !r.body) {
    await db()
      .update(schema.pages)
      .set({
        fetchStatus: r.status === "ok" ? "error" : r.status,
        fetchError: r.error,
        httpStatus: r.httpStatus,
        finalUrl: r.finalUrl,
        fetchedAt: new Date(),
      })
      .where(eq(schema.pages.id, page.id));
    return r.status;
  }

  const { title, text } = htmlToText(r.body);
  const dates = extractDates(r.body, { lastModifiedHeader: r.lastModified, sitemapLastmod: page.sitemapLastmod });
  const textHash = createHash("sha256").update(text).digest("hex");
  // The page type is set on the first successful fetch only, so an edit in the UI sticks.
  const pageType: PageType = page.fetchedAt && page.fetchStatus === "ok" ? page.pageType : pageTypeFor(r.finalUrl ?? page.url);
  const changed = textHash !== page.textHash;

  await db().transaction(async (tx) => {
    await tx
      .update(schema.pages)
      .set({
        fetchStatus: "ok",
        fetchError: null,
        httpStatus: r.httpStatus,
        finalUrl: r.finalUrl,
        etag: r.etag,
        title,
        text,
        textHash,
        probablyClientRendered: text.length < CLIENT_RENDERED_CHARS,
        fetchedAt: new Date(),
        lastModified: dates.lastModified,
        publishedAt: dates.publishedAt,
        modifiedAt: dates.modifiedAt,
        pageType,
        tier: tierFor(pageType, page.isBrand),
      })
      .where(eq(schema.pages.id, page.id));
    if (changed) {
      // Quote offsets point into the old text, so evidence from it no longer lines up.
      // Drop it and mark those checks as needing a re-run.
      const affected = await tx
        .selectDistinct({ checkId: schema.evidenceQuotes.checkId })
        .from(schema.evidenceQuotes)
        .where(eq(schema.evidenceQuotes.pageId, page.id));
      await tx.delete(schema.evidenceQuotes).where(eq(schema.evidenceQuotes.pageId, page.id));
      await tx.delete(schema.sourceVerdicts).where(eq(schema.sourceVerdicts.pageId, page.id));
      if (affected.length) {
        await tx
          .update(schema.checks)
          .set({ error: "A source page changed after this check. Re-run the check." })
          .where(inArray(schema.checks.id, affected.map((a) => a.checkId)));
      }
      await tx.delete(schema.pageChunks).where(eq(schema.pageChunks.pageId, page.id));
      const chunks = chunkText(text);
      if (chunks.length) {
        await tx.insert(schema.pageChunks).values(
          chunks.map((c) => ({ pageId: page.id, idx: c.idx, text: c.text, startOffset: c.start, endOffset: c.end })),
        );
      }
    }
  });
  return "ok";
}

/**
 * Decide which pages to fetch and fetch them:
 * 1. robots.txt, then sitemaps (indexes followed up to a limit), for the website and for
 *    its docs., help. and support. hosts when they exist
 * 2. a fixed set of about CRAWL_MAX_PAGES brand pages scored by path keywords,
 *    plus the homepage, /pricing and the project's seed URLs
 * 3. up to 10 more brand pages whose paths match claim attributes
 * 4. pages cited by the answers (brand or third party)
 */
export async function crawlProject(
  projectId: string,
  opts: { force?: boolean; progress?: Progress } = {},
): Promise<{ total: number; ok: number; failed: number; byStatus: Record<string, number> }> {
  const progress = opts.progress ?? noProgress;
  const [project] = await db().select().from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!project) throw new Error("project not found");
  const domains = project.brandDomains.length ? project.brandDomains : [new URL(project.websiteUrl).hostname];

  await progress.message("Reading robots.txt and sitemaps");
  const sitemap = await brandSitemap(project);
  const lastmod = new Map(sitemap.map((e) => [canonicalUrl(e.url), e.lastmod]));

  const fixed = selectFixedSet(project.websiteUrl, sitemap, env().CRAWL_MAX_PAGES, project.seedUrls);
  const attrs = await db()
    .selectDistinct({ a: schema.propositions.attribute })
    .from(schema.propositions)
    .where(eq(schema.propositions.projectId, projectId));
  const brandWords = [project.name, ...project.aliases.map((a) => a.text)].flatMap((s) => s.toLowerCase().split(/\W+/));
  const claimDriven = selectClaimDriven(sitemap, attrs.map((r) => r.a), new Set(fixed), 10, brandWords);

  const cited = await db().execute<{ url: string; n: number }>(sql`
    select c->>'url' as url, count(*)::int as n
    from runs r, jsonb_array_elements(r.citations) c
    where r.project_id = ${projectId} and r.status = 'ok'
    group by 1 order by n desc limit ${MAX_CITED_PAGES}`);

  const targets = new Map<string, { origin: Origin; isBrand: boolean }>();
  for (const u of fixed) targets.set(u, { origin: project.seedUrls.map(canonicalUrl).includes(u) ? "seed" : "sitemap", isBrand: true });
  for (const u of claimDriven) if (!targets.has(u)) targets.set(u, { origin: "claim", isBrand: true });
  for (const { url } of cited) {
    const u = canonicalUrl(url);
    if (!targets.has(u)) targets.set(u, { origin: "citation", isBrand: isHostOf(u, domains) });
  }
  // Pages added by hand are always refreshed too.
  const manual = await db()
    .select({ id: schema.pages.id, url: schema.pages.url })
    .from(schema.pages)
    .where(and(eq(schema.pages.projectId, projectId), eq(schema.pages.origin, "manual")));

  const rows = [];
  for (const [url, t] of targets) rows.push(await ensurePage(projectId, url, t.origin, t.isBrand, lastmod.get(url) ?? null));
  const ids = [...new Set([...rows.map((r) => r.id), ...manual.map((m) => m.id)])];

  await progress.setTotal(ids.length);
  await progress.message(`Fetching ${ids.length} page(s)`);
  const byStatus: Record<string, number> = {};
  const limit = pLimit(8); // fetchPage also limits to 4 per host
  await Promise.all(
    ids.map((id) =>
      limit(async () => {
        const s = await fetchAndStore(id, { force: opts.force });
        byStatus[s] = (byStatus[s] ?? 0) + 1;
        await progress.tick();
      }),
    ),
  );
  const ok = (byStatus.ok ?? 0) + (byStatus.fresh ?? 0) + (byStatus.not_modified ?? 0);
  return { total: ids.length, ok, failed: ids.length - ok, byStatus };
}

/**
 * The brand's sitemap URLs: the website's sitemaps plus those of its docs., help. and support.
 * hosts (docs and help often live on their own host, e.g. docs.netlify.com). Only brand hosts
 * are kept; URLs a host's robots.txt disallows are dropped.
 */
export async function brandSitemap(project: { websiteUrl: string; brandDomains: string[] }): Promise<SitemapEntry[]> {
  const ua = env().CRAWL_USER_AGENT;
  const domains = project.brandDomains.length ? project.brandDomains : [new URL(project.websiteUrl).hostname];
  const robots = await robotsFor(project.websiteUrl, ua);
  const roots = robots?.sitemaps.length ? robots.sitemaps : [new URL("/sitemap.xml", project.websiteUrl).toString()];
  let sitemap: SitemapEntry[] = [];
  try {
    sitemap = await collectSitemapUrls(roots, (u) => fetchText(u, ua));
  } catch (e) {
    console.error("sitemap read failed", e);
  }
  for (const origin of supportOrigins(project.websiteUrl, domains)) {
    const r = await robotsFor(`${origin}/`, ua);
    const smRoots = r?.sitemaps.length ? r.sitemaps : [`${origin}/sitemap.xml`];
    try {
      const extra = await collectSitemapUrls(smRoots, (u) => fetchText(u, ua), { maxSitemaps: 4, maxUrls: 2000 });
      sitemap.push(...extra.filter((e) => !r || isAllowed(r, e.url)));
    } catch {
      /* no sitemap on this host */
    }
  }
  return sitemap.filter((e) => isHostOf(e.url, domains));
}

/** Add one page by hand (Settings → Evidence pages) and fetch it. */
export async function addManualPage(projectId: string, url: string) {
  const [project] = await db().select().from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!project) throw new Error("project not found");
  const u = canonicalUrl(url);
  const domains = project.brandDomains.length ? project.brandDomains : [new URL(project.websiteUrl).hostname];
  const [row] = await db()
    .insert(schema.pages)
    .values({ projectId, url: u, origin: "manual", isBrand: isHostOf(u, domains) })
    .onConflictDoUpdate({ target: [schema.pages.projectId, schema.pages.url], set: { origin: "manual" } })
    .returning();
  await fetchAndStore(row.id, { force: true });
  return row.id;
}
