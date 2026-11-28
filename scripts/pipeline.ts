import "./_env";
import { eq, gte, or, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { describeExtractStats, extractClaims } from "@/pipeline/extract-claims";
import { crawlProject } from "@/pipeline/crawl-pages";
import { groupClaims } from "@/pipeline/group-claims";
import { selectWeak, type WeakScope } from "@/lib/claim-discovery";
import { tierFor } from "@/lib/authority";
import { pageTypeFor } from "@/lib/crawl/page-type";
import { averageCheckCost, discoverForClaims, weakClaims } from "@/pipeline/discover-for-claims";
import { describeJudgeStats, judgeClaims, latestChecks, recomputeOutcome } from "@/pipeline/judge-claims";
import { makeProgress } from "@/pipeline/jobs";
import { fullPipeline } from "@/pipeline/orchestrate";
import { runPrompts } from "@/pipeline/run-prompts";

/**
 * Run any pipeline step from the command line:
 *   npm run pipeline -- <project name or id> <step> [--force]
 * Steps: all, run, extract, group, crawl, judge, judge-all, retype, recompute, recheck-weak
 * retype lists brand pages the current URL rules would type differently (--yes applies them).
 * recompute re-decides the latest checks from stored quotes with the current rules (no model calls).
 * recheck-weak finds claims the evidence didn't settle, fetches brand pages that match them and
 * re-checks them. It prints the count and the estimated cost first, and stops there unless --yes.
 */

const [nameOrId, step = "all", ...flags] = process.argv.slice(2);
const force = flags.includes("--force");
if (!nameOrId) {
  console.error("usage: npm run pipeline -- <project name or id> <all|run|extract|group|crawl|judge|judge-all|retype|recompute|recheck-weak> [--force] [--yes]");
  process.exit(1);
}
const isId = /^[0-9a-f-]{36}$/i.test(nameOrId);
const [project] = await db()
  .select()
  .from(schema.projects)
  .where(isId ? or(eq(schema.projects.id, nameOrId), eq(schema.projects.name, nameOrId)) : eq(schema.projects.name, nameOrId));
if (!project) {
  console.error(`No project named "${nameOrId}". Run npm run db:seed first?`);
  process.exit(1);
}

let total = 0;
let done = 0;
const progress = {
  ...makeProgress(null),
  async setTotal(n: number) {
    total = n;
    done = 0;
  },
  async tick(m?: string) {
    done++;
    process.stdout.write(`\r  ${done}/${total}${m ? ` ${m}` : ""}`.padEnd(60));
    if (done === total) process.stdout.write("\n");
  },
  async message(m: string) {
    console.log(m);
  },
};

const t0 = Date.now();
switch (step) {
  case "all":
    console.log(await fullPipeline(project.id, { progress }));
    break;
  case "run": {
    const r = await runPrompts(project.id, { progress });
    console.log(`${r.ok} ok, ${r.failed} failed (batch ${r.batchId})`);
    break;
  }
  case "extract":
    console.log(describeExtractStats(await extractClaims(project.id, { force, progress })));
    break;
  case "group":
    console.log(await groupClaims(project.id, { progress }));
    break;
  case "crawl":
    console.log(await crawlProject(project.id, { force, progress }));
    break;
  case "judge":
    console.log(describeJudgeStats(await judgeClaims(project.id, { progress })));
    break;
  case "judge-all":
    console.log(describeJudgeStats(await judgeClaims(project.id, { all: true, progress })));
    break;
  case "recompute": {
    const props = await db().select({ id: schema.propositions.id, statement: schema.propositions.statement }).from(schema.propositions).where(eq(schema.propositions.projectId, project.id));
    const latest = await latestChecks(props.map((p) => p.id));
    const label = (o: { outcome: string; leaning: string | null }) => (o.leaning ? `${o.outcome} (${o.leaning.replace("_", " ")})` : o.outcome);
    let changed = 0;
    for (const p of props) {
      const c = latest.get(p.id);
      if (!c) continue;
      const r = await recomputeOutcome(c.id);
      if (r && label(r.before) !== label(r.after)) {
        changed++;
        console.log(`  ${label(r.before)} → ${label(r.after)}: ${p.statement}`);
      }
    }
    console.log(`${changed} of ${latest.size} outcome(s) changed`);
    break;
  }
  case "retype": {
    // Page types are set when a page is first fetched. After the URL rules change, this lists the
    // brand pages the current rules would type differently; --yes applies them (type and tier).
    // A type edited by hand in the UI shows up here too, so read the list before applying it.
    const pages = await db().select().from(schema.pages).where(eq(schema.pages.projectId, project.id));
    const diffs = pages
      .filter((pg) => pg.isBrand)
      .map((pg) => ({ pg, to: pageTypeFor(pg.finalUrl ?? pg.url) }))
      .filter(({ pg, to }) => to !== pg.pageType);
    for (const { pg, to } of diffs) console.log(`  ${pg.pageType} → ${to}: ${pg.finalUrl ?? pg.url}`);
    if (!flags.includes("--yes")) {
      console.log(`${diffs.length} page(s) would change. Run again with --yes to apply, then run recompute.`);
      break;
    }
    for (const { pg, to } of diffs)
      await db().update(schema.pages).set({ pageType: to, tier: tierFor(to, pg.isBrand) }).where(eq(schema.pages.id, pg.id));
    console.log(`${diffs.length} page(s) re-typed. Run recompute to re-decide the outcomes.`);
    break;
  }
  case "recheck-weak": {
    // --inconclusive-only: unsettled claims only. --inconclusive-and-single-conflicting: those plus
    // Conflicting claims decided by a single page. Default: every weak claim.
    const scope: WeakScope = flags.includes("--inconclusive-and-single-conflicting")
      ? "inconclusive-and-single-conflicting"
      : flags.includes("--inconclusive-only")
        ? "inconclusive"
        : "all";
    // --claims=id1,id2: re-check exactly these claims (proposition ids), weak or not.
    const claimsArg = flags.find((f) => f.startsWith("--claims="));
    const chosen = claimsArg ? claimsArg.slice("--claims=".length).split(",").map((s) => s.trim()).filter(Boolean) : null;
    const weak = chosen
      ? (
          await db()
            .select({ propositionId: schema.propositions.id, statement: schema.propositions.statement })
            .from(schema.propositions)
            .where(eq(schema.propositions.projectId, project.id))
        )
          .filter((p) => chosen.includes(p.propositionId))
          .map((p) => ({ ...p, why: "chosen by id" }))
      : selectWeak(await weakClaims(project.id), scope);
    if (chosen && weak.length !== chosen.length) {
      console.error(`${chosen.length - weak.length} of the given claim id(s) are not propositions of ${project.name}.`);
      process.exit(1);
    }
    const avg = await averageCheckCost(project.id);
    const perCheck = avg ?? 0.025;
    const byWhy = new Map<string, number>();
    for (const w of weak) byWhy.set(w.why, (byWhy.get(w.why) ?? 0) + 1);
    console.log(`${weak.length} claim(s) to re-check: ${[...byWhy].map(([k, v]) => `${v} ${k}`).join(", ") || "none"}`);
    console.log(
      `Estimated cost: about $${(weak.length * perCheck).toFixed(2)} (${weak.length} × $${perCheck.toFixed(3)} per check, ${avg === null ? "a default guess" : "this project's average so far"}). Page discovery makes no model calls.`,
    );
    if (!flags.includes("--yes")) {
      console.log("Dry run: nothing fetched or checked. Add --yes to run it.");
      break;
    }
    const d = await discoverForClaims(project.id, weak, { log: (m) => console.log(m) });
    console.log(`Discovery: ${d.fetched} new page(s) fetched, ${d.failed} failed`);
    // --max-usd=N: check in batches of 10 and stop before a batch that could pass the cap.
    const maxArg = flags.find((f) => f.startsWith("--max-usd="));
    const maxUsd = maxArg ? Number(maxArg.split("=")[1]) : Infinity;
    const started = new Date();
    const spent = async () =>
      Number(
        (
          await db()
            .select({ usd: sql<string>`coalesce(sum(${schema.llmCalls.costUsd}),0)::text` })
            .from(schema.llmCalls)
            .where(gte(schema.llmCalls.createdAt, started))
        )[0].usd,
      );
    const ids = weak.map((w) => w.propositionId);
    for (let i = 0; i < ids.length; i += 10) {
      const batch = ids.slice(i, i + 10);
      const before = await spent();
      if (before + batch.length * perCheck * 1.5 > maxUsd) {
        console.log(`Stopped before claim ${i + 1} of ${ids.length}: $${before.toFixed(3)} spent; the next batch could pass the $${maxUsd} cap.`);
        break;
      }
      console.log(describeJudgeStats(await judgeClaims(project.id, { propositionIds: batch, extraUrls: d.urlsByClaim, progress })));
    }
    console.log(`Spent on this pass: $${(await spent()).toFixed(4)}`);
    break;
  }
  default:
    console.error(`unknown step "${step}"`);
    process.exit(1);
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
process.exit(0);
