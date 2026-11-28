import { and, desc, eq, inArray, sql } from "drizzle-orm";
import pLimit from "p-limit";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { callStructured } from "@/lib/llm/call";
import { JUDGE_PROMPT_VERSION, JUDGE_SYSTEM, judgePrompt, type JudgePage } from "@/lib/llm/prompts/judge";
import { judgeSchema } from "@/lib/llm/schemas";
import { needsUpdate, propositionTruth } from "@/lib/needs-update";
import { decideOutcome, sourceVerdict, type SourceInput } from "@/lib/verdict";
import { verifyQuote } from "@/lib/text/verify-quote";
import { noProgress, type Progress } from "./jobs";
import { retrieve } from "./retrieve";

/** How many earlier checks of a claim keep their evidence pages in the judge's set on a re-check. */
export const PREVIOUS_CHECKS = 3;

/**
 * The fact check for one proposition:
 * retrieval → judge call (quotes + labels only) → quote verification against stored
 * page text → verdict per source → outcome → "Needs update" flags.
 *
 * Every check is a new row, which gives check history. Verdicts come only from
 * quotes that passed verification.
 */

export type JudgeStats = { checked: number; failed: number; proposed: number; rejected: number; repaired: number };

export async function judgeProposition(propositionId: string, extraUrls: string[] = []): Promise<{ checkId: string; proposed: number; rejected: number; repaired: number }> {
  const [row] = await db()
    .select({ prop: schema.propositions, project: schema.projects })
    .from(schema.propositions)
    .innerJoin(schema.projects, eq(schema.propositions.projectId, schema.projects.id))
    .where(eq(schema.propositions.id, propositionId));
  if (!row) throw new Error("proposition not found");
  const { prop, project } = row;
  const brandWords = [project.name, ...project.aliases.map((a) => a.text)].flatMap((s) => s.toLowerCase().split(/\W+/)).filter(Boolean);
  // On a re-check, the pages behind the claim's earlier verdicts come first (supports or
  // contradicts quotes from its last PREVIOUS_CHECKS checks), then extra evidence URLs from
  // Settings, then pages found for this claim by claim-driven discovery (`extraUrls` here).
  const earlier = await db()
    .select({ id: schema.checks.id })
    .from(schema.checks)
    .where(and(eq(schema.checks.propositionId, propositionId), sql`${schema.checks.finishedAt} is not null`, sql`${schema.checks.error} is null`))
    .orderBy(desc(schema.checks.startedAt))
    .limit(PREVIOUS_CHECKS);
  const previous = earlier.length
    ? await db()
        .select({ pageId: schema.evidenceQuotes.pageId, start: schema.evidenceQuotes.startOffset, end: schema.evidenceQuotes.endOffset })
        .from(schema.evidenceQuotes)
        .where(
          and(
            inArray(schema.evidenceQuotes.checkId, earlier.map((c) => c.id)),
            inArray(schema.evidenceQuotes.stance, ["supports", "contradicts"]),
          ),
        )
    : [];
  const pages = await retrieve(project.id, prop, brandWords, project.seedUrls, { previous, discoveredUrls: extraUrls });
  const model = env().JUDGE_MODEL;

  const [check] = await db()
    .insert(schema.checks)
    .values({ propositionId, model, promptVersion: JUDGE_PROMPT_VERSION })
    .returning();

  try {
    let proposed = 0;
    let rejected = 0;
    let repaired = 0;
    let cost: number | null = 0;
    const quotesByPage = new Map<string, Array<typeof schema.evidenceQuotes.$inferInsert>>();

    if (pages.length) {
      const refs = pages.map((p, i) => ({ ref: `P${i + 1}`, page: p }));
      const judgePages: JudgePage[] = refs.map(({ ref, page }) => ({
        ref,
        url: page.url,
        pageType: page.pageType,
        date: page.date ? page.date.toISOString().slice(0, 10) : null,
        isBrand: page.isBrand,
        excerpts: page.excerpts.map((e) => e.text),
      }));
      const res = await callStructured({
        modelRef: model,
        schema: judgeSchema,
        system: JUDGE_SYSTEM,
        prompt: judgePrompt(prop.statement, judgePages),
        ctx: { purpose: "judge", projectId: project.id, refType: "check", refId: check.id },
      });
      cost = res.costUsd;
      for (const pq of res.output.pages) {
        const target = refs.find((r) => r.ref === pq.page_ref.trim().replace(/^\[|\]$/g, ""));
        for (const q of pq.quotes) {
          proposed++;
          if (!target) {
            rejected++;
            continue;
          }
          const v = verifyQuote(target.page.text, q.text, { candidates: target.page.sentences });
          if (!v.ok) {
            rejected++;
            continue;
          }
          if (v.method === "repaired") repaired++;
          const list = quotesByPage.get(target.page.pageId) ?? [];
          // The same passage proposed twice counts once.
          if (list.some((x) => x.startOffset === v.start && x.endOffset === v.end)) continue;
          list.push({
            checkId: check.id,
            pageId: target.page.pageId,
            quote: v.quote,
            startOffset: v.start,
            endOffset: v.end,
            stance: q.stance,
            hint: q.stance === "related" ? q.hint : "none",
            asOf: q.as_of,
            explanation: q.explanation,
            matchMethod: v.method,
            modelQuote: q.text,
          });
          quotesByPage.set(target.page.pageId, list);
        }
      }
    }

    const sources: SourceInput[] = pages.map((p) => {
      const quotes = (quotesByPage.get(p.pageId) ?? []).map((q) => ({ stance: q.stance, asOf: q.asOf, hint: q.hint ?? "none" }));
      return {
        pageId: p.pageId,
        url: p.url,
        pageType: p.pageType,
        isBrand: p.isBrand,
        tier: p.tier,
        date: p.date,
        verdict: sourceVerdict(quotes),
        quotes,
      };
    });
    const decision = decideOutcome(sources);

    await db().transaction(async (tx) => {
      const allQuotes = [...quotesByPage.values()].flat();
      if (allQuotes.length) await tx.insert(schema.evidenceQuotes).values(allQuotes);
      if (sources.length) {
        await tx
          .insert(schema.sourceVerdicts)
          .values(sources.map((s) => ({ checkId: check.id, pageId: s.pageId, verdict: s.verdict })));
      }
      await tx
        .update(schema.checks)
        .set({
          outcome: decision.outcome,
          leaning: decision.leaning,
          brandInconsistent: decision.brandInconsistent,
          decidingPageId: decision.decidingPageId,
          explanation: decision.explanation,
          quotesProposed: proposed,
          quotesRejected: rejected,
          costUsd: cost,
          finishedAt: new Date(),
        })
        .where(eq(schema.checks.id, check.id));
    });
    await recomputeFlags(check.id);
    return { checkId: check.id, proposed, rejected, repaired };
  } catch (e) {
    await db()
      .update(schema.checks)
      .set({ error: String((e as Error)?.message ?? e).slice(0, 2000), finishedAt: new Date() })
      .where(eq(schema.checks.id, check.id));
    throw e;
  }
}

