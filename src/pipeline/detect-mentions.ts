import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { brandEntity, competitorEntities, detectMentions } from "@/lib/mentions";

/** Recompute mentions for one run. Idempotent: old rows are replaced. */
export async function detectMentionsForRun(runId: string) {
  const [row] = await db()
    .select({ run: schema.runs, project: schema.projects })
    .from(schema.runs)
    .innerJoin(schema.projects, eq(schema.runs.projectId, schema.projects.id))
    .where(eq(schema.runs.id, runId));
  if (!row || row.run.status !== "ok" || !row.run.answerText) return;
  const entities = [brandEntity(row.project), ...competitorEntities(row.project.competitors)];
  const found = detectMentions(row.run.answerText, entities);
  await db().transaction(async (tx) => {
    await tx.delete(schema.runMentions).where(eq(schema.runMentions.runId, runId));
    if (found.length) await tx.insert(schema.runMentions).values(found.map((m) => ({ runId, ...m })));
  });
}

/** Recompute mentions for every successful run of a project (after aliases change). */
export async function redetectProjectMentions(projectId: string) {
  const runs = await db()
    .select({ id: schema.runs.id })
    .from(schema.runs)
    .where(and(eq(schema.runs.projectId, projectId), eq(schema.runs.status, "ok")));
  for (const r of runs) await detectMentionsForRun(r.id);
  return runs.length;
}
