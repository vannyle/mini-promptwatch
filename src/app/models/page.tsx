import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { env, parseModelRef, providerConfigured } from "@/env";
import { Badge, Ext, Mono, PageHeader, Section, StatusDot } from "@/components/ui";
import { CATALOG, CHECKED_ON, ROLE_LABEL, type Role } from "@/lib/model-catalog";
import { modelName } from "@/lib/run-errors";

export const metadata: Metadata = { title: "Models" };

const ROLE_KIND: Record<Role, string> = { best: "ok", default: "related", budget: "pending", preview: "mixed" };

const ROLE: Record<string, [string, string]> = {
  EXTRACT_MODEL: ["Extract claims", "Splits each answer into single, checkable facts about the brand."],
  GROUP_MODEL: ["Group claims", "Merges the same fact worded differently by different models."],
  JUDGE_MODEL: ["Check claims", "Reads the brand's pages and decides whether each fact holds."],
};

function roleOf(ref: string): Role | undefined {
  for (const c of Object.values(CATALOG)) for (const m of c.models) if (m.ref === ref) return m.role;
}

function ModelRow({ title, description, model, ready, extra }: { title: string; description?: string; model: string; ready: boolean; extra?: string }) {
  return (
    <li className="flex items-start gap-3 px-5 py-4">
      <StatusDot tone={ready ? "ok" : "off"} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {title}
          {roleOf(model) && <Badge kind={ROLE_KIND[roleOf(model)!]} dot={false}>{ROLE_LABEL[roleOf(model)!]}</Badge>}
        </div>
        {description && <p className="text-[13px] text-muted">{description}</p>}
        <p className={`text-xs ${ready ? "text-muted" : "text-warn-fg"}`}>{ready ? `Ready${extra ? ` · ${extra}` : ""}` : "No API key: skipped, never faked"}</p>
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
  const inUse = new Set([...answers, ...roles].map((m) => `${m.provider}:${m.model}`));
  return (
      <div className="space-y-8">
        <PageHeader
          title="Models"
          description={`Set in .env (ANSWER_MODELS, EXTRACT_MODEL, GROUP_MODEL, JUDGE_MODEL and the provider keys). ${ready} of ${answers.length} answer models are ready.`}
        />
        <Section divider title="Answer models" description="They reply to every prompt, with web search where the provider and key allow it. Each one is a column on the Answers page.">
          <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
            {answers.map((m) => (
              <ModelRow key={`${m.provider}:${m.model}`} title={modelName(`${m.provider}:${m.model}`)} model={`${m.provider}:${m.model}`} ready={providerConfigured(m.provider)} extra={env().WEB_SEARCH_OFF.includes(m.provider) ? "web search off (WEB_SEARCH_OFF)" : "web search on"} />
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
        {Object.entries(CATALOG).map(([provider, c]) => (
          <Section
            key={provider}
            divider
            title={`${c.name}: which model to use`}
            description={
              <>
                Checked {CHECKED_ON} against <Ext href={c.docs}>Google&apos;s model docs</Ext>, pricing and rate limits. Model lists and free-tier limits change often; check again before a demo.
              </>
            }
          >
            <div className="table-card">
              <table className="table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Role</th>
                    <th>Free tier</th>
                    <th>Web search on free tier</th>
                    <th className="text-right">Paid, per 1M tokens in / out</th>
                  </tr>
                </thead>
                <tbody>
                  {c.models.map((m) => (
                    <tr key={m.ref}>
                      <td className="!whitespace-normal">
                        <div className="flex flex-wrap items-center gap-2 font-medium">
                          {modelName(m.ref)}
                          {inUse.has(m.ref) && <Badge kind="ok">In use</Badge>}
                        </div>
                        <Mono className="text-muted">{m.ref}</Mono>
                        <p className="mt-1 max-w-md text-xs text-muted">{m.note}</p>
                      </td>
                      <td>
                        <Badge kind={ROLE_KIND[m.role]} dot={false}>
                          {ROLE_LABEL[m.role]}
                        </Badge>
                      </td>
                      <td className={m.freeTier ? "" : "text-muted"}>{m.freeTier ? "Yes" : "No"}</td>
                      <td className="text-muted">{m.freeSearch ? "Yes" : "No"}</td>
                      <td className="text-right text-[13px]">{m.price}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {c.caveat && <p className="text-xs text-muted">{c.caveat}</p>}
          </Section>
        ))}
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
