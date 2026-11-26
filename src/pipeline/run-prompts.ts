import { and, eq, inArray } from "drizzle-orm";
import pLimit from "p-limit";
import { db, schema } from "@/db/client";
import { env, parseModelRef, type ProviderName } from "@/env";
import { costUsd } from "@/lib/cost";
import { recordCall } from "@/lib/llm/call";
import { modelUsable } from "@/lib/llm/models";
import { answerPrompt } from "@/lib/providers/answer";
import { detectMentionsForRun } from "./detect-mentions";
import { noProgress, type Progress } from "./jobs";

export type ModelRef = { provider: ProviderName; model: string };

/** Answer models whose provider has a key. Providers without a key are skipped, never faked. */
export function enabledModels(): ModelRef[] {
  return env()
    .ANSWER_MODELS.map(parseModelRef)
    .filter((m) => modelUsable(m.provider));
}

export const ANSWER_CONCURRENCY = 4;

/**
 * Run prompts × models. Every call gets its own row and its own try/catch: one model
 * failing writes status=error and the rest carry on. Re-running creates new rows and
 * keeps old runs.
 */
export async function runPrompts(
  projectId: string,
  opts: {
    promptIds?: string[];
    models?: ModelRef[];
    trigger?: "manual" | "scheduled";
    progress?: Progress;
  } = {},
): Promise<{ batchId: string; ok: number; failed: number }> {
  const progress = opts.progress ?? noProgress;
  const models = opts.models ?? enabledModels();
  const promptRows = await db()
    .select()
    .from(schema.prompts)
    .where(
      opts.promptIds?.length
        ? and(eq(schema.prompts.projectId, projectId), inArray(schema.prompts.id, opts.promptIds))
        : eq(schema.prompts.projectId, projectId),
    )
    .orderBy(schema.prompts.createdAt);
  if (!models.length) throw new Error("No answer model is configured. Add an API key to .env.");
  if (!promptRows.length) throw new Error("This project has no prompts yet.");

  const [batch] = await db()
    .insert(schema.runBatches)
    .values({ projectId, trigger: opts.trigger ?? "manual" })
    .returning();

  const pending = await db()
    .insert(schema.runs)
    .values(
      promptRows.flatMap((p) =>
        models.map((m) => ({
          batchId: batch.id,
          projectId,
          promptId: p.id,
          promptText: p.text,
          provider: m.provider,
          model: m.model,
          status: "pending" as const,
        })),
      ),
    )
    .returning();

  await progress.setTotal(pending.length);
  await progress.message(`Answering ${promptRows.length} prompt(s) on ${models.length} model(s)`);
  const limit = pLimit(ANSWER_CONCURRENCY);
  let ok = 0;
  let failed = 0;
  await Promise.all(
    pending.map((run) =>
      limit(async () => {
        const started = Date.now();
        try {
          const a = await answerPrompt(run.provider, run.model, run.promptText);
          const cost = costUsd(run.provider, run.model, a.usage);
          await db()
            .update(schema.runs)
            .set({
              status: "ok",
              answerText: a.text,
              citations: a.citations,
              webSearchUsed: a.webSearchUsed,
              latencyMs: a.latencyMs,
              costUsd: cost,
            })
            .where(eq(schema.runs.id, run.id));
          await recordCall({
            ctx: { purpose: "answer", projectId, refType: "run", refId: run.id },
            provider: run.provider,
            model: run.model,
            ...a.usage,
            costUsd: cost,
            ok: true,
            latencyMs: a.latencyMs,
          });
          await detectMentionsForRun(run.id);
          ok++;
        } catch (e) {
          const message = String((e as Error)?.message ?? e).slice(0, 2000);
          await db()
            .update(schema.runs)
            .set({ status: "error", error: message, latencyMs: Date.now() - started })
            .where(eq(schema.runs.id, run.id));
          await recordCall({
            ctx: { purpose: "answer", projectId, refType: "run", refId: run.id },
            provider: run.provider,
            model: run.model,
            inputTokens: 0,
            outputTokens: 0,
            costUsd: null,
            ok: false,
            error: message,
            latencyMs: Date.now() - started,
          });
          failed++;
        } finally {
          await progress.tick(`${run.provider}:${run.model}`);
        }
      }),
    ),
  );
  await db().update(schema.runBatches).set({ finishedAt: new Date() }).where(eq(schema.runBatches.id, batch.id));
  return { batchId: batch.id, ok, failed };
}
