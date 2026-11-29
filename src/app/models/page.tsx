import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { env, parseModelRef, providerConfigured } from "@/env";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { ProviderLogo } from "@/components/brand";
import { Mono, PageHeader, Section, StatusDot, usd } from "@/components/ui";
import { modelName } from "@/lib/run-errors";

export const metadata: Metadata = { title: "Models" };

const ROLE: Record<string, [string, string, "extract" | "group" | "judge"]> = {
  EXTRACT_MODEL: ["Extract claims", "Splits each answer into single, checkable facts about the brand.", "extract"],
  GROUP_MODEL: ["Group claims", "Merges the same fact worded differently by different models.", "group"],
  JUDGE_MODEL: ["Check claims", "Reads the brand's pages and decides whether each fact holds.", "judge"],
};

type Spend = { calls: number; cost: number | null };

/** What each model has cost so far in each job (answer, extract, group, judge), over every project. */
async function spendByModel(): Promise<Map<string, Spend>> {
  const rows = await db()
    .select({
      provider: schema.llmCalls.provider,
      model: schema.llmCalls.model,
      purpose: schema.llmCalls.purpose,
      calls: sql<number>`count(*)::int`,
      cost: sql<number | null>`sum(${schema.llmCalls.costUsd})::float`,
    })
    .from(schema.llmCalls)
    .groupBy(schema.llmCalls.provider, schema.llmCalls.model, schema.llmCalls.purpose);
  return new Map(rows.map((r) => [`${r.purpose}|${r.provider}:${r.model}`, { calls: r.calls, cost: r.cost }]));
}

function spent(s: Spend | undefined): string {
  if (!s) return "not used yet";
  const calls = `${s.calls.toLocaleString("en-US")} call${s.calls === 1 ? "" : "s"}`;
  return s.cost === null ? `${calls} so far, not in the price table` : `${usd(s.cost)} so far over ${calls}`;
}

function ModelRow({ title, description, model, ready, extra }: { title: string; description?: string; model: string; ready: boolean; extra?: string }) {
  return (
    <li className="flex items-start gap-3 px-5 py-4">
      <StatusDot tone={ready ? "ok" : "off"} />
      <ProviderLogo model={model} size={20} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="text-sm font-medium">{title}</div>
        {description && <p className="text-[13px] text-muted">{description}</p>}
        <p className={`text-xs ${ready ? "text-muted" : "text-warn-fg"}`}>{ready ? "Ready" : "No API key: skipped, never faked"}</p>
        {extra && <p className="text-xs text-muted">{extra}</p>}
      </div>
      <Mono className="hidden shrink-0 text-muted sm:block">{model}</Mono>
    </li>
  );
}

/** Which models answer prompts and which run the fact-check, and whether each has a key. */
async function Models() {
  await connection();
  const answers = env().ANSWER_MODELS.map(parseModelRef);
  const roles = (["EXTRACT_MODEL", "GROUP_MODEL", "JUDGE_MODEL"] as const).map((k) => ({ k, ...parseModelRef(env()[k]) }));
  const ready = answers.filter((m) => providerConfigured(m.provider)).length;
  const spend = await spendByModel();
  return (
      <div className="space-y-8">
        <PageHeader
          title="Models"
          description={`Set in .env (ANSWER_MODELS, EXTRACT_MODEL, GROUP_MODEL, JUDGE_MODEL and the provider keys). ${ready} of ${answers.length} answer models are ready. Costs are over every project, from the call log.`}
        />
        <Section divider title="Answer models" description="They reply to every prompt, with web search where the provider and key allow it. Each one is a column on the Answers page.">
          <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
            {answers.map((m) => (
              <ModelRow key={`${m.provider}:${m.model}`} title={modelName(`${m.provider}:${m.model}`)} model={`${m.provider}:${m.model}`} ready={providerConfigured(m.provider)} extra={`${env().WEB_SEARCH_OFF.includes(m.provider) ? "Web search off (WEB_SEARCH_OFF)" : "Web search on"} · ${spent(spend.get(`answer|${m.provider}:${m.model}`))}`} />
            ))}
          </ul>
        </Section>
        <Section divider title="Fact-check models" description="They turn answers into claims and check them against the brand's own pages.">
          <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
            {roles.map((m) => (
              <ModelRow
                key={m.k}
                title={ROLE[m.k][0]}
                description={ROLE[m.k][1]}
                model={`${m.provider}:${m.model}`}
                ready={providerConfigured(m.provider)}
                extra={`${modelName(`${m.provider}:${m.model}`)} · ${spent(spend.get(`${ROLE[m.k][2]}|${m.provider}:${m.model}`))}`}
              />
            ))}
          </ul>
        </Section>
      </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="min-h-dvh" />}>
      <Models />
    </Suspense>
  );
}
