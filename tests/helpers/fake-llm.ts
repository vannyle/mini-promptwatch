import type { LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";

/**
 * A fake model for tests: it answers each purpose (answer, extract, group, judge) from
 * fixed rules, so the whole pipeline runs with no keys and no network. A provider
 * listed in `failProviders` throws, to test "one model fails, the rest are kept".
 */

type Opts = { answer: string; failProviders?: string[] };

function promptText(options: { prompt: Array<{ role: string; content: unknown }> }): { system: string; user: string } {
  let system = "";
  let user = "";
  for (const m of options.prompt) {
    const text =
      typeof m.content === "string"
        ? m.content
        : (m.content as Array<{ type: string; text?: string }>).map((p) => p.text ?? "").join("");
    if (m.role === "system") system += text;
    else if (m.role === "user") user += text;
  }
  return { system, user };
}

function result(text: string) {
  return {
    content: [{ type: "text" as const, text }],
    finishReason: { unified: "stop" as const, raw: undefined },
    usage: {
      inputTokens: { total: 1000, noCache: 1000, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 200, text: 200, reasoning: undefined },
    },
    warnings: [],
  };
}

function extract(user: string) {
  const answer = user.split('"""')[1] ?? "";
  const claims = [
    ["Neon has a free plan with 0.5 GB of storage.", "a free plan with 0.5 GB of storage", "plans_limits", "Free plan storage", "0.5 GB"],
    ["Neon's Launch plan costs $19 per month.", "The Launch plan costs $19 per month", "pricing", "Launch plan monthly price", "$19/month"],
    ["Neon supports database branching.", "Neon supports database branching", "features", "Database branching", "yes"],
    // Invented: its quote is not in the answer, so the check after the call drops it.
    ["Neon offers a lifetime deal.", "a lifetime deal for $99", "pricing", "Lifetime deal", "$99"],
  ]
    .filter(([, quote]) => quote === "a lifetime deal for $99" || answer.includes(quote))
    .map(([statement, answer_quote, topic, attribute, value]) => ({
      statement,
      answer_quote,
      topic,
      attribute,
      value,
      polarity: "affirms",
      time_qualifier: null,
    }));
  return { claims };
}

function group(user: string) {
  const attr = user.match(/^New claim: .*\[attribute: ([^;]+);/m)?.[1];
  const statement = user.match(/^New claim: (.*?)\s+\[attribute/m)?.[1] ?? "";
  const cand = [...user.matchAll(/^(C\d+): .*\[attribute: ([^;]+);/gm)].find((m) => m[2] === attr);
  if (cand) return { decision: "same", candidate: cand[1], new_statement: null, new_polarity: null, reason: "same attribute" };
  return { decision: "new", candidate: null, new_statement: statement, new_polarity: "affirms", reason: "no match" };
}

const JUDGE_RULES: Array<{ when: RegExp; path: RegExp; text: string; stance: string; as_of?: string }> = [
  { when: /free plan/i, path: /\/pricing$/, text: "Free | 0.5 GB | $0", stance: "supports" },
  { when: /\$19/, path: /\/pricing$/, text: "Launch | 10 GB | $5 / month", stance: "contradicts" },
  { when: /\$19/, path: /\/faq$/, text: "The Launch plan costs $19 per month.", stance: "supports" },
  { when: /\$19/, path: /\/blog\//, text: "Previously, the Launch plan cost $19 per month.", stance: "supports", as_of: "past" },
  { when: /branching/i, path: /\/docs\//, text: "Neon supports instant database branching.", stance: "supports" },
  // Not on any page: verification must reject it.
  { when: /./, path: /\/pricing$/, text: "Neon is free forever for everyone.", stance: "supports" },
];

function judge(user: string) {
  const statement = user.match(/^Statement: (.*)$/m)?.[1] ?? "";
  const pages = [...user.matchAll(/^\[(P\d+)\] (\S+)/gm)].map((m) => ({ ref: m[1], url: m[2] }));
  return {
    pages: pages.map((p) => ({
      page_ref: p.ref,
      quotes: JUDGE_RULES.filter((r) => r.when.test(statement) && r.path.test(p.url)).map((r) => ({
        text: r.text,
        stance: r.stance,
        hint: "none",
        as_of: r.as_of ?? "current",
        explanation: "test",
      })),
    })),
  };
}

export function fakeResolver(opts: Opts) {
  return (provider: string, model: string): LanguageModel =>
    new MockLanguageModelV4({
      provider,
      modelId: model,
      doGenerate: async (options) => {
        if (opts.failProviders?.includes(provider)) throw new Error(`${provider} is down`);
        const { system, user } = promptText(options as never);
        if (/extract checkable factual claims/.test(system)) return result(JSON.stringify(extract(user)));
        if (/same fact as an existing proposition/.test(system)) return result(JSON.stringify(group(user)));
        if (/check one statement about a brand/.test(system)) return result(JSON.stringify(judge(user)));
        return result(opts.answer);
      },
    });
}
