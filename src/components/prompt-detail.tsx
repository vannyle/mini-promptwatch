import { ProviderLogo } from "@/components/brand";
import { and, desc, eq, inArray } from "drizzle-orm";
import { ArrowLeft, ChevronDown, ChevronRight, ChevronUp, Globe, Maximize2, Play, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { db, schema } from "@/db/client";
import { runStep } from "@/app/actions";
import { AnswerText, type ClaimSpan } from "@/components/answer-text";
import { buttonClass } from "@/components/button-class";
import { SubmitButton } from "@/components/client";
import { ago, Badge, Dot, label, Mono, OUTCOME_FILL, OutcomeBadge, shortUrl, usd, when } from "@/components/ui";
import { brandEntity, competitorEntities } from "@/lib/mentions";
import { claimsWithOutcomes, modelKey, shownModels } from "@/lib/queries";
import { failureReason, modelName } from "@/lib/run-errors";
import { enabledModels } from "@/pipeline/run-prompts";

type Project = typeof schema.projects.$inferSelect;
type Run = typeof schema.runs.$inferSelect;

export type DetailNav = {
  index: number;
  total: number;
  prevHref?: string;
  nextHref?: string;
  closeHref: string;
  pageHref: string;
  /** Builds a link to the same view with another model selected. */
  modelHref: (m: string) => string;
};

const ORDINAL = ["1st", "2nd", "3rd"];
const ordinal = (n: number) => ORDINAL[n - 1] ?? `${n}th`;

/** Everything needed to show one prompt: its latest answer per model, and the selected answer's details. */
export async function loadPromptDetail(project: Project, promptId: string, selected?: string) {
  const [prompt] = await db()
    .select()
    .from(schema.prompts)
    .where(and(eq(schema.prompts.id, promptId), eq(schema.prompts.projectId, project.id)));
  if (!prompt) return null;
  const runs = await db().select().from(schema.runs).where(eq(schema.runs.promptId, prompt.id)).orderBy(desc(schema.runs.createdAt));
  const brandRuns = runs.length
    ? await db()
        .select({ runId: schema.runMentions.runId, entity: schema.runMentions.entity, isBrand: schema.runMentions.isBrand, firstOffset: schema.runMentions.firstOffset })
        .from(schema.runMentions)
        .where(inArray(schema.runMentions.runId, runs.map((r) => r.id)))
    : [];
  const mentionsOf = (runId: string) => brandRuns.filter((m) => m.runId === runId).sort((a, b) => a.firstOffset - b.firstOffset);
  const current = await shownModels(project.id, enabledModels().map((m) => modelKey(m.provider, m.model)));
  const withRuns = [...new Set(runs.map((r) => modelKey(r.provider, r.model)))];
  const models = [...current, ...withRuns.filter((m) => !current.includes(m))];
  const latest = new Map<string, Run>();
  for (const r of runs) if (!latest.has(modelKey(r.provider, r.model))) latest.set(modelKey(r.provider, r.model), r);
  const model = selected && models.includes(selected) ? selected : (models.find((m) => latest.get(m)?.status === "ok") ?? models[0]);
  const run = model ? latest.get(model) : undefined;
  const claimMentions = run ? await db().select().from(schema.claimMentions).where(eq(schema.claimMentions.runId, run.id)) : [];
  const allClaims = claimMentions.length ? await claimsWithOutcomes(project.id) : [];
  const byClaim = new Map(allClaims.map((c) => [c.claimId, c]));
  const claimRows = claimMentions.map((m) => ({ m, c: m.claimId ? byClaim.get(m.claimId) : undefined }));
  const history = model ? runs.filter((r) => modelKey(r.provider, r.model) === model) : [];
  return {
    prompt,
    models,
    current,
    latest,
    model,
    run,
    mentions: run ? mentionsOf(run.id) : [],
    mentionsOf,
    claimRows,
    history,
  };
}

export type PromptDetailData = NonNullable<Awaited<ReturnType<typeof loadPromptDetail>>>;

function statusKind(r: Run | undefined, brand: boolean): "ok" | "pending" | "error" {
  if (!r) return "pending";
  if (r.status === "error") return "error";
  return brand ? "ok" : "pending";
}

/** The model switcher: one tab per model with a status dot. */
export function ModelTabs({ d, nav }: { d: PromptDetailData; nav: Pick<DetailNav, "modelHref"> }) {
  if (d.models.length <= 1)
    return d.model ? <div className="text-[13px] font-medium text-muted">{modelName(d.model)}</div> : null;
  return (
    <div role="tablist" aria-label="Model" className="flex flex-wrap gap-1 border-b border-line">
      {d.models.map((m) => {
        const r = d.latest.get(m);
        const brand = !!r && d.mentionsOf(r.id).some((x) => x.isBrand);
        const on = m === d.model;
        return (
          <Link
            key={m}
            role="tab"
            aria-selected={on}
            href={nav.modelHref(m)}
            scroll={false}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-2 py-1.5 text-[13px] ${
              on ? "border-foreground font-medium text-foreground" : "border-transparent text-muted hover:text-foreground"
            } ${d.current.includes(m) ? "" : "opacity-60"}`}
          >
            <Dot kind={r ? statusKind(r, brand) : "nothing_relevant"} />
            <ProviderLogo model={m} size={16} />
            {modelName(m)}
          </Link>
        );
      })}
    </div>
  );
}

/** Key–value properties of the selected answer (Linear / Attio style). */
export function AnswerProperties({ d, columns = 2 }: { d: PromptDetailData; columns?: 1 | 2 }) {
  const r = d.run;
  if (!r) return <p className="text-[13px] text-muted">This model hasn&apos;t answered this prompt yet.</p>;
  const brands = d.mentions;
  const brandAt = brands.findIndex((m) => m.isBrand);
  const competitors = brands.filter((m) => !m.isBrand);
  const parts = ["confirmed", "conflicting", "inconclusive"].map((k) => ({ k, n: d.claimRows.filter((x) => x.c?.outcome && x.c.effective === k).length }));
  const unchecked = d.claimRows.length - parts.reduce((s, p) => s + p.n, 0);
  const rows: Array<[string, ReactNode]> = [
    [
      "Brand",
      r.status !== "ok" ? (
        <Badge kind="error">{failureReason(r.error)}</Badge>
      ) : brandAt >= 0 ? (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <Badge kind="ok">Mentioned</Badge>
          <span className="text-muted">
            {ordinal(brandAt + 1)} of {brands.length} brand{brands.length === 1 ? "" : "s"} named
          </span>
        </span>
      ) : (
        <Badge kind="pending" dot={false}>
          Not mentioned
        </Badge>
      ),
    ],
    [
      "Competitors",
      competitors.length ? (
        <span className="flex flex-wrap gap-1">
          {competitors.map((c) => (
            <span key={c.entity} className="rounded-md bg-hover px-1.5 text-xs leading-5">
              {c.entity}
            </span>
          ))}
        </span>
      ) : (
        <span className="text-muted">None named</span>
      ),
    ],
    [
      "Claims",
      d.claimRows.length ? (
        <span className="flex items-center gap-2">
          <span className="tabular-nums">{d.claimRows.length}</span>
          <span className="flex h-1.5 w-20 gap-px overflow-hidden rounded-full bg-track" aria-label={parts.map((p) => `${p.n} ${p.k}`).join(", ")} role="img">
            {[...parts, { k: "unchecked", n: unchecked }]
              .filter((p) => p.n > 0)
              .map((p) => (
                <span key={p.k} className={OUTCOME_FILL[p.k]} style={{ width: `${(p.n / d.claimRows.length) * 100}%` }} />
              ))}
          </span>
        </span>
      ) : (
        <span className="text-muted">None extracted</span>
      ),
    ],
    ["Citations", <span key="c" className="tabular-nums">{r.citations.length}</span>],
    [
      "Run",
      <span key="r" className="text-muted">
        <span title={when(r.createdAt)}>{ago(r.createdAt)}</span>
        {r.latencyMs !== null && ` · ${(r.latencyMs / 1000).toFixed(1)}s`}
        {r.status === "ok" && ` · ${r.costUsd === null ? "price not set" : usd(r.costUsd)}`}
      </span>,
    ],
    ["Web search", <span key="w" className="text-muted">{r.webSearchUsed ? "Used" : "Off or not used"}</span>],
  ];
  return (
    <dl className={`grid gap-x-4 gap-y-2.5 text-[13px] ${columns === 2 ? "grid-cols-[6.5rem_minmax(0,1fr)] sm:grid-cols-[6.5rem_minmax(0,1fr)_6.5rem_minmax(0,1fr)]" : "grid-cols-[6.5rem_minmax(0,1fr)]"}`}>
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The answer itself, in full, with the brand highlighted and claim spans underlined by outcome. */
export function AnswerBody({ d, project }: { d: PromptDetailData; project: Project }) {
  const r = d.run;
  if (!r) return null;
  if (r.status === "error")
    return (
      <div className="rounded-lg border border-bad/30 bg-bad-bg/40 p-3 text-[13px]">
        <div className="font-medium">{failureReason(r.error)}</div>
        <div className="mt-1 break-words text-muted">{r.error}</div>
      </div>
    );
  if (r.status === "pending") return <p className="text-[13px] text-muted">Still running…</p>;
  const spans: ClaimSpan[] = d.claimRows.map(({ m, c }) => ({
    text: m.answerSpan,
    outcome: c?.outcome ? c.effective : "unchecked",
    title: `${c?.outcome ? label(c.effective) : "Not checked"}: ${m.statement}`,
    href: c ? `/projects/${project.id}/claims?view=all&open=${c.propositionId}` : undefined,
  }));
  return (
    <AnswerText
      text={r.answerText ?? ""}
      brand={brandEntity(project).aliases}
      competitors={competitorEntities(project.competitors).flatMap((e) => e.aliases)}
      claims={spans}
    />
  );
}

function Disclosure({ title, count, children, open = true }: { title: string; count?: number; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group border-t border-line pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 text-subtle transition-transform group-open:rotate-90" />
        {title}
        {count !== undefined && <span className="font-normal text-muted">{count}</span>}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** Claims, citations and earlier runs, each collapsible, under the answer. */
export function AnswerSections({ d, projectId }: { d: PromptDetailData; projectId: string }) {
  const r = d.run;
  if (!r) return null;
  return (
    <div className="space-y-3">
      <Disclosure title="Claims in this answer" count={d.claimRows.length}>
        {d.claimRows.length === 0 ? (
          <p className="text-[13px] text-muted">No checkable claims about the brand were extracted.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {d.claimRows.map(({ m, c }) => (
              <li key={m.id} className="flex items-start justify-between gap-3 px-3 py-2 text-[13px]">
                {c ? (
                  <Link href={`/projects/${projectId}/claims?view=all&open=${c.propositionId}`} className="min-w-0 hover:text-accent-fg">
                    {m.statement}
                  </Link>
                ) : (
                  <span className="min-w-0">{m.statement}</span>
                )}
                <span className="shrink-0">{c ? <OutcomeBadge outcome={c.outcome} leaning={c.leaning} /> : <Badge kind="pending">Not grouped</Badge>}</span>
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
      <Disclosure title="Citations" count={r.citations.length} open={r.citations.length > 0}>
        {r.citations.length === 0 ? (
          <p className="text-[13px] text-muted">The model returned no sources{r.webSearchUsed ? "" : " (web search was off or not used)"}.</p>
        ) : (
          <ul className="space-y-2">
            {r.citations.map((c) => (
              <li key={c.url} className="flex items-start gap-2 text-[13px]">
                <Globe aria-hidden className="mt-0.5 size-4 shrink-0 text-subtle" strokeWidth={1.75} />
                <a href={c.url} target="_blank" rel="noreferrer noopener" className="min-w-0 hover:text-accent-fg">
                  <span className="block truncate">{c.title || shortUrl(c.url)}</span>
                  <Mono className="block truncate text-muted">{new URL(c.url).hostname.replace(/^www\./, "")}</Mono>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
      <Disclosure title="Earlier runs of this prompt" count={d.history.length} open={false}>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {d.history.map((h) => {
            const brand = d.mentionsOf(h.id).some((x) => x.isBrand);
            return (
              <li key={h.id}>
                <Link href={`/projects/${projectId}/runs/${h.id}`} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] hover:bg-panel">
                  <span className="text-muted">{when(h.createdAt)}</span>
                  {h.status === "error" ? (
                    <Badge kind="error">{failureReason(h.error)}</Badge>
                  ) : h.status === "pending" ? (
                    <span className="text-xs text-muted">running</span>
                  ) : brand ? (
                    <Badge kind="ok">Mentioned</Badge>
                  ) : (
                    <Badge kind="pending" dot={false}>
                      Not mentioned
                    </Badge>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </Disclosure>
    </div>
  );
}

/** Re-run this prompt on the selected model (the R key submits it). */
export function RerunButton({ projectId, promptId, model, size = "sm" }: { projectId: string; promptId: string; model?: string; size?: "sm" | "md" }) {
  return (
    <form id="rerun-prompt" action={runStep.bind(null, projectId, "run")}>
      <input type="hidden" name="promptId" value={promptId} />
      {model && <input type="hidden" name="model" value={model} />}
      <SubmitButton variant="secondary" size={size} pendingText="Starting…" title="Run this prompt again (R)" doneToast="Run started">
        <Play aria-hidden className="size-3.5" /> Run again
      </SubmitButton>
    </form>
  );
}

/** Side peek: header with position, navigation and actions; then the title, model tabs, properties and the full answer. */
export function PromptPeek({ d, project, nav }: { d: PromptDetailData; project: Project; nav: DetailNav }) {
  return (
    <aside aria-label="Prompt" className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex items-center gap-1 text-xs text-muted">
          <Link href={nav.closeHref} scroll={false} className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-hover hover:text-foreground lg:hidden">
            <ArrowLeft aria-hidden className="size-3.5" /> Answers
          </Link>
          <span className="hidden lg:inline">Answers</span>
          <ChevronRight aria-hidden className="hidden size-3 lg:inline" />
          <span className="tabular-nums">
            {nav.index} of {nav.total}
          </span>
          <span className="ml-1 inline-flex">
            {nav.prevHref ? (
              <Link href={nav.prevHref} scroll={false} aria-label="Previous prompt (K)" title="Previous (K)" className={buttonClass("ghost", "sm")}>
                <ChevronUp aria-hidden className="size-4" />
              </Link>
            ) : (
              <span className={`${buttonClass("ghost", "sm")} opacity-40`} aria-hidden>
                <ChevronUp className="size-4" />
              </span>
            )}
            {nav.nextHref ? (
              <Link href={nav.nextHref} scroll={false} aria-label="Next prompt (J)" title="Next (J)" className={buttonClass("ghost", "sm")}>
                <ChevronDown aria-hidden className="size-4" />
              </Link>
            ) : (
              <span className={`${buttonClass("ghost", "sm")} opacity-40`} aria-hidden>
                <ChevronDown className="size-4" />
              </span>
            )}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <RerunButton projectId={project.id} promptId={d.prompt.id} model={d.model} />
          <Link href={nav.pageHref} aria-label="Open full page (Enter)" title="Open full page (Enter)" className={buttonClass("ghost", "sm")}>
            <Maximize2 aria-hidden className="size-3.5" />
          </Link>
          <span className="hidden lg:inline-flex">
            <Link href={nav.closeHref} scroll={false} aria-label="Close (Esc)" title="Close (Esc)" className={buttonClass("ghost", "sm")}>
              <X aria-hidden className="size-4" />
            </Link>
          </span>
        </div>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <h2 className="text-lg leading-7 font-semibold tracking-[-0.01em]">{d.prompt.text}</h2>
        <ModelTabs d={d} nav={nav} />
        <AnswerProperties d={d} />
        <div className="border-t border-line pt-4">
          <AnswerBody d={d} project={project} />
        </div>
        <AnswerSections d={d} projectId={project.id} />
      </div>
    </aside>
  );
}
