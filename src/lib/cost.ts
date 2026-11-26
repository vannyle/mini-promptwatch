/**
 * Versioned price table and usage → USD.
 *
 * Prices are USD per 1M tokens, plus a fee per 1,000 web searches. A model that is
 * not in the table has an unknown cost (null), which the UI shows as "price not set"
 * rather than guessing.
 *
 * PRICE_TABLE_VERSION changes whenever a price changes, so stored costs can be traced
 * back to the table that produced them.
 *
 * Fill in or check every row against the provider's official pricing page before a
 * demo. Rows marked `verified: false` were not checked against a pricing page.
 */

export const PRICE_TABLE_VERSION = "2026-11-26";

export type Price = {
  inputPerM: number;
  outputPerM: number;
  /** Fee per 1,000 web search calls, if the provider charges one. */
  webSearchPer1k?: number;
  /** Flat fee per request (Perplexity charges per request on top of tokens). */
  perRequest?: number;
  verified: boolean;
};

export const PRICES: Record<string, Price> = {
  // Anthropic list prices for Claude Sonnet 5.5 ($2 / $10 per MTok).
  // Web search: $10 per 1,000 searches.
  "anthropic:claude-sonnet-5-5": { inputPerM: 2, outputPerM: 10, webSearchPer1k: 10, verified: true },
  "anthropic:claude-opus-5-5": { inputPerM: 4, outputPerM: 20, webSearchPer1k: 10, verified: true },
  "anthropic:claude-haiku-5-5": { inputPerM: 0.1, outputPerM: 0.5, webSearchPer1k: 10, verified: true },
};

/** Extra prices from the PRICES_JSON env var: {"provider:model": {inputPerM, outputPerM, ...}}. */
function overrides(): Record<string, Price> {
  const raw = process.env.PRICES_JSON;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, Omit<Price, "verified"> & { verified?: boolean }>;
    return Object.fromEntries(
      Object.entries(parsed).map(([k, v]) => [k, { ...v, verified: v.verified ?? true }]),
    );
  } catch {
    return {};
  }
}

export function priceFor(provider: string, model: string): Price | null {
  const key = `${provider}:${model}`;
  return overrides()[key] ?? PRICES[key] ?? null;
}

export type Usage = { inputTokens: number; outputTokens: number; webSearchCalls?: number; requests?: number };

export function costUsd(provider: string, model: string, usage: Usage): number | null {
  const p = priceFor(provider, model);
  if (!p) return null;
  const tokens = (usage.inputTokens * p.inputPerM + usage.outputTokens * p.outputPerM) / 1_000_000;
  const search = ((usage.webSearchCalls ?? 0) * (p.webSearchPer1k ?? 0)) / 1000;
  const req = (usage.requests ?? 1) * (p.perRequest ?? 0);
  return round6(tokens + search + req);
}

export function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** Sum costs where some may be unknown; reports whether any part was unknown. */
export function sumCosts(costs: Array<number | null | undefined>): { total: number; unknown: number } {
  let total = 0;
  let unknown = 0;
  for (const c of costs) {
    if (c === null || c === undefined) unknown++;
    else total += c;
  }
  return { total: round6(total), unknown };
}
