import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { latestChecks, recomputeFlags } from "@/pipeline/judge-claims";
import type { Mark } from "./needs-update";
import { effectiveOutcome, score, visibility } from "./score";
import { invertLeaning, invertOutcome, type Leaning, type Outcome } from "./verdict";

/** Read models shared by the UI, scripts and tests. */

export type ClaimRow = {
  claimId: string;
  propositionId: string;
  statement: string;
  canonicalText: string;
  polarity: "affirms" | "denies";
  topic: string;
  attribute: string;
  value: string | null;
  mentions: number;
  byModel: Record<string, number>;
  /** Evidence outcome for this claim (polarity applied). */
  outcome: Outcome | null;
  leaning: Leaning | null;
  brandInconsistent: boolean;
  mark: Mark | null;
  /** Mark if present, else evidence outcome. */
  effective: Outcome;
  checkId: string | null;
  checkError: string | null;
  explanation: string | null;
};

export const modelKey = (provider: string, model: string) => `${provider}:${model}`;

export async function claimsWithOutcomes(projectId: string): Promise<ClaimRow[]> {
  const rows = await db()
    .select({
      claim: schema.claims,
      prop: schema.propositions,
      mark: schema.userMarks.mark,
    })
    .from(schema.claims)
    .innerJoin(schema.propositions, eq(schema.claims.propositionId, schema.propositions.id))
    .leftJoin(schema.userMarks, eq(schema.userMarks.claimId, schema.claims.id))
    .where(eq(schema.propositions.projectId, projectId));
  if (!rows.length) return [];

  const counts = await db()
    .select({
      claimId: schema.claimMentions.claimId,
      provider: schema.runs.provider,
      model: schema.runs.model,
      n: sql<number>`count(*)::int`,
    })
    .from(schema.claimMentions)
    .innerJoin(schema.runs, eq(schema.claimMentions.runId, schema.runs.id))
    .where(and(eq(schema.runs.projectId, projectId), isNotNull(schema.claimMentions.claimId)))
    .groupBy(schema.claimMentions.claimId, schema.runs.provider, schema.runs.model);
  const byClaim = new Map<string, Record<string, number>>();
  for (const c of counts) {
    const m = byClaim.get(c.claimId!) ?? {};
    m[modelKey(c.provider, c.model)] = c.n;
    byClaim.set(c.claimId!, m);
  }

  const latest = await latestChecks([...new Set(rows.map((r) => r.prop.id))]);
  return rows
    .map(({ claim, prop, mark }) => {
      const check = latest.get(prop.id);
      const outcome = invertOutcome(check?.outcome ?? null, claim.polarity);
      const bm = byClaim.get(claim.id) ?? {};
      return {
        claimId: claim.id,
        propositionId: prop.id,
        statement: prop.statement,
        canonicalText: claim.canonicalText,
        polarity: claim.polarity,
        topic: prop.topic,
        attribute: prop.attribute,
        value: prop.value,
        mentions: Object.values(bm).reduce((a, b) => a + b, 0),
        byModel: bm,
        outcome,
        leaning: invertLeaning(check?.leaning ?? null, claim.polarity),
        brandInconsistent: check?.brandInconsistent ?? false,
        mark: mark ?? null,
        effective: effectiveOutcome(outcome, mark),
        checkId: check?.id ?? null,
        checkError: check?.error ?? null,
        explanation: check?.explanation ?? null,
      };
    })
    .sort((a, b) => b.mentions - a.mentions);
}

export async function projectScore(projectId: string) {
  const claims = await claimsWithOutcomes(projectId);
  const items = claims.flatMap((c) =>
    Object.entries(c.byModel).flatMap(([model, n]) => Array.from({ length: n }, () => ({ model, outcome: c.outcome, mark: c.mark }))),
  );
  return score(items);
}

export async function setMark(claimId: string, mark: Mark | null, note?: string) {
  if (mark === null) {
    await db().delete(schema.userMarks).where(eq(schema.userMarks.claimId, claimId));
  } else {
    await db()
      .insert(schema.userMarks)
      .values({ claimId, mark, note: note ?? null })
      .onConflictDoUpdate({ target: schema.userMarks.claimId, set: { mark, note: note ?? null } });
  }
  const [claim] = await db().select().from(schema.claims).where(eq(schema.claims.id, claimId));
  if (!claim) return;
  const latest = await latestChecks([claim.propositionId]);
  const check = latest.get(claim.propositionId);
  if (check) await recomputeFlags(check.id);
}

