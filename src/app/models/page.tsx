import { connection } from "next/server";
import { Suspense } from "react";
import { env, parseModelRef, providerConfigured } from "@/env";
import { AppShell } from "@/components/shell";
import { Mono, PageHeader, Section, StatusDot } from "@/components/ui";

const ROLE: Record<string, [string, string]> = {
  EXTRACT_MODEL: ["Extract claims", "Splits each answer into single, checkable facts about the brand."],
  GROUP_MODEL: ["Group claims", "Merges the same fact worded differently by different models."],
  JUDGE_MODEL: ["Check claims", "Reads the brand's pages and decides whether each fact holds."],
};

function ModelRow({ title, description, model, ready }: { title: string; description?: string; model: string; ready: boolean }) {
  return (
    <li className="flex items-start gap-3 px-5 py-4">
      <StatusDot tone={ready ? "ok" : "off"} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="text-sm font-medium">{title}</div>
        {description && <p className="text-[13px] text-muted">{description}</p>}
        <p className={`text-xs ${ready ? "text-muted" : "text-warn-fg"}`}>{ready ? "Ready" : "No API key: skipped, never faked"}</p>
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
  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          title="Models"
          description={`Set in .env (ANSWER_MODELS, EXTRACT_MODEL, GROUP_MODEL, JUDGE_MODEL and the provider keys). ${ready} of ${answers.length} answer models are ready.`}
        />
        <Section divider title="Answer models" description="They reply to every prompt with web search on. Each one is a column on the Answers page.">
          <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
            {answers.map((m) => (
              <ModelRow key={`${m.provider}:${m.model}`} title={`${m.provider}:${m.model}`} model={m.provider} ready={providerConfigured(m.provider)} />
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
              />
            ))}
          </ul>
        </Section>
      </div>
    </AppShell>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="min-h-dvh" />}>
      <Models />
    </Suspense>
  );
}
