import { desc, eq } from "drizzle-orm";
import { ChevronRight, CircleAlert, CircleCheck, KeyRound, Play, TrendingDown, TriangleAlert, Wrench } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { runStep } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { FixesList } from "@/components/fixes-list";
import { A, ago, Delta, Empty, Kpi, KpiStrip, label, Meter, Mono, OutcomeBar, PageHeader, pct, Section, Sparkline, usd } from "@/components/ui";
import { sumCosts } from "@/lib/cost";
import { loadProject } from "@/lib/project";
import { claimsWithOutcomes, costByPurpose, mentionRateByBatch, needsUpdateList, projectScore, shareOfVoice, visibilityByModel } from "@/lib/queries";
import { enabledModels } from "@/pipeline/run-prompts";

type Attention = { tone: "bad" | "warn" | "info"; icon: typeof CircleAlert; text: string; href?: string };

const TONE_ICON = { bad: "text-bad", warn: "text-warn", info: "text-subtle" } as const;

/**
 * The Overview leads with what needs attention, then answers three questions in order:
 * are we visible, is what the models say true, and which of our pages should we fix.
 * Cost and single steps sit at the bottom, collapsed: they are for running the tool.
 */
async function Overview({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadProject(params);
  const [batch] = await db()
    .select()
    .from(schema.runBatches)
    .where(eq(schema.runBatches.projectId, p.id))
    .orderBy(desc(schema.runBatches.startedAt))
    .limit(1);
  const [vis, sc, claims, flags, costAll, costBatch, sov, trend] = await Promise.all([
    visibilityByModel(p.id, batch?.id),
    projectScore(p.id),
    claimsWithOutcomes(p.id),
    needsUpdateList(p.id),
    costByPurpose(p.id),
    batch ? costByPurpose(p.id, batch.startedAt) : Promise.resolve([]),
    shareOfVoice(p.id, batch?.id ?? null),
    mentionRateByBatch(p.id),
  ]);
  const models = enabledModels();
  const total = (rows: typeof costAll) => sumCosts(rows.map((r) => r.cost).concat(rows.flatMap((r) => Array(r.unpriced).fill(null))));
  const batchCost = total(costBatch);
  const run = runStep.bind(null, p.id, "full");
  const base = `/projects/${p.id}`;

  // Visible?
  const modelRows = Object.entries(vis.byModel);
  const okAnswers = modelRows.reduce((s, [, v]) => s + v.ok, 0);
  const brandAnswers = modelRows.reduce((s, [, v]) => s + Math.round((v.visibility ?? 0) * v.ok), 0);
  const mentionRate = okAnswers ? brandAnswers / okAnswers : null;
  const sovTotal = sov.reduce((s, x) => s + x.answers, 0);
  const brandIdx = sov.findIndex((x) => x.isBrand);
  const brandSov = brandIdx >= 0 && sovTotal ? sov[brandIdx].answers / sovTotal : null;
  const prevRate = trend.length >= 2 ? trend[trend.length - 2].rate : null;
  const lastRate = trend.length >= 1 ? trend[trend.length - 1].rate : null;

  // True?
  const outcomeParts = [
    { key: "confirmed", n: claims.filter((c) => c.outcome && c.effective === "confirmed").length },
    { key: "conflicting", n: claims.filter((c) => c.outcome && c.effective === "conflicting").length },
    { key: "inconclusive", n: claims.filter((c) => c.outcome && c.effective === "inconclusive").length },
    { key: "unchecked", n: claims.filter((c) => !c.outcome).length },
  ];
  const unmarked = claims.filter((c) => !c.mark);
  const conflicting = unmarked.filter((c) => c.outcome === "conflicting").length;
  const toReview = unmarked.filter((c) => c.outcome !== "confirmed").length;
  const unchecked = outcomeParts[3].n;

  // Needs attention: the few things worth acting on now, worst first.
  const attention: Attention[] = [];
  if (!models.length)
    attention.push({ tone: "bad", icon: KeyRound, text: "No answer model has an API key. Add ANTHROPIC_API_KEY (or another key) to .env and restart." });
  if (flags.length)
    attention.push({
      tone: "bad",
      icon: Wrench,
      text: `${flags.length} brand page${flags.length === 1 ? " states" : "s state"} something your authoritative page contradicts`,
      href: `${base}/fixes`,
    });
  if (conflicting)
    attention.push({
      tone: "bad",
      icon: CircleAlert,
      text: `${conflicting} claim${conflicting === 1 ? "" : "s"} the models repeat ${conflicting === 1 ? "conflicts" : "conflict"} with your site`,
      href: `${base}/claims?view=conflicting`,
    });
  if (lastRate !== null && prevRate !== null && lastRate < prevRate)
    attention.push({
      tone: "warn",
      icon: TrendingDown,
      text: `Mention rate dropped ${Math.round((prevRate - lastRate) * 100)} pts since the previous run`,
      href: `${base}/prompts`,
    });
  for (const [m, v] of modelRows)
    if (v.ok < v.total)
      attention.push({ tone: "warn", icon: TriangleAlert, text: `${m}: ${v.total - v.ok} of ${v.total} answers failed in the last run`, href: `${base}/prompts` });
  if (toReview - conflicting > 0)
    attention.push({
      tone: "info",
      icon: CircleAlert,
      text: `${toReview - conflicting} more claim${toReview - conflicting === 1 ? "" : "s"} to review${unchecked ? `, ${unchecked} not checked yet` : ""}`,
      href: `${base}/claims`,
    });

  return (
    <div className="space-y-10">
      <PageHeader
        site={p.websiteUrl}
        title="Overview"
        description={
          <span className="flex flex-wrap items-center gap-x-2">
            {batch ? (
              <span>
                Last run {ago(batch.startedAt)} · {usd(batchCost.total)}
                {batchCost.unknown ? ` + ${batchCost.unknown} unpriced` : ""}
              </span>
            ) : (
              <span>Not run yet</span>
            )}
            <span aria-hidden>·</span>
            <span>{models.length ? `${models.length} answer model${models.length === 1 ? "" : "s"}` : "no answer model configured"}</span>
          </span>
        }
        actions={
          <form action={run}>
            <SubmitButton pendingText="Starting…" title={models.length ? `Answers every prompt on ${models.map((m) => m.model).join(", ")}` : undefined}>
              <Play aria-hidden className="size-3.5" /> Run all
            </SubmitButton>
          </form>
        }
      />

      {models.length > 0 && !batch && (
        <Empty title="No answers yet" icon={Play}>
          Press Run all to ask every prompt on each model, then extract claims, fetch the brand&apos;s pages and check them.
        </Empty>
      )}

      <Section title="Needs attention" description="The few things worth acting on now, worst first.">
        {attention.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-[10px] border border-line px-3 py-2.5 text-[13px] text-muted">
            <CircleCheck aria-hidden className="size-4 text-ok" strokeWidth={1.75} />
            Nothing needs attention right now.
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
            {attention.map((a, i) => {
              const body = (
                <>
                  <a.icon aria-hidden className={`size-4 shrink-0 ${TONE_ICON[a.tone]}`} strokeWidth={1.75} />
                  <span className="flex-1">{a.text}</span>
                  {a.href && <ChevronRight aria-hidden className="size-4 text-subtle" />}
                </>
              );
              return (
                <li key={i}>
                  {a.href ? (
                    <Link href={a.href} className="flex items-center gap-2.5 px-3 py-2.5 text-[13px] hover:bg-panel">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-2.5 px-3 py-2.5 text-[13px]">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <KpiStrip>
        <Kpi
          title="Mention rate"
          value={pct(mentionRate)}
          aside={<Sparkline values={trend.map((t) => t.rate!)} label={`Mention rate over the last ${trend.length} runs`} />}
          sub={
            okAnswers ? (
              trend.length >= 2 ? (
                <Delta now={lastRate} before={prevRate} />
              ) : (
                `${brandAnswers} of ${okAnswers} answers`
              )
            ) : (
              "no answers yet"
            )
          }
        />
        <Kpi
          title="Share of voice"
          value={pct(brandSov)}
          sub={sov.length ? (brandSov === null ? "brand not mentioned" : `#${brandIdx + 1} of ${sov.length} brands`) : "no mentions yet"}
        />
        <Kpi
          title="Accuracy"
          value={pct(sc.overall.accuracy)}
          sub={sc.overall.mentions ? `${sc.overall.confirmed} of ${sc.overall.mentions} claim mentions confirmed` : "no claims yet"}
          href={`${base}/claims`}
        />
        <Kpi
          title="Pages to fix"
          value={<span className={flags.length ? "text-bad-fg" : ""}>{flags.length}</span>}
          sub={flags.length ? "contradict your authoritative page" : "no brand page flagged"}
          href={`${base}/fixes`}
        />
      </KpiStrip>

      <Section divider title="Are we visible?" description="Last run. Rate = answers that mention the brand ÷ answers that came back without an error.">
        {modelRows.length === 0 ? (
          <Empty title="Nothing to measure yet">Visibility appears after the first run.</Empty>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="table-card">
              <table className="table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th className="w-2/5">Mentions {p.name}</th>
                    <th className="text-right">Rate</th>
                    <th className="text-right">Answers</th>
                  </tr>
                </thead>
                <tbody>
                  {modelRows.map(([m, v]) => (
                    <tr key={m}>
                      <td className="whitespace-nowrap">
                        <Mono>{m}</Mono>
                      </td>
                      <td>
                        <Meter value={v.visibility} label={`${m} mention rate`} />
                      </td>
                      <td className="text-right">{pct(v.visibility)}</td>
                      <td className="text-right text-muted">
                        {v.ok}/{v.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-medium text-muted">Share of voice</h3>
                <span className="text-xs text-muted">answers mentioning each brand</span>
              </div>
              {sov.length === 0 ? (
                <Empty>No brand or competitor mentions yet.</Empty>
              ) : (
                <ul className="space-y-2.5 text-[13px]">
                  {sov.map((s) => (
                    <li key={s.entity} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-3">
                      <span className={`truncate ${s.isBrand ? "font-medium" : "text-muted"}`}>{s.entity}</span>
                      <Meter value={sovTotal ? s.answers / sovTotal : 0} label={`${s.entity} share of voice`} highlight={s.isBrand} />
                      <span className="text-right tabular-nums text-muted">{s.answers}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Section>

      <Section
        divider
        title="Is what they say true?"
        description="All time. Accuracy = mentions of confirmed claims ÷ all claim mentions; your marks replace the evidence outcome."
        actions={
          toReview > 0 ? (
            <A href={`${base}/claims`} className="text-accent-fg">
              Review {toReview} claim{toReview === 1 ? "" : "s"} →
            </A>
          ) : undefined
        }
      >
        {claims.length === 0 ? (
          <Empty title="No claims yet">They appear after the answers are extracted and grouped.</Empty>
        ) : (
          <div className="space-y-6">
            <OutcomeBar parts={outcomeParts} hrefFor={(k) => `${base}/claims?view=${k}`} />
            <div className="table-card">
              <table className="table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th className="w-2/5">Claim mentions confirmed</th>
                    <th className="text-right">Accuracy</th>
                    <th className="text-right" title="Confirmed ÷ (confirmed + conflicting)">
                      Of checkable
                    </th>
                    <th className="text-right">Mentions</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(sc.byModel).map(([m, s]) => (
                    <tr key={m}>
                      <td className="whitespace-nowrap">
                        <Mono>{m}</Mono>
                      </td>
                      <td>
                        <Meter value={s.accuracy} label={`${m} accuracy`} />
                      </td>
                      <td className="text-right">{pct(s.accuracy)}</td>
                      <td className="text-right text-muted">{pct(s.verifiableAccuracy)}</td>
                      <td className="text-right text-muted">{s.mentions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Section>

      <Section
        divider
        title="What should we fix?"
        actions={
          flags.length > 3 ? (
            <A href={`${base}/fixes`} className="text-accent-fg">
              All {flags.length} pages →
            </A>
          ) : undefined
        }
      >
        {flags.length === 0 ? (
          <Empty title="Nothing to fix" icon={CircleCheck}>
            No brand page contradicts an authoritative page.{claims.length ? "" : " This fills in once claims have been checked."}
          </Empty>
        ) : (
          <FixesList projectId={p.id} flags={flags} limit={3} />
        )}
      </Section>

      <details className="group rounded-[10px] border border-line">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[13px] font-medium hover:bg-panel [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-4 text-subtle transition-transform group-open:rotate-90" />
          Run single steps and see cost
        </summary>
        <div className="space-y-8 border-t border-line p-4">
          <Section title="Steps" description="Each step saves its results and can be re-run without duplicating data.">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["run", "Answer prompts"],
                  ["extract", "Extract claims"],
                  ["group", "Group claims"],
                  ["crawl", "Fetch evidence"],
                  ["judge", "Check new claims"],
                  ["judge_all", "Re-check all claims"],
                ] as const
              ).map(([step, name]) => (
                <form key={step} action={runStep.bind(null, p.id, step)}>
                  <SubmitButton variant="secondary" pendingText="Starting…">
                    {name}
                  </SubmitButton>
                </form>
              ))}
            </div>
          </Section>

          <Section title="Cost by step" description="From the llm_calls table. Unpriced calls use a model missing from src/lib/cost.ts (or PRICES_JSON).">
            {costAll.length === 0 ? (
              <Empty>No model calls yet.</Empty>
            ) : (
              <div className="table-card">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Step</th>
                      <th className="text-right">Last run</th>
                      <th className="text-right">All time</th>
                      <th className="text-right">Calls</th>
                      <th className="text-right">Tokens in / out</th>
                      <th className="text-right">Web searches</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(["answer", "extract", "group", "judge", "embed"] as const).map((purpose) => {
                      const a = costAll.find((r) => r.purpose === purpose);
                      const b = costBatch.find((r) => r.purpose === purpose);
                      if (!a) return null;
                      return (
                        <tr key={purpose}>
                          <td>{purpose === "answer" ? "Answers (incl. web search fees)" : label(purpose)}</td>
                          <td className="text-right">
                            <Mono>{b ? usd(b.cost ?? 0, b.unpriced) : "—"}</Mono>
                          </td>
                          <td className="text-right">
                            <Mono>{usd(a.cost ?? 0, a.unpriced)}</Mono>
                          </td>
                          <td className="text-right">{a.calls}</td>
                          <td className="text-right">
                            {a.input.toLocaleString()} / {a.output.toLocaleString()}
                          </td>
                          <td className="text-right">{a.searches}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </div>
      </details>
    </div>
  );
}

export default function Page({ params }: PageProps<"/projects/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview params={params} />
    </Suspense>
  );
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the overview" className="space-y-10">
      <div className="skeleton h-7 w-40" />
      <div className="skeleton h-28 w-full" />
      <div className="space-y-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skeleton h-9 w-full" />
        ))}
      </div>
    </div>
  );
}
