import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { ChevronRight, CircleAlert, CircleCheck, KeyRound, TrendingDown, TriangleAlert, Wrench } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { runStep } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { ProviderNotice } from "@/components/provider-notice";
import { RunMenu } from "@/components/run-menu";
import { SiteLogo } from "@/components/brand";
import { NeedsUpdateList } from "@/components/needs-update-list";
import { groupByPage, pagesAndFacts } from "@/lib/needs-update-groups";
import { A, ago, Delta, Empty, Kpi, KpiStrip, label, Meter, ModelLabel, Mono, OutcomeBar, PageHeader, pct, Section, Sparkline, usd } from "@/components/ui";
import { modelName } from "@/lib/run-errors";
import { buttonClass } from "@/components/button-class";
import { sumCosts } from "@/lib/cost";
import { isUuid, loadProject } from "@/lib/project";
import { leaderboard } from "@/lib/market";
import { loadMarket } from "@/lib/market-data";
import { claimsWithOutcomes, costByPurpose, mentionRateByBatch, modelKey, needsUpdateList, projectScore, shownModels, visibilityByModel } from "@/lib/queries";
import { enabledModels } from "@/pipeline/run-prompts";

/** The project layout's title template doesn't reach a page in its own segment, so the name is added here. */
export async function generateMetadata({ params }: PageProps<"/projects/[id]">): Promise<Metadata> {
  const { id } = await params;
  const [p] = isUuid(id) ? await db().select({ name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.id, id)) : [];
  return { title: p ? `Overview · ${p.name}` : "Overview" };
}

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
  const [vis, sc, claims, flagRows, costAll, costBatch, trend] = await Promise.all([
    visibilityByModel(p.id, batch?.id),
    projectScore(p.id),
    claimsWithOutcomes(p.id),
    needsUpdateList(p.id),
    costByPurpose(p.id),
    batch ? costByPurpose(p.id, batch.startedAt) : Promise.resolve([]),
    mentionRateByBatch(p.id),
  ]);
  // Needs update counts pages; facts are counted separately.
  const flags = groupByPage(flagRows);
  const wrongFacts = flags.reduce((n, f) => n + f.facts, 0);
  const models = enabledModels();
  const total = (rows: typeof costAll) => sumCosts(rows.map((r) => r.cost).concat(rows.flatMap((r) => Array(r.unpriced).fill(null))));
  const batchCost = total(costBatch);
  const promptCount = (await db().select({ id: schema.prompts.id }).from(schema.prompts).where(eq(schema.prompts.projectId, p.id))).length;
  const base = `/projects/${p.id}`;

  // Visible?
  const modelRows = Object.entries(vis.byModel);
  const okAnswers = modelRows.reduce((s, [, v]) => s + v.ok, 0);
  const brandAnswers = modelRows.reduce((s, [, v]) => s + Math.round((v.visibility ?? 0) * v.ok), 0);
  const mentionRate = okAnswers ? brandAnswers / okAnswers : null;
  // Market position: same definitions as the Market page (latest answer per prompt × current model).
  const market = await loadMarket(p, await shownModels(p.id, models.map((m) => modelKey(m.provider, m.model))));
  const marketRows = market.now.length && market.competitors.length ? leaderboard(market.now, market.brand, market.competitors) : [];
  const me = marketRows.find((r) => r.isBrand);
  const topRival = marketRows.find((r) => !r.isBrand && r.answers > 0);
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
      text: `${pagesAndFacts(flags)}: brand pages that state something your authoritative page contradicts`,
      href: `${base}/needs-update`,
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
      attention.push({ tone: "warn", icon: TriangleAlert, text: `${modelName(m)}: ${v.total - v.ok} of ${v.total} answers failed in the last run`, href: `${base}/prompts` });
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
        actions={<RunMenu projectId={p.id} prompts={promptCount} />}
      />

      <ProviderNotice />

      {!batch && <GettingStarted projectId={p.id} competitors={p.competitors.length} prompts={promptCount} models={models.length} />}
      {batch && (
      <>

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
          value={pct(me?.shareOfVoice)}
          sub={me ? `#${me.rank} of ${marketRows.length} tracked brands` : "no competitors or answers yet"}
          href={`${base}/market`}
        />
        <Kpi
          title="Accuracy"
          value={pct(sc.overall.accuracy)}
          sub={sc.overall.mentions ? `${sc.overall.confirmed} of ${sc.overall.mentions} claim mentions confirmed` : "no claims yet"}
          href={`${base}/claims`}
        />
        <Kpi
          title="Needs update"
          value={<span className={flags.length ? "text-bad-fg" : ""}>{flags.length}</span>}
          sub={flags.length ? `${wrongFacts} wrong fact${wrongFacts === 1 ? "" : "s"} on your site` : "no brand page flagged"}
          href={`${base}/needs-update`}
        />
      </KpiStrip>

      <Section divider title="Are we visible?" description="Last run. Rate = answers that mention the brand ÷ answers that came back without an error.">
        {modelRows.length === 0 ? (
          <Empty title="Nothing to measure yet">Visibility appears after the first run.</Empty>
        ) : (
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="table-card">
              <table className="table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th className="hidden w-2/5 sm:table-cell">Mentions {p.name}</th>
                    <th className="text-right">Rate</th>
                    <th className="text-right">Answers</th>
                  </tr>
                </thead>
                <tbody>
                  {modelRows.map(([m, v]) => (
                    <tr key={m}>
                      <td className="whitespace-nowrap">
                        <ModelLabel model={m} />
                      </td>
                      <td className="hidden sm:table-cell">
                        <Meter value={v.visibility} label={`${modelName(m)} mention rate`} highlight />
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
            <div className="space-y-3 rounded-[10px] border border-line p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[13px] font-semibold">Market position</h3>
                <Link href={`${base}/market`} className="text-xs text-accent-fg hover:underline">
                  Open Market →
                </Link>
              </div>
              {!me ? (
                <p className="text-[13px] text-muted">Add competitors in Settings and run the prompts to see where {p.name} stands.</p>
              ) : (
                <>
                  <p className="text-[13px]">
                    <span className="font-semibold">
                      #{me.rank} of {marketRows.length}
                    </span>{" "}
                    <span className="text-muted">
                      · {pct(me.shareOfVoice)} share of voice · avg position {me.avgPosition === null ? "–" : me.avgPosition.toFixed(1)}
                      {topRival ? ` · top competitor ${topRival.name}` : ""}
                    </span>
                  </p>
                  <ul className="space-y-2 text-[13px]">
                    {marketRows.slice(0, 5).map((r) => (
                      <li key={r.name} className="grid grid-cols-[1.25rem_8rem_1fr_2.75rem] items-center gap-2">
                        <span className="text-right text-xs tabular-nums text-subtle">{r.rank}</span>
                        <span className={`flex min-w-0 items-center gap-1.5 ${r.isBrand ? "font-medium" : "text-muted"}`}>
                          <SiteLogo site={r.isBrand ? p.websiteUrl : (p.competitors.find((c) => c.name === r.name)?.domain ?? null)} name={r.name} size={16} />
                          <span className="truncate">{r.name}</span>
                        </span>
                        <Meter value={r.shareOfVoice ?? 0} label={`${r.name} share of voice`} highlight={r.isBrand} />
                        <span className="text-right tabular-nums text-muted">{pct(r.shareOfVoice)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted">Share of voice: answers naming each brand ÷ all tracked-brand mentions.</p>
                </>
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
                    <th className="hidden w-2/5 sm:table-cell">Claim mentions confirmed</th>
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
                        <ModelLabel model={m} />
                      </td>
                      <td className="hidden sm:table-cell">
                        <Meter value={s.accuracy} label={`${modelName(m)} accuracy`} />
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
        title="Needs update"
        actions={
          flags.length > 3 ? (
            <A href={`${base}/needs-update`} className="text-accent-fg">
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
          <NeedsUpdateList projectId={p.id} pages={flags} limit={3} />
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
      </>
      )}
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

/** Before the first run: the four steps, with the one action that moves things forward. */
function GettingStarted({ projectId, competitors, prompts, models }: { projectId: string; competitors: number; prompts: number; models: number }) {
  const base = `/projects/${projectId}`;
  const steps = [
    { title: "Create the project", done: true, text: competitors ? `${competitors} competitor${competitors === 1 ? "" : "s"} tracked.` : "Add competitors in Settings to see your market position." },
    {
      title: "Add prompts",
      done: prompts > 0,
      text: prompts ? `${prompts} prompt${prompts === 1 ? "" : "s"} ready. 8–15 give a stable picture.` : "Pick from suggested prompts or write your own.",
      action: (
        <Link href={`${base}/prompts${prompts ? "" : "?suggest=1"}`} className={buttonClass(prompts ? "secondary" : "primary", "sm")}>
          {prompts ? "Edit prompts" : "Suggest prompts"}
        </Link>
      ),
    },
    {
      title: "Run",
      done: false,
      text: models ? "Ask every prompt on every model, then check the claims against your site. Use the Run button above." : "Add an API key first (see the notice above).",
    },
    { title: "Review claims", done: false, text: "Confirm or correct what the models say; fix pages that state something wrong." },
  ];
  const next = steps.findIndex((x) => !x.done);
  return (
    <Section title="Get started" description="Four steps to the first results.">
      <ol className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
        {steps.map((st, i) => (
          <li key={st.title} className={`flex items-start gap-3 px-4 py-3 ${i === next ? "bg-panel" : ""}`}>
            <span
              className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                st.done ? "bg-ok-bg text-ok-fg" : i === next ? "bg-foreground text-surface" : "bg-hover text-muted"
              }`}
            >
              {st.done ? <CircleCheck aria-hidden className="size-3.5" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`text-[13px] font-medium ${!st.done && i !== next ? "text-muted" : ""}`}>{st.title}</div>
              <p className="text-xs text-muted">{st.text}</p>
            </div>
            {i === next && st.action}
          </li>
        ))}
      </ol>
    </Section>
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
