import type { Metadata } from "next";
import { desc, eq, sql } from "drizzle-orm";
import { Check, Circle, Columns3, History, Loader2, Minus, Plus, RotateCw, Sparkles, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { addPrompt, deletePrompt, runStep, updatePrompt } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { ListKeys, MenuDetails, PromptAdder, PromptRow, SidePanel, SubmitButton, ToggleLink } from "@/components/client";
import { loadPromptDetail, PromptPeek } from "@/components/prompt-detail";
import { ProviderNotice } from "@/components/provider-notice";
import { RunMenu } from "@/components/run-menu";
import { SuggestPanel } from "@/components/suggest-panel";
import { ago, Badge, Dot, Meter, ModelLabel, PageHeader, pct, shortUrl } from "@/components/ui";
import { plural } from "@/lib/display";
import { env, parseModelRef, providerConfigured } from "@/env";
import { coverageHint, GROUP_HELP, GROUP_LABEL } from "@/lib/prompt-suggestions";
import { isUuid, loadProject } from "@/lib/project";
import { modelKey, shownModels } from "@/lib/queries";
import { failureReason, modelName } from "@/lib/run-errors";
import { enabledModels } from "@/pipeline/run-prompts";

export const metadata: Metadata = { title: "Answers" };

type Cell = {
  id: string;
  promptId: string | null;
  provider: string;
  model: string;
  status: "ok" | "error" | "pending";
  error: string | null;
  brand: boolean;
  claims: number;
  citations: number;
};

/**
 * Answers: prompt × model with the latest answer per cell. Opening a prompt shows it in a side
 * peek (the list compresses and stays usable); the peek expands to a full page.
 */
async function Answers({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await loadProject(params);
  const sp = await searchParams;
  const base = `/projects/${p.id}/prompts`;
  const adding = sp.add === "1";
  const openId = typeof sp.prompt === "string" && isUuid(sp.prompt) ? sp.prompt : null;
  const selectedModel = typeof sp.model === "string" ? sp.model : undefined;
  const wantedPast = typeof sp.models === "string" ? sp.models.split(",").filter(Boolean) : [];
  const densityParam = sp.density === "compact" || sp.density === "comfortable" ? sp.density : undefined;

  const prompts = await db().select().from(schema.prompts).where(eq(schema.prompts.projectId, p.id)).orderBy(schema.prompts.createdAt);
  const latest: Cell[] = await db()
    .selectDistinctOn([schema.runs.promptId, schema.runs.provider, schema.runs.model], {
      id: schema.runs.id,
      promptId: schema.runs.promptId,
      provider: schema.runs.provider,
      model: schema.runs.model,
      status: schema.runs.status,
      error: schema.runs.error,
      brand: sql<boolean>`exists (select 1 from run_mentions m where m.run_id = runs.id and m.is_brand)`,
      claims: sql<number>`(select count(*)::int from claim_mentions c where c.run_id = runs.id)`,
      citations: sql<number>`jsonb_array_length(${schema.runs.citations})`,
    })
    .from(schema.runs)
    .where(eq(schema.runs.projectId, p.id))
    .orderBy(schema.runs.promptId, schema.runs.provider, schema.runs.model, desc(schema.runs.createdAt));
  const modelStats = await db()
    .select({
      provider: schema.runs.provider,
      model: schema.runs.model,
      answers: sql<number>`count(*)::int`,
      last: sql<string>`max(${schema.runs.createdAt})::text`,
    })
    .from(schema.runs)
    .where(eq(schema.runs.projectId, p.id))
    .groupBy(schema.runs.provider, schema.runs.model);

  const current = await shownModels(p.id, enabledModels().map((m) => modelKey(m.provider, m.model)));
  const pastAll = modelStats
    .map((s) => ({ key: modelKey(s.provider, s.model), answers: s.answers, last: new Date(s.last) }))
    .filter((s) => !current.includes(s.key))
    .sort((a, b) => b.last.getTime() - a.last.getTime());
  const shownPast = pastAll.filter((s) => wantedPast.includes(s.key)).map((s) => s.key);
  const models = [...current, ...shownPast];
  // Compact (one icon per cell) by default once more than three models are visible.
  const compact = densityParam ? densityParam === "compact" : models.length > 3;
  const cell = (promptId: string, m: string) => latest.find((r) => r.promptId === promptId && modelKey(r.provider, r.model) === m);

  const href = (q: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      models: shownPast.length ? shownPast.join(",") : undefined,
      density: densityParam,
      prompt: openId ?? undefined,
      ...q,
    };
    for (const [k, v] of Object.entries(merged)) if (v) u.set(k, v);
    const s = u.toString();
    return s ? `${base}?${s}` : base;
  };
  const togglePast = (k: string) => {
    const next = shownPast.includes(k) ? shownPast.filter((x) => x !== k) : [...shownPast, k];
    return href({ models: next.length ? next.join(",") : undefined });
  };

  // Honest totals over the current setup; past models are counted separately, and only when shown.
  const cells = prompts.flatMap((pr) => current.map((m) => cell(pr.id, m)));
  const pastCells = prompts.flatMap((pr) => shownPast.map((m) => cell(pr.id, m))).filter(Boolean);
  const count = {
    mentioned: cells.filter((c) => c?.status === "ok" && c.brand).length,
    notMentioned: cells.filter((c) => c?.status === "ok" && !c.brand).length,
    failed: cells.filter((c) => c?.status === "error").length,
    running: cells.filter((c) => c?.status === "pending").length,
    notRun: cells.filter((c) => !c).length,
  };
  const perModel = models.map((m) => {
    const col = prompts.map((pr) => cell(pr.id, m));
    const ok = col.filter((c) => c?.status === "ok");
    const failed = col.filter((c): c is Cell => c?.status === "error");
    return { m, ok: ok.length, mentioned: ok.filter((c) => c!.brand).length, failed, reasons: [...new Set(failed.map((c) => failureReason(c.error)))] };
  });
  const total = prompts.length * current.length;
  const summary = [
    `${count.mentioned} mention ${p.name}`,
    `${count.notMentioned} don't`,
    count.failed ? `${count.failed} failed` : null,
    count.running ? `${count.running} running` : null,
    count.notRun ? `${count.notRun} not run` : null,
  ].filter(Boolean);
  const showAdder = adding || prompts.length === 0;
  const suggesting = sp.suggest === "1" || prompts.length === 0;
  const anyAnswer = count.mentioned + count.notMentioned + count.failed + count.running > 0;
  const hint = coverageHint(prompts.map((pr) => ({ text: pr.text, group: pr.group })), p.name);

  const openIndex = openId ? prompts.findIndex((pr) => pr.id === openId) : -1;
  const detail = openIndex >= 0 ? await loadPromptDetail(p, prompts[openIndex].id, selectedModel) : null;
  const peekHref = (id: string) => href({ prompt: id, model: undefined });
  const pageHref = (id: string, m?: string) => `${base}/${id}${m ? `?model=${encodeURIComponent(m)}` : ""}`;
  const closeHref = href({ prompt: undefined });

  return (
    <div className="space-y-6">
      <PageHeader
        site={p.websiteUrl}
        title="Answers"
        description={
          total && !anyAnswer ? (
            <>
              Not run yet: {prompts.length} prompt{prompts.length === 1 ? "" : "s"} × {current.length} model{current.length === 1 ? "" : "s"} = {total} answers to collect.
            </>
          ) : total ? (
            <>
              {total} answers from {current.length} current model{current.length === 1 ? "" : "s"} ({prompts.length} prompts): {summary.join(" · ")}
              {shownPast.length > 0 && ` · plus ${pastCells.length} from ${shownPast.length} past model${shownPast.length === 1 ? "" : "s"}`}
            </>
          ) : (
            "The questions a buyer would ask, and what each model answers."
          )
        }
        actions={
          <>
            <Link href={`/projects/${p.id}/runs`} className={buttonClass("ghost")}>
              <History aria-hidden className="size-3.5" /> Batch history
            </Link>
            {prompts.length > 0 && (
              <Link href={suggesting ? href({}) : href({ suggest: "1" })} scroll={false} className={buttonClass("secondary")}>
                <Sparkles aria-hidden className="size-3.5" /> Suggest prompts
              </Link>
            )}
            {prompts.length > 0 && (
              <Link href={adding ? href({}) : href({ add: "1" })} scroll={false} className={buttonClass("secondary")}>
                <Plus aria-hidden className="size-3.5" /> Add prompts
              </Link>
            )}
            {prompts.length > 0 && current.length > 0 && <RunMenu projectId={p.id} prompts={prompts.length} />}
          </>
        }
      />

      <ProviderNotice />

      {(() => {
        const failing = perModel.filter((x) => x.failed.length && current.includes(x.m));
        if (!failing.length) return null;
        const n = failing.reduce((t, x) => t + x.failed.length, 0);
        return (
          <div role="status" className="space-y-2 rounded-[10px] border border-bad/30 bg-bad-bg/40 px-4 py-3">
            <div className="flex items-start gap-2.5 text-[13px]">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-bad" strokeWidth={1.75} />
              <span>
                <span className="font-medium">
                  {n} answer{n === 1 ? "" : "s"} failed{failing.length > 1 ? ` on ${failing.length} models` : ` on ${modelName(failing[0].m)}`}
                </span>
                <span className="text-muted">. The other models&apos; answers are kept.</span>
              </span>
            </div>
            <ul className="divide-y divide-bad/15 pl-6">
              {failing.map((x) => (
                <li key={x.m} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[13px]">
                  <span>
                    {modelName(x.m)} <span className="text-muted">· {x.failed.length} · {x.reasons.join(", ").toLowerCase()}</span>
                  </span>
                  <form action={runStep.bind(null, p.id, "run")}>
                    {x.failed.map((c) => (
                      <input key={c.id} type="hidden" name="promptId" value={c.promptId ?? ""} />
                    ))}
                    <input type="hidden" name="model" value={x.m} />
                    <SubmitButton variant="secondary" size="sm" pendingText="Starting…">
                      <RotateCw aria-hidden className="size-3.5" /> Retry
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}

      {suggesting && (
        <SuggestPanel
          projectId={p.id}
          brand={p.name}
          site={shortUrl(p.websiteUrl)}
          competitors={p.competitors.map((c) => c.name)}
          category={p.category}
          existing={prompts.map((pr) => pr.text)}
          canResearch={providerConfigured(parseModelRef(env().EXTRACT_MODEL).provider)}
          closeHref={href({})}
        />
      )}

      {showAdder && (
        <div className="space-y-2 rounded-[10px] border border-line bg-panel p-3">
          {prompts.length === 0 && <div className="px-1 text-[13px] font-medium">Or write your own</div>}
          <PromptAdder action={addPrompt.bind(null, p.id)} autoFocus={adding} keepOpenHref={href({ add: "1" })} />
          <p className="px-1 text-xs text-muted">Enter adds; Shift+Enter starts a new line; pasting several lines adds one prompt per line.</p>
        </div>
      )}

      {hint && (
        <p className="flex items-start gap-2 text-[13px] text-warn-fg">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
          <span>
            {hint}{" "}
            <Link href={href({ suggest: "1" })} scroll={false} className="text-accent-fg hover:underline">
              Suggest prompts
            </Link>
          </span>
        </p>
      )}

      {prompts.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="hidden text-xs text-muted sm:inline">Latest answer per prompt and model</span>
            <div className="flex items-center gap-2">
            <div role="group" aria-label="Density" className="inline-flex gap-0.5 rounded-md bg-hover p-0.5 text-xs">
              {(["comfortable", "compact"] as const).map((dn) => (
                <ToggleLink
                  key={dn}
                  href={href({ density: dn })}
                  scroll={false}
                  aria-pressed={compact === (dn === "compact")}
                  className={`h-6 rounded px-2 leading-6 ${compact === (dn === "compact") ? "bg-surface font-medium shadow-raised" : "text-muted hover:text-foreground"}`}
                >
                  {dn === "compact" ? "Compact" : "Comfortable"}
                </ToggleLink>
              ))}
            </div>
            <MenuDetails
              summaryClassName={buttonClass("secondary", "sm")}
              summary={
                <>
                  <Columns3 aria-hidden className="size-3.5" /> Models · {models.length} of {current.length + pastAll.length}
                </>
              }
            >
              <div className="absolute right-0 z-30 mt-1 w-72 rounded-lg border border-line bg-surface p-1 shadow-float">
                <div className="px-2 py-1.5 text-xs font-medium text-muted">Current setup</div>
                {current.map((m) => (
                  <div key={m} className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px]" title="Configured in .env (ANSWER_MODELS)">
                    <Check aria-hidden className="size-3.5 text-accent" />
                    <span className="flex-1 truncate">{modelName(m)}</span>
                    <span className="text-xs text-subtle">{m.split(":")[0]}</span>
                  </div>
                ))}
                {pastAll.length > 0 && (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <div className="px-2 py-1.5 text-xs font-medium text-muted">Not in current setup</div>
                    {pastAll.map((s) => {
                      const on = shownPast.includes(s.key);
                      return (
                        <Link key={s.key} href={togglePast(s.key)} scroll={false} role="menuitemcheckbox" aria-checked={on} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover">
                          <span className={`grid size-3.5 place-items-center rounded-[3px] border ${on ? "border-accent bg-accent text-surface" : "border-line-strong"}`}>
                            {on && <Check aria-hidden className="size-2.5" strokeWidth={3} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{modelName(s.key)}</span>
                            <span className="block text-xs text-subtle">
                              {s.answers} answer{s.answers === 1 ? "" : "s"} · last {ago(s.last)}
                            </span>
                          </span>
                        </Link>
                      );
                    })}
                  </>
                )}
              </div>
            </MenuDetails>
            </div>
          </div>

          <ListKeys openIndex={openIndex} closeHref={closeHref}>
            <div className={detail ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(480px,50%)]" : ""}>
              {detail ? (
                <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
                  {prompts.map((pr, i) => (
                    <li
                      key={pr.id}
                      data-row
                      data-peek={peekHref(pr.id)}
                      data-page={pageHref(pr.id)}
                      className={`data-[active=true]:shadow-[inset_2px_0_0_var(--accent)] ${i === openIndex ? "bg-selected" : "hover:bg-panel"}`}
                    >
                      <Link href={peekHref(pr.id)} scroll={false} className="flex items-start gap-3 px-4 py-2.5 text-[13px]">
                        <span className="min-w-0 flex-1">{pr.text}</span>
                        <span className="mt-1 flex shrink-0 gap-1" aria-label="Per model">
                          {models.map((m) => {
                            const c = cell(pr.id, m);
                            return (
                              <span key={m} title={`${modelName(m)}: ${!c ? "not run" : c.status === "error" ? failureReason(c.error) : c.brand ? "mentioned" : "not mentioned"}`}>
                                <Dot kind={!c ? "nothing_relevant" : c.status === "error" ? "error" : c.brand ? "ok" : "pending"} className="size-2" />
                              </span>
                            );
                          })}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                {/* Phones: one card per prompt with a line per model, instead of a sideways-scrolling grid. */}
                <ul className="space-y-3 sm:hidden">
                  {prompts.map((pr) => (
                    <li key={pr.id} className="space-y-2.5 rounded-[10px] border border-line p-3">
                      <div className="space-y-1">
                        <Link href={pageHref(pr.id)} className="text-[14px] font-medium leading-5 hover:text-accent-fg">
                          {pr.text}
                        </Link>
                        {pr.group && <div className="text-xs text-muted">{GROUP_LABEL[pr.group]}</div>}
                      </div>
                      <ul className="divide-y divide-line border-t border-line">
                        {current.map((m) => {
                          const c = cell(pr.id, m);
                          return (
                            <li key={m} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                              <ModelLabel model={m} className="min-w-0" />
                              {!c ? (
                                <span className="text-xs text-subtle">Not run</span>
                              ) : c.status === "error" ? (
                                <Link href={`/projects/${p.id}/runs/${c.id}`} title={c.error ?? ""}>
                                  <Badge kind="error">{failureReason(c.error)}</Badge>
                                </Link>
                              ) : c.status === "ok" ? (
                                <Link href={`/projects/${p.id}/runs/${c.id}`} className="flex shrink-0 items-center gap-2">
                                  <span className="text-xs tabular-nums text-muted">{plural(c.claims, "claim")}</span>
                                  {c.brand ? <Badge kind="ok">Mentioned</Badge> : <Badge kind="pending" dot={false}>Not mentioned</Badge>}
                                </Link>
                              ) : (
                                <span className="text-xs text-muted">Running…</span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  ))}
                </ul>
                <div className="table-card hidden sm:block">
                  <table className="table">
                    <thead>
                      <tr className="[&>th]:align-middle">
                        <th className={`sticky-col sticky left-0 z-10 ${compact ? "min-w-40 max-w-[24rem] sm:min-w-72" : "w-[560px] min-w-64 max-w-[560px]"}`}>Prompt</th>
                        {perModel.map((x) => {
                          const isPast = !current.includes(x.m);
                          const vis = x.ok ? x.mentioned / x.ok : null;
                          return compact ? (
                            <th key={x.m} className={`w-28 max-w-28 !px-1.5 text-center ${isPast ? "opacity-50" : ""}`} title={`${modelName(x.m)} · ${x.m.split(":")[0]}${isPast ? " · past model, not in current setup" : ""}`}>
                              <span className="inline-flex max-w-full items-center gap-1.5 align-middle leading-4">
                                <ProviderMark provider={x.m.split(":")[0]} />
                                <span className="truncate">{shortModel(x.m)}</span>
                              </span>
                            </th>
                          ) : (
                            <th key={x.m} className={`!h-auto min-w-44 py-2 ${isPast ? "opacity-60" : ""}`} title={x.m}>
                              <div className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                                {modelName(x.m)}
                                {isPast && <span className="rounded bg-hover px-1 text-[10px] font-normal text-muted">past</span>}
                              </div>
                              <div className="mt-1.5 flex items-center gap-2.5 text-[11px]">
                                <span className="w-12 shrink-0">
                                  <Meter value={vis} label={`${modelName(x.m)} visibility`} />
                                </span>
                                <span className="tabular-nums whitespace-nowrap">{x.ok ? `${pct(vis)} · ${x.mentioned}/${x.ok}` : "not run yet"}</span>
                              </div>
                            </th>
                          );
                        })}
                        <th className="sticky-col-right sticky right-0 z-10 w-20 text-right" title="Current models that mention the brand, of those that answered">
                          Mentioned
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {prompts.map((pr) => {
                        const ok = models.map((m) => cell(pr.id, m)).filter((c) => c?.status === "ok");
                        const disagree = ok.some((c) => c!.brand) && ok.some((c) => !c!.brand);
                        const okNow = current.map((m) => cell(pr.id, m)).filter((c) => c?.status === "ok");
                        const mentionedNow = okNow.filter((c) => c!.brand).length;
                        return (
                          <tr key={pr.id} data-row data-peek={peekHref(pr.id)} data-page={pageHref(pr.id)} data-rerun={`rerun-${pr.id}`} className="data-[active=true]:[&>td:first-child]:shadow-[inset_2px_0_0_var(--accent)]">
                            <td className={`sticky-col sticky left-0 z-10 !whitespace-normal ${compact ? "min-w-40 max-w-[24rem] sm:min-w-72" : "min-w-[22rem] max-w-[560px]"}`}>
                              <PromptRow
                                text={
                                  // A single element, not a fragment: a fragment's children cross the
                                  // server/client boundary as an unkeyed list and React warns about keys.
                                  <span>
                                    <Link href={peekHref(pr.id)} scroll={false} className="hover:text-accent-fg">
                                      {pr.text}
                                    </Link>
                                    {pr.group && (
                                      <span title={GROUP_HELP[pr.group]} className="ml-2 inline-block rounded bg-hover px-1.5 align-[1px] text-[11px] text-muted">
                                        {GROUP_LABEL[pr.group]}
                                      </span>
                                    )}
                                  </span>
                                }
                                updateText={pr.text}
                                updateAction={updatePrompt.bind(null, pr.id)}
                                deleteAction={deletePrompt.bind(null, pr.id)}
                                extra={
                                  <form id={`rerun-${pr.id}`} action={runStep.bind(null, p.id, "run")}>
                                    <input type="hidden" name="promptId" value={pr.id} />
                                    <SubmitButton variant="ghost" size="sm" pendingText="Starting…">
                                      Run
                                    </SubmitButton>
                                  </form>
                                }
                              />
                              {disagree && !compact && <div className="mt-0.5 text-xs text-warn-fg">Models disagree on mentioning {p.name}</div>}
                            </td>
                            {models.map((m) =>
                              compact ? (
                                <td key={m} className={`!px-1.5 text-center ${current.includes(m) ? "" : "opacity-50"}`}>
                                  <CompactCell c={cell(pr.id, m)} peek={href({ prompt: pr.id, model: m })} model={m} />
                                </td>
                              ) : (
                                <td key={m} className={`group/cell ${current.includes(m) ? "" : "opacity-60"}`}>
                                  <CellView c={cell(pr.id, m)} projectId={p.id} promptId={pr.id} model={m} past={!current.includes(m)} />
                                </td>
                              ),
                            )}
                            <td className="sticky-col-right sticky right-0 z-10 text-right tabular-nums">
                              {okNow.length ? (
                                <span className={mentionedNow === okNow.length ? "text-ok-fg" : mentionedNow === 0 ? "text-bad-fg" : "text-warn-fg"}>
                                  {mentionedNow}/{okNow.length}
                                </span>
                              ) : (
                                <span className="text-subtle">–</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line bg-panel text-xs">
                        <td className="sticky-col sticky left-0 z-10 font-medium text-muted">Visibility</td>
                        {perModel.map((x) => {
                          const vis = x.ok ? x.mentioned / x.ok : null;
                          return (
                            <td key={x.m} className={`${compact ? "!px-1.5 text-center" : ""} tabular-nums ${current.includes(x.m) ? "" : "opacity-50"}`} title={`${x.mentioned} of ${x.ok} answers mention ${p.name}`}>
                              {x.ok ? (
                                <>
                                  <span className={visTone(vis)}>{pct(vis)}</span>
                                  {!compact && <span className="text-muted"> · {x.mentioned}/{x.ok}</span>}
                                </>
                              ) : (
                                <span className="text-subtle">{compact ? "–" : "Not run yet"}</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="sticky-col-right sticky right-0 z-10" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                </>
              )}

              {detail && (
                <SidePanel label="Answers" className="panel-in fixed inset-0 z-40 bg-surface lg:sticky lg:inset-auto lg:top-6 lg:z-auto lg:h-[calc(100dvh-3rem)] lg:overflow-hidden lg:rounded-[10px] lg:border lg:border-line lg:shadow-float">
                  <PromptPeek
                    d={detail}
                    project={p}
                    nav={{
                      index: openIndex + 1,
                      total: prompts.length,
                      prevHref: openIndex > 0 ? peekHref(prompts[openIndex - 1].id) : undefined,
                      nextHref: openIndex < prompts.length - 1 ? peekHref(prompts[openIndex + 1].id) : undefined,
                      closeHref,
                      pageHref: pageHref(detail.prompt.id, detail.model),
                      modelHref: (m) => href({ model: m }),
                    }}
                  />
                </SidePanel>
              )}
            </div>
          </ListKeys>

          <div className="sticky bottom-0 z-10 -mx-4 hidden items-center gap-5 border-t border-line bg-surface/90 px-4 py-2 text-xs text-muted backdrop-blur sm:flex md:-mx-8 md:px-8">
            <span className="inline-flex items-center gap-1.5">
              <kbd>j</kbd>
              <kbd>k</kbd> move
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd>space</kbd> {detail ? "close" : "peek"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd>↵</kbd> full page
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd>r</kbd> run again
            </span>
            {detail && (
              <span className="inline-flex items-center gap-1.5">
                <kbd>esc</kbd> close
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function CellView({ c, projectId, promptId, model, past = false }: { c: Cell | undefined; projectId: string; promptId: string; model: string; past?: boolean }) {
  const retry = (label: string, visible: boolean) => past ? null : (
    <form action={runStep.bind(null, projectId, "run")}>
      <input type="hidden" name="promptId" value={promptId} />
      <input type="hidden" name="model" value={model} />
      <button
        type="submit"
        title={`${label} on ${model}`}
        aria-label={`${label} on ${model}`}
        className={`grid size-6 place-items-center rounded-md text-subtle hover:bg-hover hover:text-foreground ${
          visible ? "" : "opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        }`}
      >
        <RotateCw aria-hidden className="size-3.5" />
      </button>
    </form>
  );
  if (!c)
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-subtle">Not run</span>
        {retry("Run", false)}
      </div>
    );
  if (c.status === "pending")
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
        <Loader2 aria-hidden className="size-3.5 animate-spin text-accent" /> Running
      </span>
    );
  if (c.status === "error")
    return (
      <div className="flex items-center justify-between gap-2">
        <Link href={`/projects/${projectId}/runs/${c.id}`} title={c.error ?? ""} className="space-y-0.5">
          <Badge kind="error">Failed</Badge>
          <div className="text-xs text-bad-fg">{failureReason(c.error)}</div>
        </Link>
        {retry("Retry", true)}
      </div>
    );
  return (
    <div className="flex items-center justify-between gap-2">
      <Link href={`/projects/${projectId}/runs/${c.id}`} className="space-y-0.5 hover:opacity-80">
        {c.brand ? <Badge kind="ok">Mentioned</Badge> : <Badge kind="pending" dot={false}>Not mentioned</Badge>}
        <div className="text-xs whitespace-nowrap text-muted tabular-nums">
          {plural(c.claims, "claim")}
          {c.citations > 0 && ` · ${plural(c.citations, "citation")}`}
        </div>
      </Link>
      {retry("Run again", false)}
    </div>
  );
}

const PROVIDER_MARK: Record<string, string> = { openai: "O", anthropic: "A", google: "G", perplexity: "P" };

/** A letter mark per provider (no third-party logos bundled). */
function ProviderMark({ provider }: { provider: string }) {
  return (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-[3px] border border-line bg-surface text-[9px] font-semibold text-muted">
      {PROVIDER_MARK[provider] ?? provider.charAt(0).toUpperCase()}
    </span>
  );
}

/** "google:gemini-3.5-flash-lite" → "3.5 Flash Lite": the model family is implied by the provider mark. */
function shortModel(ref: string): string {
  const name = modelName(ref);
  return name.replace(/^(Gemini|Claude|GPT-?|Sonar)\s*/i, "") || name;
}

function visTone(v: number | null): string {
  if (v === null) return "text-subtle";
  if (v >= 0.7) return "text-ok-fg";
  if (v >= 0.4) return "text-warn-fg";
  return "text-bad-fg";
}

/** Compact cell: one status icon, details in the tooltip; click opens the prompt with this model selected. */
function CompactCell({ c, peek, model }: { c: Cell | undefined; peek: string; model: string }) {
  const name = modelName(model);
  const [icon, tone, tip] = !c
    ? [<Circle key="i" className="size-3.5" />, "text-subtle", `${name}: not run`]
    : c.status === "pending"
      ? [<Loader2 key="i" className="size-3.5 animate-spin" />, "text-accent", `${name}: running`]
      : c.status === "error"
        ? [<TriangleAlert key="i" className="size-3.5" />, "bg-bad-bg text-bad-fg", `${name}: failed (${failureReason(c.error)})`]
        : c.brand
          ? [<Check key="i" className="size-3.5" strokeWidth={2.5} />, "bg-ok-bg text-ok-fg", `${name}: mentioned · ${c.claims} claims · ${c.citations} citations`]
          : [<Minus key="i" className="size-3.5" />, "bg-hover text-muted", `${name}: not mentioned · ${c.claims} claims`];
  return (
    <Link href={peek} scroll={false} title={tip} aria-label={tip} className={`mx-auto grid size-7 place-items-center rounded-md hover:ring-1 hover:ring-line-strong ${tone}`}>
      {icon}
    </Link>
  );
}

export default function Page(props: PageProps<"/projects/[id]/prompts">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <Answers params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