/**
 * Re-decide a finished check from what is stored (source pages, verified quotes, page tiers),
 * with no model call. Used after a change to the outcome rules. Returns the old and new outcome.
 */
export async function recomputeOutcome(checkId: string) {
  const [check] = await db().select().from(schema.checks).where(eq(schema.checks.id, checkId));
  if (!check || !check.finishedAt || check.error || !check.outcome) return null;
  const verdictRows = await db()
    .select({ pageId: schema.sourceVerdicts.pageId, page: schema.pages })
    .from(schema.sourceVerdicts)
    .innerJoin(schema.pages, eq(schema.sourceVerdicts.pageId, schema.pages.id))
    .where(eq(schema.sourceVerdicts.checkId, checkId));
  const quotes = await db().select().from(schema.evidenceQuotes).where(eq(schema.evidenceQuotes.checkId, checkId));
  const sources: SourceInput[] = verdictRows.map(({ page }) => {
    const qs = quotes.filter((q) => q.pageId === page.id).map((q) => ({ stance: q.stance, asOf: q.asOf, hint: q.hint }));
    return {
      pageId: page.id,
      url: page.finalUrl ?? page.url,
      pageType: page.pageType,
      isBrand: page.isBrand,
      tier: page.tier,
      date: page.modifiedAt ?? page.publishedAt ?? page.lastModified ?? page.sitemapLastmod ?? null,
      verdict: sourceVerdict(qs),
      quotes: qs,
    };
  });
  const d = decideOutcome(sources);
  const before = { outcome: check.outcome, leaning: check.leaning, brandInconsistent: check.brandInconsistent };
  await db()
    .update(schema.checks)
    .set({ outcome: d.outcome, leaning: d.leaning, brandInconsistent: d.brandInconsistent, decidingPageId: d.decidingPageId, explanation: d.explanation })
    .where(eq(schema.checks.id, checkId));
  await recomputeFlags(checkId);
  return { before, after: { outcome: d.outcome, leaning: d.leaning, brandInconsistent: d.brandInconsistent } };
}

