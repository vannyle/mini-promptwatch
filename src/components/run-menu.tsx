import { ChevronDown, Loader2, Play } from "lucide-react";
import { runStep } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { MenuDetails, SubmitButton } from "@/components/client";
import { usd } from "@/components/ui";
import { env } from "@/env";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { type Estimate, estimateRun, type RunHistory } from "@/lib/estimate";
import { modelKey } from "@/lib/queries";
import { activeJob } from "@/pipeline/jobs";
import { enabledModels } from "@/pipeline/run-prompts";

const JOB_NAME: Record<string, string> = {
  full_pipeline: "full check",
  run_prompts: "run",
  extract_claims: "claim extraction",
  group_claims: "claim grouping",
  crawl_pages: "page fetch",
  judge_claims: "fact check",
};

/**
 * The run button, with the two kinds of run spelled out before anything starts: answers only,
 * or the full check (answers, then extract, group, fetch evidence and judge). Each shows the
 * number of model calls and an estimated cost from the price table.
 */
export async function RunMenu({ projectId, prompts, label = "Run" }: { projectId: string; prompts: number; label?: string }) {
  const models = enabledModels().map((m) => modelKey(m.provider, m.model));
  const e = env();
  const history = await runHistory(projectId);
  const common = { prompts, answerModels: models, searchOff: e.WEB_SEARCH_OFF, extractModel: e.EXTRACT_MODEL, groupModel: e.GROUP_MODEL, judgeModel: e.JUDGE_MODEL, history };
  const answersOnly = estimateRun({ ...common, full: false });
  const full = estimateRun({ ...common, full: true });
  const job = await activeJob(projectId);
  const cost = (x: Estimate) =>
    x.cost === null ? "price not set" : x.low !== null && x.high !== null && x.high - x.low >= 0.01 ? `about ${usd(x.cost)} (likely ${usd(x.low)} to ${usd(x.high)})` : `about ${usd(x.cost)}`;
  const options = [
    {
      step: "full" as const,
      title: "Full check",
      text: "Answers every prompt, then extracts the claims, fetches the brand's pages and checks each claim.",
      est: `${full.answerCalls} answer calls + about ${full.checkCalls} fact-check calls · ${cost(full)}`,
      primary: true,
    },
    {
      step: "run" as const,
      title: "Answers only",
      text: "Asks every prompt on every model and measures mentions. No fact check.",
      est: `${answersOnly.answerCalls} calls (${prompts} prompts × ${models.length} model${models.length === 1 ? "" : "s"}) · ${cost(answersOnly)}`,
      primary: false,
    },
  ];
  // Nothing to run, or a run already going: a real disabled button (not a menu that only looks
  // disabled), with the reason in its tooltip and for screen readers.
  const blocked = job
    ? `A ${JOB_NAME[job.kind] ?? "run"} is already going. Progress shows in the sidebar.`
    : !models.length
      ? "No answer model has an API key. Add one to .env and restart."
      : !prompts
        ? "Add a prompt first."
        : null;
  if (blocked)
    return (
      <button type="button" disabled title={blocked} aria-describedby={`run-blocked-${projectId}`} className={`${buttonClass("primary")} disabled:opacity-50`}>
        {job ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Play aria-hidden className="size-3.5" />} {job ? "Running…" : label}
        <span id={`run-blocked-${projectId}`} className="sr-only">
          {blocked}
        </span>
      </button>
    );
  return (
    <MenuDetails
      summaryClassName={buttonClass("primary")}
      summary={
        <>
          <Play aria-hidden className="size-3.5" /> {label} <ChevronDown aria-hidden className="size-3.5 opacity-70" />
        </>
      }
    >
      <div className="absolute right-0 z-30 mt-1 w-[22rem] max-w-[calc(100vw-2rem)] space-y-1 rounded-lg border border-line bg-surface p-1.5 shadow-float">
        {options.map((o) => (
          <form key={o.step} action={runStep.bind(null, projectId, o.step)} className="space-y-1.5 rounded-md p-2.5 hover:bg-panel">
            <div className="text-[13px] font-medium">{o.title}</div>
            <p className="text-xs text-muted">{o.text}</p>
            <p className="text-xs text-muted tabular-nums">{o.est}</p>
            <SubmitButton variant={o.primary ? "primary" : "secondary"} size="sm" pendingText="Starting…" doneToast={`${o.title} started. Progress shows in the sidebar.`}>
              Start {o.title.toLowerCase()}
            </SubmitButton>
          </form>
        ))}
        <p className="px-2.5 pb-1 text-[11px] text-subtle">
          {full.basis === "project"
            ? "Fact-check calls are based on this project's earlier runs; prices from the price table. A free-tier key costs nothing."
            : "Based on token counts from earlier runs and the price table; the fact check depends on how many claims the answers make. A free-tier key costs nothing."}
        </p>
      </div>
    </MenuDetails>
  );
}

/** The project's past fact-check calls, so its estimate uses its own claims per answer. */
async function runHistory(projectId: string): Promise<RunHistory> {
  const rows = await db()
    .select({ purpose: schema.llmCalls.purpose, n: sql<number>`count(*)::int` })
    .from(schema.llmCalls)
    .where(and(eq(schema.llmCalls.projectId, projectId), inArray(schema.llmCalls.purpose, ["extract", "group", "judge"])))
    .groupBy(schema.llmCalls.purpose);
  const n = (p: string) => rows.find((r) => r.purpose === p)?.n ?? 0;
  return { extractCalls: n("extract"), groupCalls: n("group"), judgeCalls: n("judge") };
}
