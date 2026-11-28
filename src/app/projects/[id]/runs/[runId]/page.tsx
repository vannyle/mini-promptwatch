import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { A, Badge, Empty, Ext, Highlighted, ModelLabel, OutcomeBadge, PageHeader, Section, type Highlight, usd, when } from "@/components/ui";
import { brandEntity, competitorEntities, findAliasRanges } from "@/lib/mentions";
import { isUuid, loadProject } from "@/lib/project";
import { claimsWithOutcomes } from "@/lib/queries";

export const metadata: Metadata = { title: "Run" };

async function RunView({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const p = await loadProject(params);
  const { runId } = await params;
  if (!isUuid(runId)) notFound();
  const [run] = await db()
    .select()
    .from(schema.runs)
    .where(and(eq(schema.runs.id, runId), eq(schema.runs.projectId, p.id)));
  if (!run) notFound();
  const mentions = await db().select().from(schema.runMentions).where(eq(schema.runMentions.runId, run.id));
  const claimMentions = await db().select().from(schema.claimMentions).where(eq(schema.claimMentions.runId, run.id));
  const claims = await claimsWithOutcomes(p.id);
  const claimById = new Map(claims.map((c) => [c.claimId, c]));
  const text = run.answerText ?? "";

  const highlights: Highlight[] = [
    ...claimMentions.map((m) => ({
      start: m.spanStart,
      end: m.spanEnd,
      className: "bg-warn-bg text-inherit underline decoration-warn decoration-2 underline-offset-4",
      title: m.statement,
      id: `claim-${m.id}`,
    })),
    ...findAliasRanges(text, brandEntity(p).aliases).map(([s, e]) => ({
      start: s,
      end: e,
      className: "bg-ok-bg text-inherit font-medium",
      title: "brand mention",
    })),
    ...competitorEntities(p.competitors).flatMap((c) =>
      findAliasRanges(text, c.aliases).map(([s, e]) => ({ start: s, end: e, className: "bg-selected text-inherit", title: c.name })),
    ),
  ];

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <PageHeader
          back={{ href: `/projects/${p.id}/runs?batch=${run.batchId}`, label: "Batch" }}
          title={run.promptText}
          description={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <ModelLabel model={`${run.provider}:${run.model}`} />
              <Badge kind={run.status} />
              <span>{when(run.createdAt)}</span>
              {run.latencyMs !== null && <span>· {(run.latencyMs / 1000).toFixed(1)}s</span>}
              <span>· {run.webSearchUsed ? "web search used" : "no web search"}</span>
              {run.status === "ok" && <span>· {run.costUsd === null ? "price not set" : usd(run.costUsd)}</span>}
            </span>
          }
        />
      </div>

      {run.status === "error" && <Empty title="This call failed">{run.error}</Empty>}

      {run.status === "ok" && (
        <>
          <Section divider title="Answer">
            <div className="flex flex-wrap gap-3 text-xs text-muted">
              <span>
                <mark className="rounded bg-ok-bg px-1 text-inherit">brand</mark>
              </span>
              <span>
                <mark className="rounded bg-selected px-1 text-inherit">competitor</mark>
              </span>
              <span>
                <mark className="rounded bg-warn-bg px-1 text-inherit">claim span</mark>
              </span>
            </div>
            <div className="whitespace-pre-wrap rounded-[10px] border border-line p-5 text-[14px] leading-7">
              <Highlighted text={text} ranges={highlights} />
            </div>
            <div className="text-sm text-muted">
              Mentions: {mentions.length ? mentions.map((m) => `${m.entity} ×${m.count}`).join(", ") : "none"}
            </div>
          </Section>

          <Section divider title={`Claims (${claimMentions.length})`} description="Checkable facts about the brand extracted from this answer.">
            {claimMentions.length === 0 ? (
              <Empty>No checkable claims about the brand were extracted from this answer.</Empty>
            ) : (
              <ul className="divide-y divide-line rounded-[10px] border border-line text-[13px]">
                {claimMentions.map((m) => {
                  const c = m.claimId ? claimById.get(m.claimId) : undefined;
                  return (
                    <li key={m.id} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <span>
                        <a href={`#claim-${m.id}`}>{m.statement}</a>
                      </span>
                      {c ? (
                        <A href={`/projects/${p.id}/claims/${c.propositionId}`}>
                          <OutcomeBadge outcome={c.outcome} leaning={c.leaning} mark={c.mark} />
                        </A>
                      ) : (
                        <span className="text-xs text-muted">not grouped yet</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section divider title={`Citations (${run.citations.length})`} description="Pages the model cited with web search.">
            {run.citations.length === 0 ? (
              <Empty>No citations.</Empty>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {run.citations.map((c) => (
                  <li key={c.url}>
                    <Ext href={c.url}>{c.title ? `${c.title} · ${c.url}` : c.url}</Ext>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

export default function Page({ params }: PageProps<"/projects/[id]/runs/[runId]">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <RunView params={params} />
    </Suspense>
  );
}
