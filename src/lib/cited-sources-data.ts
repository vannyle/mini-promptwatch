import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { type CitedAnswer, citedSites, type PageFact } from "./cited-sources";
import { claimsWithOutcomes, modelKey } from "./queries";

type Project = typeof schema.projects.$inferSelect;

/**
 * Loads what the Cited sources page groups: the latest successful answer per prompt × model
 * (the same "now" the Market page uses), the pages the crawler fetched, and, for the facts the
 * brand's site settles, which side each fetched page takes.
 */
export async function loadCitedSources(project: Project, models: string[]) {
  const prompts = await db().select({ id: schema.prompts.id }).from(schema.prompts).where(eq(schema.prompts.projectId, project.id));
  const promptIds = new Set(prompts.map((p) => p.id));
  const runs = await db()
    .select({ id: schema.runs.id, promptId: schema.runs.promptId, provider: schema.runs.provider, model: schema.runs.model, citations: schema.runs.citations })
    .from(schema.runs)
    .where(and(eq(schema.runs.projectId, project.id), eq(schema.runs.status, "ok")))
    .orderBy(desc(schema.runs.createdAt));
  const seen = new Set<string>();
  const answers: CitedAnswer[] = [];
  for (const r of runs) {
    const model = modelKey(r.provider, r.model);
    const k = `${r.promptId}|${model}`;
    if (!r.promptId || !promptIds.has(r.promptId) || !models.includes(model) || seen.has(k)) continue;
    seen.add(k);
    answers.push({ runId: r.id, model, citations: r.citations });
  }

  const pages = await db()
    .select({ id: schema.pages.id, url: schema.pages.url, finalUrl: schema.pages.finalUrl, title: schema.pages.title, fetchStatus: schema.pages.fetchStatus, isBrand: schema.pages.isBrand })
    .from(schema.pages)
    .where(eq(schema.pages.projectId, project.id));

  // What is settled for each proposition: the user's mark if any claim of it has one, else the
  // evidence outcome from the brand's pages. Undecided facts can't make a page right or wrong.
  const truth = new Map<string, { statement: string; checkId: string; truth: boolean; marked: boolean }>();
  for (const c of await claimsWithOutcomes(project.id)) {
    if (!c.checkId || (c.effective !== "confirmed" && c.effective !== "conflicting")) continue;
    const held = (c.effective === "confirmed") === (c.polarity === "affirms");
    const had = truth.get(c.propositionId);
    if (had && (had.marked || !c.mark)) continue;
    truth.set(c.propositionId, { statement: c.statement, checkId: c.checkId, truth: held, marked: !!c.mark });
  }
  const byCheck = new Map([...truth].map(([propositionId, t]) => [t.checkId, { propositionId, ...t }]));
  const thirdParty = new Set(pages.filter((p) => !p.isBrand).map((p) => p.id));
  const verdicts = byCheck.size
    ? await db()
        .select({ checkId: schema.sourceVerdicts.checkId, pageId: schema.sourceVerdicts.pageId, verdict: schema.sourceVerdicts.verdict })
        .from(schema.sourceVerdicts)
        .where(and(inArray(schema.sourceVerdicts.checkId, [...byCheck.keys()]), inArray(schema.sourceVerdicts.verdict, ["supports", "contradicts"])))
    : [];
  const facts: PageFact[] = verdicts
    .filter((v) => thirdParty.has(v.pageId))
    .map((v) => {
      const t = byCheck.get(v.checkId)!;
      return { pageId: v.pageId, propositionId: t.propositionId, statement: t.statement, verdict: v.verdict as PageFact["verdict"], truth: t.truth };
    });

  return citedSites({
    answers,
    brandDomains: project.brandDomains,
    competitors: project.competitors,
    pages: pages.map((p) => ({ id: p.id, url: p.url, finalUrl: p.finalUrl, title: p.title, fetched: p.fetchStatus === "ok" })),
    facts,
  });
}
