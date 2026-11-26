import "./_env";
import { eq, or } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { describeExtractStats, extractClaims } from "@/pipeline/extract-claims";
import { crawlProject } from "@/pipeline/crawl-pages";
import { groupClaims } from "@/pipeline/group-claims";
import { describeJudgeStats, judgeClaims } from "@/pipeline/judge-claims";
import { makeProgress } from "@/pipeline/jobs";
import { fullPipeline } from "@/pipeline/orchestrate";
import { runPrompts } from "@/pipeline/run-prompts";

/**
 * Run any pipeline step from the command line:
 *   npm run pipeline -- <project name or id> <step> [--force]
 * Steps: all, run, extract, group, crawl, judge, judge-all
 */

const [nameOrId, step = "all", ...flags] = process.argv.slice(2);
const force = flags.includes("--force");
if (!nameOrId) {
  console.error("usage: npm run pipeline -- <project name or id> <all|run|extract|group|crawl|judge|judge-all> [--force]");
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
  default:
    console.error(`unknown step "${step}"`);
    process.exit(1);
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
process.exit(0);
