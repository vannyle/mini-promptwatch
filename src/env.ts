import { z } from "zod";

/**
 * All configuration is read and validated here. API keys are optional: a provider
 * without a key is simply "not configured" and its runs are skipped, never faked.
 */
const modelRef = z
  .string()
  .regex(/^(openai|anthropic|google|perplexity):[\w.\-]+$/, "expected provider:model-id");

const schema = z.object({
  DATABASE_URL: z.string().url(),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  PERPLEXITY_API_KEY: z.string().optional(),
  ANSWER_MODELS: z
    .string()
    .default("openai:gpt-6-astra,anthropic:claude-sonnet-5-5,google:gemini-3.8-flash,perplexity:sonar")
    .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(modelRef)),
  EXTRACT_MODEL: modelRef.default("anthropic:claude-sonnet-5-5"),
  GROUP_MODEL: modelRef.default("anthropic:claude-sonnet-5-5"),
  JUDGE_MODEL: modelRef.default("anthropic:claude-sonnet-5-5"),
  EMBEDDING_MODEL: modelRef.optional(),
  CRAWL_USER_AGENT: z.string().default("MiniPromptwatch/0.1 (fact-check demo; +https://github.com/)"),
  CRAWL_MAX_PAGES: z.coerce.number().int().positive().default(20),
  SCHEDULE_CRON: z.string().optional(),
  /** Requests per minute per provider, e.g. "google=12" for a free-tier key. Empty = no pacing. */
  PROVIDER_RPM: z
    .string()
    .default("")
    .transform((s, ctx) => {
      const out: Partial<Record<"openai" | "anthropic" | "google" | "perplexity", number>> = {};
      for (const part of s.split(",").map((x) => x.trim()).filter(Boolean)) {
        const m = /^(openai|anthropic|google|perplexity)=(\d+)$/.exec(part);
        if (!m || Number(m[2]) <= 0) {
          ctx.addIssue({ code: "custom", message: `expected provider=requests-per-minute, got "${part}"` });
          continue;
        }
        out[m[1] as keyof typeof out] = Number(m[2]);
      }
      return out;
    }),
  /** Providers to call without web search, e.g. "google" on a free-tier key without Search grounding. */
  WEB_SEARCH_OFF: z
    .string()
    .default("")
    .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(z.enum(["openai", "anthropic", "google", "perplexity"]))),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    // Treat `KEY=` (empty) the same as unset, so .env.example can list every key.
    const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export type ProviderName = "openai" | "anthropic" | "google" | "perplexity";

const keyFor: Record<ProviderName, keyof Env> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
};

export function providerConfigured(p: ProviderName): boolean {
  const v = env()[keyFor[p]];
  return typeof v === "string" && v.trim().length > 0;
}

export function parseModelRef(ref: string): { provider: ProviderName; model: string } {
  const [provider, ...rest] = ref.split(":");
  return { provider: provider as ProviderName, model: rest.join(":") };
}