/** Rebuild "Needs update" flags for a check, e.g. after the user marks a claim. */
export async function recomputeFlags(checkId: string) {
  const [check] = await db().select().from(schema.checks).where(eq(schema.checks.id, checkId));
  if (!check || !check.outcome) return;
  const marks = await db()
    .select({ polarity: schema.claims.polarity, mark: schema.userMarks.mark })
    .from(schema.userMarks)
    .innerJoin(schema.claims, eq(schema.userMarks.claimId, schema.claims.id))
    .where(eq(schema.claims.propositionId, check.propositionId));
  const { truth, source } = propositionTruth({ outcome: check.outcome, brandInconsistent: check.brandInconsistent, marks });
  const quotes = await db()
    .select({ q: schema.evidenceQuotes, isBrand: schema.pages.isBrand, tier: schema.pages.tier })
    .from(schema.evidenceQuotes)
    .innerJoin(schema.pages, eq(schema.evidenceQuotes.pageId, schema.pages.id))
    .where(eq(schema.evidenceQuotes.checkId, checkId));
  const decidingTier = check.decidingPageId
    ? (quotes.find((x) => x.q.pageId === check.decidingPageId)?.tier ?? null)
    : quotes.filter((x) => x.isBrand && x.tier !== null).reduce<number | null>((m, x) => (m === null ? x.tier : Math.min(m, x.tier!)), null);
  const flags = needsUpdate({
    truth,
    truthSource: source,
    quotes: quotes.map((x) => ({ id: x.q.id, pageId: x.q.pageId, isBrand: x.isBrand, tier: x.tier, stance: x.q.stance, asOf: x.q.asOf })),
    decidingPageId: check.decidingPageId,
    decidingTier,
    brandInconsistent: check.brandInconsistent,
  });
  await db().transaction(async (tx) => {
    await tx.delete(schema.pageFlags).where(eq(schema.pageFlags.checkId, checkId));
    if (flags.length) await tx.insert(schema.pageFlags).values(flags.map((f) => ({ checkId, ...f })));
  });
}

/** The latest finished check per proposition. */
export async function latestChecks(propositionIds: string[]) {
  if (!propositionIds.length) return new Map<string, typeof schema.checks.$inferSelect>();
  const rows = await db()
    .selectDistinctOn([schema.checks.propositionId])
    .from(schema.checks)
    .where(and(inArray(schema.checks.propositionId, propositionIds), sql`${schema.checks.finishedAt} is not null`))
    .orderBy(schema.checks.propositionId, desc(schema.checks.startedAt));
  return new Map(rows.map((r) => [r.propositionId, r]));
}

/**
 * Check propositions that have claims. By default only those never checked, or whose
 * latest check failed or went stale. `all` re-checks everything.
 */
export async function judgeClaims(
  projectId: string,
  opts: { propositionIds?: string[]; all?: boolean; progress?: Progress; extraUrls?: Map<string, string[]> } = {},
): Promise<JudgeStats> {
  const progress = opts.progress ?? noProgress;
  const props = await db()
    .selectDistinct({ id: schema.propositions.id })
    .from(schema.propositions)
    .innerJoin(schema.claims, eq(schema.claims.propositionId, schema.propositions.id))
    .where(
      and(
        eq(schema.propositions.projectId, projectId),
        opts.propositionIds?.length ? inArray(schema.propositions.id, opts.propositionIds) : undefined,
      ),
    );
  let ids = props.map((p) => p.id);
  if (!opts.all && !opts.propositionIds?.length) {
    const latest = await latestChecks(ids);
    ids = ids.filter((id) => {
      const c = latest.get(id);
      return !c || c.error !== null || c.outcome === null;
    });
  }
  const stats: JudgeStats = { checked: 0, failed: 0, proposed: 0, rejected: 0, repaired: 0 };
  await progress.setTotal(ids.length);
  const limit = pLimit(3);
  await Promise.all(
    ids.map((id) =>
      limit(async () => {
        try {
          const r = await judgeProposition(id, opts.extraUrls?.get(id) ?? []);
          stats.checked++;
          stats.proposed += r.proposed;
          stats.rejected += r.rejected;
          stats.repaired += r.repaired;
        } catch (e) {
          console.error("check failed", id, e);
          stats.failed++;
        } finally {
          await progress.tick();
        }
      }),
    ),
  );
  return stats;
}

export function describeJudgeStats(s: JudgeStats): string {
  const rate = s.proposed ? Math.round((s.rejected / s.proposed) * 100) : 0;
  return `${s.checked} claim(s) checked${s.failed ? `, ${s.failed} failed` : ""}. Quotes: ${s.proposed} proposed, ${s.rejected} rejected (${rate}%), ${s.repaired} repaired.`;
}
