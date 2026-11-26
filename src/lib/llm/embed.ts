import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { embed } from "ai";
import { env, parseModelRef, providerConfigured } from "@/env";
import { costUsd } from "@/lib/cost";
import { recordCall, type CallContext } from "./call";

/** Embeddings are optional. Without EMBEDDING_MODEL, grouping uses pg_trgm. */
export function embeddingsEnabled(): boolean {
  const ref = env().EMBEDDING_MODEL;
  if (!ref) return false;
  const { provider } = parseModelRef(ref);
  return (provider === "openai" || provider === "google") && providerConfigured(provider);
}

export async function embedText(text: string, ctx: CallContext): Promise<number[] | null> {
  const ref = env().EMBEDDING_MODEL;
  if (!ref || !embeddingsEnabled()) return null;
  const { provider, model } = parseModelRef(ref);
  const e = env();
  const m =
    provider === "openai"
      ? createOpenAI({ apiKey: e.OPENAI_API_KEY }).embeddingModel(model)
      : createGoogle({ apiKey: e.GOOGLE_GENERATIVE_AI_API_KEY }).embeddingModel(model);
  const started = Date.now();
  try {
    const res = await embed({ model: m, value: text, maxRetries: 2 });
    const tokens = res.usage?.tokens ?? 0;
    await recordCall({
      ctx: { ...ctx, purpose: "embed" },
      provider,
      model,
      inputTokens: tokens,
      outputTokens: 0,
      costUsd: costUsd(provider, model, { inputTokens: tokens, outputTokens: 0 }),
      ok: true,
      latencyMs: Date.now() - started,
    });
    return res.embedding;
  } catch (err) {
    await recordCall({
      ctx: { ...ctx, purpose: "embed" },
      provider,
      model,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: null,
      ok: false,
      error: String((err as Error)?.message ?? err),
      latencyMs: Date.now() - started,
    });
    return null;
  }
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
