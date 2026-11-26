/**
 * Runs once when the server starts (Node runtime only):
 * - jobs left "running" by a previous process are marked failed,
 * - the optional daily schedule (SCHEDULE_CRON) is started with node-cron.
 * On serverless hosts, Vercel Cron calling a route would replace node-cron.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startScheduler } = await import("./pipeline/schedule");
  await startScheduler();
}
