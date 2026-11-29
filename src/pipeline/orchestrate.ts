import { describeExtractStats, extractClaims } from "./extract-claims";
import { crawlProject, fetchAndStore } from "./crawl-pages";
import { groupClaims } from "./group-claims";
import { describeJudgeStats, judgeClaims } from "./judge-claims";
import { type Progress, noProgress, startJob, type JobKind } from "./jobs";
import { runPrompts, type ModelRef } from "./run-prompts";

/**
 * The full pipeline: run prompts → extract claims → group → crawl evidence → judge.
 * Every step persists its results, so a failure part-way keeps what was done, and
 * re-running a step never duplicates data.
 */
export async function fullPipeline(
  projectId: string,
  opts: { trigger?: "manual" | "scheduled"; progress?: Progress } = {},
): Promise<string> {
  const p = opts.progress ?? noProgress;
  const notes: string[] = [];
  await p.message("1/5 Answering prompts");
  const r = await runPrompts(projectId, { trigger: opts.trigger, progress: p });
  notes.push(`Answers: ${r.ok} ok, ${r.failed} failed`);
  await p.message("2/5 Extracting claims");
  notes.push(describeExtractStats(await extractClaims(projectId, { progress: p })));
  await p.message("3/5 Grouping claims");
  const g = await groupClaims(projectId, { progress: p });
  notes.push(`Grouped ${g.grouped} (${g.newPropositions} new)`);
  await p.message("4/5 Fetching evidence pages");
  const c = await crawlProject(projectId, { progress: p });
  notes.push(`Pages: ${c.ok}/${c.total} ok`);
  await p.message("5/5 Checking claims");
  notes.push(describeJudgeStats(await judgeClaims(projectId, { progress: p })));
  return notes.join(" · ");
}

export type StepName = "full" | "run" | "extract" | "group" | "crawl" | "judge" | "judge_all";

const KIND: Record<StepName, JobKind> = {
  full: "full_pipeline",
  run: "run_prompts",
  extract: "extract_claims",
  group: "group_claims",
  crawl: "crawl_pages",
  judge: "judge_claims",
  judge_all: "judge_claims",
};

/** Start a step as a background job. */
export function startStep(
  projectId: string,
  step: StepName,
  opts: { promptIds?: string[]; models?: ModelRef[]; propositionIds?: string[]; force?: boolean } = {},
) {
  return startJob(projectId, KIND[step], async (progress) => {
    switch (step) {
      case "full":
        return fullPipeline(projectId, { progress });
      case "run": {
        const r = await runPrompts(projectId, { promptIds: opts.promptIds, models: opts.models, progress });
        return `${r.ok} answer(s) ok, ${r.failed} failed`;
      }
      case "extract":
        return describeExtractStats(await extractClaims(projectId, { force: opts.force, progress }));
      case "group": {
        const g = await groupClaims(projectId, { progress });
        return `Grouped ${g.grouped} claim(s), ${g.newPropositions} new, ${g.failed} failed`;
      }
      case "crawl": {
        const c = await crawlProject(projectId, { force: opts.force, progress });
        return `${c.ok}/${c.total} page(s) ok · ` + Object.entries(c.byStatus).map(([k, v]) => `${k} ${v}`).join(", ");
      }
      case "judge":
        return describeJudgeStats(await judgeClaims(projectId, { propositionIds: opts.propositionIds, progress }));
      case "judge_all":
        return describeJudgeStats(await judgeClaims(projectId, { all: true, progress }));
    }
  });
}

/**
 * After someone edits a page that Needs update flagged: fetch that page again and re-check the
 * facts it was flagged for, so the card goes away once the page says the right thing.
 */
export function startPageRecheck(projectId: string, pageId: string, propositionIds: string[]) {
  return startJob(projectId, "judge_claims", async (progress) => {
    await progress.message("Fetching the page again");
    const fetched = await fetchAndStore(pageId, { force: true });
    if (fetched !== "ok" && fetched !== "not_modified") return `The page could not be fetched (${fetched.replace(/_/g, " ")}); nothing was re-checked`;
    await progress.message("Re-checking its facts");
    const stats = await judgeClaims(projectId, { propositionIds, progress });
    return `Page fetched ${fetched === "ok" ? "again" : "(unchanged)"} · ${describeJudgeStats(stats)}`;
  });
}
