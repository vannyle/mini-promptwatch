import { and, eq, inArray, sql } from "drizzle-orm";
import pLimit from "p-limit";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { callStructured } from "@/lib/llm/call";
import { EXTRACT_SYSTEM, extractPrompt } from "@/lib/llm/prompts/extract";
import { extractSchema, type ExtractOutput } from "@/lib/llm/schemas";
import { brandEntity, findAliasRanges } from "@/lib/mentions";
import { normalize, normalizeWithMap, toOriginalRange } from "@/lib/text/normalize";
import { noProgress, type Progress } from "./jobs";

export type DropReason = "quote_not_found" | "no_brand" | "duplicate" | "too_long";
export type ExtractStats = { runs: number; kept: number; dropped: Record<DropReason, number>; failed: number };

type Claim = ExtractOutput["claims"][number];
export type CheckedClaim = Claim & { spanStart: number; spanEnd: number; answerSpan: string };

/** Find the claim's quote in the answer: exact, then normalized, then case-insensitive normalized. */
export function locateInAnswer(answer: string, quote: string): [number, number] | null {
  const q = quote.trim().replace(/^["“]|["”]$/g, "");
  if (!q) return null;
  const i = answer.indexOf(q);
  if (i >= 0) return [i, i + q.length];
  for (const lowercase of [false, true]) {
    const n = normalizeWithMap(answer, { lowercase });
    const nq = normalize(q, { lowercase });
    const at = nq ? n.text.indexOf(nq) : -1;
    if (at >= 0) return toOriginalRange(n, at, at + nq.length);
  }
  return null;
}

/**
 * Checks after the extraction call. Drops claims whose quote isn't in the answer (stops
 * invented claims), claims that don't name the brand, over-long statements, and
 * duplicates within the same answer.
 */
export function checkClaims(
  answer: string,
  claims: Claim[],
  brand: ReturnType<typeof brandEntity>,
): { kept: CheckedClaim[]; dropped: Record<DropReason, number> } {
  const dropped: Record<DropReason, number> = { quote_not_found: 0, no_brand: 0, duplicate: 0, too_long: 0 };
  const kept: CheckedClaim[] = [];
  const seen = new Set<string>();
  // Brand check is case-insensitive: the model writes "Neon" in statements anyway.
  const looseAliases = brand.aliases.map((a) => ({ ...a, caseSensitive: false }));
  for (const c of claims) {
    const span = locateInAnswer(answer, c.answer_quote);
    if (!span) {
      dropped.quote_not_found++;
      continue;
    }
    if (findAliasRanges(c.statement, looseAliases).length === 0) {
      dropped.no_brand++;
      continue;
    }
    if (c.statement.split(/\s+/).length > 40) {
      dropped.too_long++;
      continue;
    }
    const key1 = normalize(c.statement, { lowercase: true }).replace(/[^a-z0-9 ]/g, "");
    const key2 = `${normalize(c.attribute, { lowercase: true })}|${normalize(c.value ?? "", { lowercase: true })}|${c.polarity}`;
    if (seen.has(key1) || seen.has(key2)) {
      dropped.duplicate++;
      continue;
    }
    seen.add(key1);
    seen.add(key2);
    kept.push({ ...c, spanStart: span[0], spanEnd: span[1], answerSpan: answer.slice(span[0], span[1]) });
  }
  return { kept, dropped };
}

/**
 * Extract claims from every successful run that mentions the brand and hasn't been
 * extracted yet. Re-running skips runs already done, so nothing is duplicated.
 * `force` re-extracts (old mentions of those runs are replaced).
 */
export async function extractClaims(
  projectId: string,
  opts: { runIds?: string[]; force?: boolean; progress?: Progress } = {},
): Promise<ExtractStats> {
  const progress = opts.progress ?? noProgress;
  const [project] = await db().select().from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!project) throw new Error("project not found");
  const brand = brandEntity(project);

  const conds = [
    eq(schema.runs.projectId, projectId),
    eq(schema.runs.status, "ok"),
    sql`exists (select 1 from run_mentions m where m.run_id = runs.id and m.is_brand)`,
  ];
  if (opts.runIds?.length) conds.push(inArray(schema.runs.id, opts.runIds));
  if (!opts.force) {
    conds.push(
      sql`not exists (select 1 from llm_calls c where c.ref_type = 'run' and c.ref_id = runs.id and c.purpose = 'extract' and c.ok)`,
    );
  }
  const runs = await db().select().from(schema.runs).where(and(...conds));

  const stats: ExtractStats = {
    runs: runs.length,
    kept: 0,
    dropped: { quote_not_found: 0, no_brand: 0, duplicate: 0, too_long: 0 },
    failed: 0,
  };
  await progress.setTotal(runs.length);
  const limit = pLimit(4);
  const aliasTexts = project.aliases.map((a) => a.text).filter((t) => t !== project.name);
  await Promise.all(
    runs.map((run) =>
      limit(async () => {
        try {
          const { output } = await callStructured({
            modelRef: env().EXTRACT_MODEL,
            schema: extractSchema,
            system: EXTRACT_SYSTEM,
            prompt: extractPrompt(project.name, aliasTexts, run.answerText ?? ""),
            ctx: { purpose: "extract", projectId, refType: "run", refId: run.id },
          });
          const { kept, dropped } = checkClaims(run.answerText ?? "", output.claims, brand);
          await db().transaction(async (tx) => {
            await tx.delete(schema.claimMentions).where(eq(schema.claimMentions.runId, run.id));
            if (kept.length) {
              await tx.insert(schema.claimMentions).values(
                kept.map((c) => ({
                  runId: run.id,
                  statement: c.statement,
                  topic: c.topic,
                  attribute: c.attribute,
                  value: c.value,
                  polarity: c.polarity,
                  timeQualifier: c.time_qualifier,
                  answerSpan: c.answerSpan,
                  spanStart: c.spanStart,
                  spanEnd: c.spanEnd,
                })),
              );
            }
          });
          stats.kept += kept.length;
          for (const k of Object.keys(dropped) as DropReason[]) stats.dropped[k] += dropped[k];
        } catch (e) {
          console.error("extraction failed for run", run.id, e);
          stats.failed++;
        } finally {
          await progress.tick();
        }
      }),
    ),
  );
  return stats;
}

export function describeExtractStats(s: ExtractStats): string {
  const d = s.dropped;
  const droppedTotal = d.quote_not_found + d.no_brand + d.duplicate + d.too_long;
  return (
    `${s.runs} answer(s): ${s.kept} claim(s) kept, ${droppedTotal} dropped ` +
    `(quote not in answer ${d.quote_not_found}, no brand ${d.no_brand}, duplicate ${d.duplicate}, too long ${d.too_long})` +
    (s.failed ? `, ${s.failed} failed` : "")
  );
}
