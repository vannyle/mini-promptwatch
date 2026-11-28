import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { claimTerms, DISCOVERY_PAGES_PER_CLAIM, DISCOVERY_PAGES_PER_PASS, matchPages, type PageCandidate } from "@/lib/claim-discovery";
import { canonicalUrl } from "@/lib/crawl/select-pages";
import { brandSitemap, ensurePage, fetchAndStore } from "./crawl-pages";
import { latestChecks } from "./judge-claims";

export type WeakClaim = { propositionId: string; statement: string; why: string };

/**
 * Claims the evidence didn't settle well: Inconclusive (with or without a lean), or decided by
 * a single page at the deciding tier. These are the ones worth a second look with more pages.
 */
export async function weakClaims(projectId: string): Promise<WeakClaim[]> {
  const props = await db()
    .select({ id: schema.propositions.id, statement: schema.propositions.statement })
    .from(schema.propositions)
    .where(eq(schema.propositions.projectId, projectId));
  const latest = await latestChecks(props.map((p) => p.id));
  const checks = [...latest.values()].filter((c) => !c.error && c.outcome);
  const verdicts = checks.length
    ? await db()
        .select({ checkId: schema.sourceVerdicts.checkId, verdict: schema.sourceVerdicts.verdict, tier: schema.pages.tier, isBrand: schema.pages.isBrand, pageId: schema.pages.id })
        .from(schema.sourceVerdicts)
        .innerJoin(schema.pages, eq(schema.sourceVerdicts.pageId, schema.pages.id))
        .where(inArray(schema.sourceVerdicts.checkId, checks.map((c) => c.id)))
    : [];
  const out: WeakClaim[] = [];
  for (const p of props) {
    const c = latest.get(p.id);
    if (!c || c.error || !c.outcome) continue;
    if (c.outcome === "inconclusive") {
      out.push({ propositionId: p.id, statement: p.statement, why: c.leaning ? c.leaning.replace("_", " ") : "inconclusive" });
      continue;
    }
    const deciding = verdicts.find((v) => v.checkId === c.id && v.pageId === c.decidingPageId);
    if (!deciding?.tier) continue;
    const atTier = verdicts.filter((v) => v.checkId === c.id && v.isBrand && v.tier === deciding.tier && (v.verdict === "supports" || v.verdict === "contradicts"));
    if (atTier.length === 1) out.push({ propositionId: p.id, statement: p.statement, why: `${c.outcome}, one deciding page` });
  }
  return out;
}

/**
 * For each weak claim, find brand pages whose URL or title matches its key terms (across all
 * brand hosts, docs included), fetch up to DISCOVERY_PAGES_PER_CLAIM new ones (robots.txt is
 * respected by fetchAndStore), at most DISCOVERY_PAGES_PER_PASS for the project, and return
 * the matching URLs per claim so retrieval puts them in front of the judge.
 */
export async function discoverForClaims(
  projectId: string,
  claims: WeakClaim[],
  opts: { perClaim?: number; perPass?: number; log?: (m: string) => void } = {},
): Promise<{ urlsByClaim: Map<string, string[]>; fetched: number; failed: number }> {
  const perClaim = opts.perClaim ?? DISCOVERY_PAGES_PER_CLAIM;
  let budget = opts.perPass ?? DISCOVERY_PAGES_PER_PASS;
  const [project] = await db().select().from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!project) throw new Error("project not found");
  const brandWords = [project.name, ...project.aliases.map((a) => a.text)].flatMap((s) => s.toLowerCase().split(/\W+/)).filter(Boolean);

  const stored = await db()
    .select({ id: schema.pages.id, url: schema.pages.url, finalUrl: schema.pages.finalUrl, title: schema.pages.title, status: schema.pages.fetchStatus })
    .from(schema.pages)
    .where(and(eq(schema.pages.projectId, projectId), eq(schema.pages.isBrand, true)));
  const storedOk = new Map(stored.filter((s) => s.status === "ok").map((s) => [canonicalUrl(s.url), s]));
  const storedAny = new Set(stored.map((s) => canonicalUrl(s.url)));
  const sitemap = await brandSitemap(project);
  const candidates: PageCandidate[] = [
    ...[...storedOk.entries()].map(([url, s]) => ({ url, title: s.title })),
    ...sitemap.map((e) => ({ url: canonicalUrl(e.url) })).filter((c) => !storedAny.has(c.url)),
  ];

  const urlsByClaim = new Map<string, string[]>();
  let fetched = 0;
  let failed = 0;
  for (const c of claims) {
    const terms = claimTerms(c.statement, brandWords);
    const matches = matchPages(terms, candidates, perClaim * 2);
    const urls: string[] = [];
    let newForClaim = 0;
    for (const m of matches) {
      if (storedOk.has(m.url)) {
        if (urls.length < perClaim) urls.push(m.url);
        continue;
      }
      if (newForClaim >= perClaim || budget <= 0) continue;
      newForClaim++;
      budget--;
      const row = await ensurePage(projectId, m.url, "claim", true, null);
      const status = await fetchAndStore(row.id);
      if (status === "ok" || status === "fresh" || status === "not_modified") {
        fetched++;
        storedOk.set(m.url, { id: row.id, url: m.url, finalUrl: null, title: null, status: "ok" });
        if (urls.length < perClaim) urls.push(m.url);
      } else failed++;
    }
    urlsByClaim.set(c.propositionId, urls);
    opts.log?.(`  ${urls.length} page(s) for: ${c.statement}`);
  }
  return { urlsByClaim, fetched, failed };
}

/** Average cost of one check on this project so far, for estimates; null with no history. */
export async function averageCheckCost(projectId: string): Promise<number | null> {
  const rows = await db()
    .select({ cost: schema.checks.costUsd })
    .from(schema.checks)
    .innerJoin(schema.propositions, eq(schema.checks.propositionId, schema.propositions.id))
    .where(eq(schema.propositions.projectId, projectId));
  const costs = rows.map((r) => (r.cost === null ? null : Number(r.cost))).filter((x): x is number => x !== null && x > 0);
  return costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : null;
}
