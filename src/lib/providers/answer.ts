import { generateText, isStepCount } from "ai";
import type { Citation } from "@/db/schema";
import type { ProviderName } from "@/env";
import { normalizeCitations } from "@/lib/citations";
import { throttle } from "@/lib/llm/throttle";
import { resolveModel, webSearchTools } from "@/lib/llm/models";

/**
 * Answer providers: send the prompt as the user message with no system prompt and the
 * provider's web search turned on, and return { text, citations, usage }.
 */

export type AnswerResult = {
  text: string;
  citations: Citation[];
  webSearchUsed: boolean;
  usage: { inputTokens: number; outputTokens: number; webSearchCalls: number };
  latencyMs: number;
};

export const ANSWER_TIMEOUT_MS = 90_000;

type StepLike = {
  toolCalls?: Array<{ toolName: string }>;
  content?: Array<{ type: string; toolName?: string }>;
};

/** Count web searches from the steps (provider-executed tool calls). */
export function countWebSearches(steps: StepLike[]): number {
  let n = 0;
  for (const s of steps) {
    const fromContent = (s.content ?? []).filter(
      (c) => c.type === "tool-call" && /search/i.test(c.toolName ?? ""),
    ).length;
    const fromCalls = (s.toolCalls ?? []).filter((c) => /search/i.test(c.toolName)).length;
    n += Math.max(fromContent, fromCalls);
  }
  return n;
}

export async function answerPrompt(provider: ProviderName, model: string, prompt: string): Promise<AnswerResult> {
  await throttle(provider);
  const started = Date.now();
  const tools = webSearchTools(provider);
  const res = await generateText({
    model: resolveModel(provider, model),
    prompt,
    tools,
    stopWhen: isStepCount(5),
    // One retry on 429 / 5xx; the SDK only retries retryable errors.
    maxRetries: 1,
    timeout: ANSWER_TIMEOUT_MS,
  });
  const sources = (res.sources ?? [])
    .filter((s) => s.sourceType === "url")
    .map((s) => ({ url: (s as { url: string }).url, title: (s as { title?: string }).title }));
  const citations = normalizeCitations(sources, res.text);
  const searches = countWebSearches(res.steps as unknown as StepLike[]);
  return {
    text: res.text,
    citations,
    webSearchUsed: provider === "perplexity" || searches > 0 || sources.length > 0,
    usage: {
      inputTokens: res.usage.inputTokens ?? 0,
      outputTokens: res.usage.outputTokens ?? 0,
      webSearchCalls: provider === "perplexity" ? 0 : searches,
    },
    latencyMs: Date.now() - started,
  };
}
