import type { Metadata } from "next";
import { desc, eq, sql } from "drizzle-orm";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { A, Badge, Empty, ModelLabel, PageHeader, Section, usd, when } from "@/components/ui";
import { plural } from "@/lib/display";
import { isUuid, loadProject } from "@/lib/project";
import { modelKey } from "@/lib/queries";

export const metadata: Metadata = { title: "Runs" };

async function Runs({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await loadProject(params);
  const sp = await searchParams;
  const batches = await db()
    .select({
      b: schema.runBatches,
      total: sql<number>`(select count(*)::int from runs where batch_id = run_batches.id)`,
      ok: sql<number>`(select count(*)::int from runs where batch_id = run_batches.id and status = 'ok')`,
      failed: sql<number>`(select count(*)::int from runs where batch_id = run_batches.id and status = 'error')`,
      cost: sql<number | null>`(select sum(cost_usd)::float from runs where batch_id = run_batches.id)`,
    })
    .from(schema.runBatches)
    .where(eq(schema.runBatches.projectId, p.id))
    .orderBy(desc(schema.runBatches.startedAt))
    .limit(30);
  if (!batches.length) return <Empty title="No runs yet">Press Run → Full check on the overview.</Empty>;
  const back = (
    <div className="space-y-3">
      <PageHeader
          back={{ href: `/projects/${p.id}/prompts`, label: "Answers" }} title="Batch history" description="Every run is one batch. Pick one to see its prompt × model grid." />
    </div>
  );
  const selected = typeof sp.batch === "string" && isUuid(sp.batch) ? sp.batch : batches[0].b.id;
  const runs = await db()
    .select({
      r: schema.runs,
      brand: sql<boolean>`exists (select 1 from run_mentions m where m.run_id = runs.id and m.is_brand)`,
      claims: sql<number>`(select count(*)::int from claim_mentions c where c.run_id = runs.id)`,
    })
    .from(schema.runs)
    .where(eq(schema.runs.batchId, selected))
    .orderBy(schema.runs.createdAt);
  const prompts = [...new Map(runs.map(({ r }) => [r.promptId ?? r.promptText, r.promptText])).entries()];
  const models = [...new Set(runs.map(({ r }) => modelKey(r.provider, r.model)))];

  return (
    <div className="space-y-8">
      {back}
      <Section divider title="Batches" description="Most recent first. The selected batch is shown below.">
        <div className="table-card">
          <table className="table">
            <thead>
              <tr>
                <th>Started</th>
                <th>Trigger</th>
                <th>Answers</th>
                <th>Failed</th>
                <th>Answer cost</th>
              </tr>
            </thead>
            <tbody>
              {batches.map(({ b, total, ok, failed, cost }) => (
                <tr key={b.id} className={b.id === selected ? "[&>td]:bg-selected" : ""}>
                  <td>
                    <A href={`/projects/${p.id}/runs?batch=${b.id}`}>{when(b.startedAt)}</A>
                  </td>
                  <td>{b.trigger}</td>
                  <td className="tabular-nums">
                    {ok}/{total}
                  </td>
                  <td className="tabular-nums">{failed}</td>
                  <td className="tabular-nums">{cost === null && ok > 0 ? "price not set" : usd(cost ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section divider title="Prompt × model in this batch">
        <div className="table-card">
          <table className="table">
            <thead>
              <tr>
                <th>Prompt</th>
                {models.map((m) => (
                  <th key={m}>
                    <ModelLabel model={m} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {prompts.map(([key, text]) => (
                <tr key={key}>
                  <td className="min-w-64">{text}</td>
                  {models.map((m) => {
                    const c = runs.find(({ r }) => (r.promptId ?? r.promptText) === key && modelKey(r.provider, r.model) === m);
                    if (!c) return <td key={m} />;
                    const { r } = c;
                    return (
                      <td key={m} className="whitespace-nowrap">
                        <A href={`/projects/${p.id}/runs/${r.id}`}>
                          {r.status === "ok" ? (
                            c.brand ? (
                              <Badge kind="ok">Mentioned</Badge>
                            ) : (
                              <Badge kind="pending" dot={false}>
                                Not mentioned
                              </Badge>
                            )
                          ) : r.status === "error" ? (
                            <span title={r.error ?? ""}>
                              <Badge kind="error">Error</Badge>
                            </span>
                          ) : (
                            <span className="text-muted">pending</span>
                          )}
                        </A>
                        {r.status === "ok" && (
                          <div className="text-xs text-muted">
                            {plural(c.claims, "claim")} · {plural(r.citations.length, "citation")}
                            {r.latencyMs ? ` · ${(r.latencyMs / 1000).toFixed(1)}s` : ""}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

export default function Page(props: PageProps<"/projects/[id]/runs">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <Runs params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
