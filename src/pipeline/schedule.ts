import cron from "node-cron";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { failStaleJobs, startJob } from "./jobs";
import { fullPipeline } from "./orchestrate";

const g = globalThis as unknown as { __mpwCron?: boolean };

export async function startScheduler() {
  try {
    await failStaleJobs();
  } catch (e) {
    console.error("could not clean up stale jobs (is the database up?)", e);
  }
  const expr = env().SCHEDULE_CRON;
  if (!expr || g.__mpwCron) return;
  if (!cron.validate(expr)) {
    console.error(`SCHEDULE_CRON "${expr}" is not a valid cron expression; scheduled runs are off`);
    return;
  }
  g.__mpwCron = true;
  cron.schedule(expr, async () => {
    const projects = await db().select({ id: schema.projects.id, name: schema.projects.name }).from(schema.projects);
    for (const p of projects) {
      const { alreadyRunning } = await startJob(p.id, "full_pipeline", (progress) =>
        fullPipeline(p.id, { trigger: "scheduled", progress }),
      );
      console.log(`scheduled run for ${p.name}${alreadyRunning ? " skipped (a job is already running)" : " started"}`);
    }
  });
  console.log(`scheduled runs on "${expr}"`);
}