export type FlagRow = {
  flagId: string;
  pageId: string;
  pageUrl: string;
  pageTitle: string | null;
  pageType: string;
  quote: string;
  quoteId: string;
  authoritativeQuote: string | null;
  authoritativeUrl: string | null;
  propositionId: string;
  statement: string;
  reason: string;
  claims: Array<{ claimId: string; text: string; mentions: number }>;
  mentions: number;
};

/** The "Needs update" list, from each proposition's latest check only. */
export async function needsUpdateList(projectId: string): Promise<FlagRow[]> {
  const props = await db()
    .select({ id: schema.propositions.id, statement: schema.propositions.statement })
    .from(schema.propositions)
    .where(eq(schema.propositions.projectId, projectId));
  const latest = await latestChecks(props.map((p) => p.id));
  const checkIds = [...latest.values()].filter((c) => !c.error).map((c) => c.id);
  if (!checkIds.length) return [];
  const flags = await db()
    .select({ f: schema.pageFlags, page: schema.pages, q: schema.evidenceQuotes, check: schema.checks })
    .from(schema.pageFlags)
    .innerJoin(schema.pages, eq(schema.pageFlags.pageId, schema.pages.id))
    .innerJoin(schema.evidenceQuotes, eq(schema.pageFlags.quoteId, schema.evidenceQuotes.id))
    .innerJoin(schema.checks, eq(schema.pageFlags.checkId, schema.checks.id))
    .where(inArray(schema.pageFlags.checkId, checkIds));
  const authIds = flags.map((x) => x.f.authoritativeQuoteId).filter((x): x is string => !!x);
  const auth = authIds.length
    ? await db()
        .select({ id: schema.evidenceQuotes.id, quote: schema.evidenceQuotes.quote, url: schema.pages.url })
        .from(schema.evidenceQuotes)
        .innerJoin(schema.pages, eq(schema.evidenceQuotes.pageId, schema.pages.id))
        .where(inArray(schema.evidenceQuotes.id, authIds))
    : [];
  const authById = new Map(auth.map((a) => [a.id, a]));
  const claims = await claimsWithOutcomes(projectId);
  const statementById = new Map(props.map((p) => [p.id, p.statement]));
  return flags
    .map(({ f, page, q, check }) => {
      const cs = claims.filter((c) => c.propositionId === check.propositionId);
      const a = f.authoritativeQuoteId ? authById.get(f.authoritativeQuoteId) : undefined;
      return {
        flagId: f.id,
        pageId: page.id,
        pageUrl: page.finalUrl ?? page.url,
        pageTitle: page.title,
        pageType: page.pageType,
        quote: q.quote,
        quoteId: q.id,
        authoritativeQuote: a?.quote ?? null,
        authoritativeUrl: a?.url ?? null,
        propositionId: check.propositionId,
        statement: statementById.get(check.propositionId) ?? "",
        reason: f.reason,
        claims: cs.map((c) => ({ claimId: c.claimId, text: c.canonicalText, mentions: c.mentions })),
        mentions: cs.reduce((s, c) => s + c.mentions, 0),
      };
    })
    .sort((a, b) => b.mentions - a.mentions);
}

/** Visibility per model for one batch (default: the latest batch). */
export async function visibilityByModel(projectId: string, batchId?: string) {
  let bid = batchId;
  if (!bid) {
    const [b] = await db()
      .select({ id: schema.runBatches.id })
      .from(schema.runBatches)
      .where(eq(schema.runBatches.projectId, projectId))
      .orderBy(desc(schema.runBatches.startedAt))
      .limit(1);
    bid = b?.id;
  }
  if (!bid) return { batchId: null, byModel: {} as Record<string, { visibility: number | null; ok: number; total: number }> };
  const runs = await db()
    .select({
      provider: schema.runs.provider,
      model: schema.runs.model,
      status: schema.runs.status,
      brand: sql<boolean>`exists (select 1 from run_mentions m where m.run_id = runs.id and m.is_brand)`,
    })
    .from(schema.runs)
    .where(eq(schema.runs.batchId, bid));
  const groups: Record<string, Array<{ ok: boolean; mentionsBrand: boolean }>> = {};
  for (const r of runs) (groups[modelKey(r.provider, r.model)] ??= []).push({ ok: r.status === "ok", mentionsBrand: r.brand });
  return {
    batchId: bid,
    byModel: Object.fromEntries(
      Object.entries(groups).map(([k, v]) => [k, { visibility: visibility(v), ok: v.filter((x) => x.ok).length, total: v.length }]),
    ),
  };
}

