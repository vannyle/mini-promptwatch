import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createPerplexity } from "@ai-sdk/perplexity";
import type { LanguageModel, ToolSet } from "ai";
import { env, providerConfigured, type ProviderName } from "@/env";

/**
 * One place that turns "provider:model" into an AI SDK model, with the key from env.
 * Tests replace the resolver with setModelResolver() so nothing calls a real API.
 */

type Resolver = (provider: ProviderName, model: string) => LanguageModel;

let override: Resolver | null = null;

export function setModelResolver(r: Resolver | null) {
  override = r;
}

export function hasModelOverride(): boolean {
  return override !== null;
}

export function resolveModel(provider: ProviderName, model: string): LanguageModel {
  if (override) return override(provider, model);
  if (!providerConfigured(provider)) throw new Error(`${provider} is not configured (no API key)`);
  const e = env();
  switch (provider) {
    case "openai":
      return createOpenAI({ apiKey: e.OPENAI_API_KEY })(model);
    case "anthropic":
      return createAnthropic({ apiKey: e.ANTHROPIC_API_KEY })(model);
    case "google":
      return createGoogle({ apiKey: e.GOOGLE_GENERATIVE_AI_API_KEY })(model);
    case "perplexity":
      return createPerplexity({ apiKey: e.PERPLEXITY_API_KEY })(model);
  }
}

/** Provider-defined web search tool for each provider. Perplexity searches on its own. */
export function webSearchTools(provider: ProviderName): ToolSet | undefined {
  const e = env();
  if (e.WEB_SEARCH_OFF.includes(provider)) return undefined;
  switch (provider) {
    case "openai":
      return { web_search: createOpenAI({ apiKey: e.OPENAI_API_KEY }).tools.webSearch({}) };
    case "anthropic":
      return { web_search: createAnthropic({ apiKey: e.ANTHROPIC_API_KEY }).tools.webSearch_20260209({ maxUses: 5 }) };
    case "google":
      return { google_search: createGoogle({ apiKey: e.GOOGLE_GENERATIVE_AI_API_KEY }).tools.googleSearch({}) };
    case "perplexity":
      return undefined;
  }
}

export function modelUsable(provider: ProviderName): boolean {
  return override !== null || providerConfigured(provider);
}
