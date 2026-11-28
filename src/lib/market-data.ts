import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { type Answer, leaderboard } from "./market";
import { modelKey } from "./queries";

type Project = typeof schema.projects.$inferSelect;

/**
 * Loads the answers the Market page works on: for each prompt × model in `models`, the latest
 * successful run ("now") and the one before it ("before"), plus per-batch answers for the trend.
 */
export async function loadMarket(project: Project, models: string[]) {
  const prompts = await db().select().from(schema.prompts).where(eq(schema.prompts.projectId, project.id)).orderBy(schema.prompts.createdAt);
  const runs = await db()
    .select({
      id: schema.runs.id,
      promptId: schema.runs.promptId,
      provider: schema.runs.provider,
      model: schema.runs.model,
      batchId: schema.runs.batchId,
      createdAt: schema.runs.createdAt,
    })
    .from(schema.runs)
    .where(eq(schema.runs.projectId, project.id))
    .orderBy(desc(schema.runs.createdAt));
  const ok = await db().select({ id: schema.runs.id, status: schema.runs.status }).from(schema.runs).where(eq(schema.runs.projectId, project.id));
  const okIds = new Set(ok.filter((r) => r.status === "ok").map((r) => r.id));
  const promptIds = new Set(prompts.map((p) => p.id));
  const usable = runs.filter((r) => okIds.has(r.id) && r.promptId && promptIds.has(r.promptId) && models.includes(modelKey(r.provider, r.model)));

  const mentions = usable.length
    ? await db()
        .select({ runId: schema.runMentions.runId, entity: schema.runMentions.entity, isBrand: schema.runMentions.isBrand, firstOffset: schema.runMentions.firstOffset })
        .from(schema.runMentions)
        .where(inArray(schema.runMentions.runId, usable.map((r) => r.id)))
    : [];
  const byRun = new Map<string, Answer["mentions"]>();
  for (const m of mentions) byRun.set(m.runId, [...(byRun.get(m.runId) ?? []), m]);
  const toAnswer = (r: (typeof usable)[number]): Answer => ({ promptId: r.promptId!, model: modelKey(r.provider, r.model), mentions: byRun.get(r.id) ?? [] });

  const seen = new Map<string, number>();
  const now: Answer[] = [];
  const before: Answer[] = [];
  for (const r of usable) {
    const k = `${r.promptId}|${modelKey(r.provider, r.model)}`;
    const n = seen.get(k) ?? 0;
    if (n === 0) now.push(toAnswer(r));
    else if (n === 1) before.push(toAnswer(r));
    seen.set(k, n + 1);
  }

  // Trend: one point per batch, oldest first, over that batch's answers.
  const brand = project.name;
  const competitors = project.competitors.map((c) => c.name);
  const batches = new Map<string, { at: Date; answers: Answer[] }>();
  for (const r of usable) {
    const b = batches.get(r.batchId) ?? { at: r.createdAt, answers: [] };
    b.answers.push(toAnswer(r));
    if (r.createdAt < b.at) b.at = r.createdAt;
    batches.set(r.batchId, b);
  }
  const trend = [...batches.values()]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(-10)
    .map((b) => ({ at: b.at, rows: leaderboard(b.answers, brand, competitors) }));

  return { prompts, now, before, trend, brand, competitors };
}