/** Share of voice: brand and competitor mention counts in a batch. */
export async function shareOfVoice(projectId: string, batchId: string | null) {
  if (!batchId) return [];
  return db()
    .select({
      entity: schema.runMentions.entity,
      isBrand: schema.runMentions.isBrand,
      answers: sql<number>`count(distinct ${schema.runMentions.runId})::int`,
    })
    .from(schema.runMentions)
    .innerJoin(schema.runs, eq(schema.runMentions.runId, schema.runs.id))
    .where(and(eq(schema.runs.projectId, projectId), eq(schema.runs.batchId, batchId)))
    .groupBy(schema.runMentions.entity, schema.runMentions.isBrand)
    .orderBy(desc(sql`count(distinct ${schema.runMentions.runId})`));
}

/** Cost per purpose (answers, extraction, grouping, judging, embeddings). */
export async function costByPurpose(projectId: string, since?: Date) {
  const rows = await db()
    .select({
      purpose: schema.llmCalls.purpose,
      calls: sql<number>`count(*)::int`,
      cost: sql<number | null>`sum(${schema.llmCalls.costUsd})::float`,
      // A failed call that used no tokens cost nothing; only calls with usage but no price count.
      unpriced: sql<number>`count(*) filter (where ${schema.llmCalls.costUsd} is null and (${schema.llmCalls.inputTokens} > 0 or ${schema.llmCalls.outputTokens} > 0))::int`,
      input: sql<number>`sum(${schema.llmCalls.inputTokens})::int`,
      output: sql<number>`sum(${schema.llmCalls.outputTokens})::int`,
      searches: sql<number>`sum(${schema.llmCalls.webSearchCalls})::int`,
    })
    .from(schema.llmCalls)
    .where(and(eq(schema.llmCalls.projectId, projectId), since ? gte(schema.llmCalls.createdAt, since) : undefined))
    .groupBy(schema.llmCalls.purpose);
  return rows;
}

/**
 * Mention rate per batch, oldest first, for trends: answers that mention the brand ÷
 * answers that came back ok. Same definition as `visibility()`, summed over models.
 */
export async function mentionRateByBatch(projectId: string, limit = 12) {
  const rows = await db()
    .select({
      batchId: schema.runBatches.id,
      startedAt: schema.runBatches.startedAt,
      ok: sql<number>`(select count(*)::int from runs r where r.batch_id = run_batches.id and r.status = 'ok')`,
      brand: sql<number>`(select count(*)::int from runs r where r.batch_id = run_batches.id and r.status = 'ok'
        and exists (select 1 from run_mentions m where m.run_id = r.id and m.is_brand))`,
    })
    .from(schema.runBatches)
    .where(eq(schema.runBatches.projectId, projectId))
    .orderBy(desc(schema.runBatches.startedAt))
    .limit(limit);
  return rows
    .reverse()
    .map((r) => ({ ...r, rate: r.ok ? r.brand / r.ok : null }))
    .filter((r) => r.rate !== null);
}

/**
 * The models whose answers the Overview, Answers and Market show as "current": the answer
 * models configured in .env, as long as at least one of them has answered in this project.
 * Otherwise (a fresh clone with the demo data and no keys, or keys for other providers
 * only) the models that did answer, so the existing results stay visible.
 */
export async function shownModels(projectId: string, configured: string[]): Promise<string[]> {
  const rows = await db()
    .selectDistinct({ provider: schema.runs.provider, model: schema.runs.model })
    .from(schema.runs)
    .where(and(eq(schema.runs.projectId, projectId), eq(schema.runs.status, "ok")));
  const answered = rows.map((r) => modelKey(r.provider, r.model));
  return configured.some((m) => answered.includes(m)) || !answered.length ? configured : answered.sort();
}
