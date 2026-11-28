import { generateText, NoObjectGeneratedError, Output } from "ai";
import type { z } from "zod";
import { db, schema } from "@/db/client";
import { parseModelRef, type ProviderName } from "@/env";
import { costUsd } from "@/lib/cost";
import { resolveModel } from "./models";
import { retryDelayMs, throttle } from "./throttle";

/**
 * Every structured model call goes through here. It:
 * - validates the output with the Zod schema (the AI SDK does this, and we re-check),
 * - retries on invalid output and on 429 / 5xx,
 * - writes one llm_calls row per attempt with tokens, cost and latency.
 */

export type Purpose = "answer" | "extract" | "group" | "judge" | "embed";

export type CallContext = {
  purpose: Purpose;
  projectId?: string | null;
  refType?: string;
  refId?: string;
};

export type CallResult<T> = { output: T; costUsd: number | null; inputTokens: number; outputTokens: number };

export class LlmCallError extends Error {
  constructor(
    message: string,
    readonly attempts: number,
  ) {
    super(message);
  }
}

function statusOf(e: unknown): number | undefined {
  const s = (e as { statusCode?: number; status?: number })?.statusCode ?? (e as { status?: number })?.status;
  return typeof s === "number" ? s : undefined;
}

export function isRetryable(e: unknown): boolean {
  if (NoObjectGeneratedError.isInstance(e)) return true;
  const s = statusOf(e);
  if (s === 429 || (s !== undefined && s >= 500)) return true;
  const name = (e as Error)?.name ?? "";
  return name === "TimeoutError" || /ECONNRESET|ETIMEDOUT|fetch failed/i.test(String((e as Error)?.message));
}

export async function recordCall(row: {
  ctx: CallContext;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  webSearchCalls?: number;
  costUsd: number | null;
  ok: boolean;
  error?: string | null;
  latencyMs: number;
}) {
  try {
    await db().insert(schema.llmCalls).values({
      projectId: row.ctx.projectId ?? null,
      purpose: row.ctx.purpose,
      provider: row.provider,
      model: row.model,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      webSearchCalls: row.webSearchCalls ?? 0,
      costUsd: row.costUsd,
      refType: row.ctx.refType ?? null,
      refId: row.ctx.refId ?? null,
      ok: row.ok,
      error: row.error ?? null,
      latencyMs: row.latencyMs,
    });
  } catch (e) {
    // Bookkeeping must never fail the step that made the call.
    console.error("failed to record llm call", e);
  }
}

export async function callStructured<S extends z.ZodType>(opts: {
  modelRef: string;
  schema: S;
  system: string;
  prompt: string;
  ctx: CallContext;
  maxAttempts?: number;
  timeoutMs?: number;
  maxOutputTokens?: number;
}): Promise<CallResult<z.infer<S>>> {
  const { provider, model } = parseModelRef(opts.modelRef);
  const maxAttempts = opts.maxAttempts ?? 3;
  let lastError: unknown;
  let totalCost: number | null = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await throttle(provider as ProviderName);
    const started = Date.now();
    try {
      const res = await generateText({
        model: resolveModel(provider as ProviderName, model),
        system: opts.system,
        prompt: opts.prompt,
        output: Output.object({ schema: opts.schema }),
        maxRetries: 0,
        timeout: opts.timeoutMs ?? 120_000,
        maxOutputTokens: opts.maxOutputTokens ?? 8000,
      });
      const usage = { inputTokens: res.usage.inputTokens ?? 0, outputTokens: res.usage.outputTokens ?? 0 };
      const cost = costUsd(provider, model, usage);
      const parsed = opts.schema.safeParse(res.output);
      await recordCall({
        ctx: opts.ctx,
        provider,
        model,
        ...usage,
        costUsd: cost,
        ok: parsed.success,
        error: parsed.success ? null : "output failed schema validation",
        latencyMs: Date.now() - started,
      });
      totalCost = totalCost === null || cost === null ? null : totalCost + cost;
      if (!parsed.success) {
        lastError = new Error("output failed schema validation");
        continue;
      }
      return { output: parsed.data, costUsd: totalCost, ...usage };
    } catch (e) {
      lastError = e;
      const u = (e as { usage?: { inputTokens?: number; outputTokens?: number } }).usage;
      const usage = { inputTokens: u?.inputTokens ?? 0, outputTokens: u?.outputTokens ?? 0 };
      const cost = costUsd(provider, model, usage);
      totalCost = totalCost === null || cost === null ? null : totalCost + cost;
      await recordCall({
        ctx: opts.ctx,
        provider,
        model,
        ...usage,
        costUsd: cost,
        ok: false,
        error: String((e as Error)?.message ?? e).slice(0, 1000),
        latencyMs: Date.now() - started,
      });
      if (!isRetryable(e) || attempt === maxAttempts) break;
      await new Promise((r) => setTimeout(r, retryDelayMs(provider as ProviderName, attempt, statusOf(e))));
    }
  }
  throw new LlmCallError(String((lastError as Error)?.message ?? lastError), maxAttempts);
}
