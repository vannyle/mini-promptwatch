import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db/client";

/**
 * In-process jobs: a jobs row plus async work in the app process. The UI polls.
 * No queue and no durability: a restart marks running jobs as failed (see
 * failStaleJobs). This is listed as a known limit.
 */

export type JobKind = (typeof schema.jobKindEnum.enumValues)[number];

export type Progress = {
  setTotal(n: number): Promise<void>;
  tick(message?: string): Promise<void>;
  message(m: string): Promise<void>;
};

const running = new Set<string>();

export async function activeJob(projectId: string) {
  const [j] = await db()
    .select()
    .from(schema.jobs)
    .where(and(eq(schema.jobs.projectId, projectId), inArray(schema.jobs.status, ["queued", "running"])))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  return j ?? null;
}

export function makeProgress(jobId: string | null): Progress {
  let done = 0;
  return {
    async setTotal(n) {
      done = 0;
      if (jobId) await db().update(schema.jobs).set({ progressTotal: n, progressDone: 0 }).where(eq(schema.jobs.id, jobId));
    },
    async tick(message) {
      done++;
      if (jobId)
        await db()
          .update(schema.jobs)
          .set({ progressDone: done, ...(message ? { message } : {}) })
          .where(eq(schema.jobs.id, jobId));
    },
    async message(m) {
      if (jobId) await db().update(schema.jobs).set({ message: m }).where(eq(schema.jobs.id, jobId));
    },
  };
}

export const noProgress: Progress = makeProgress(null);

/**
 * Start a job and return its id right away; the work runs in the background.
 * Only one job runs per project at a time.
 */
export async function startJob(
  projectId: string,
  kind: JobKind,
  work: (p: Progress) => Promise<string | void>,
): Promise<{ jobId: string; alreadyRunning: boolean }> {
  const existing = await activeJob(projectId);
  if (existing) return { jobId: existing.id, alreadyRunning: true };
  let job: typeof schema.jobs.$inferSelect;
  try {
    [job] = await db().insert(schema.jobs).values({ projectId, kind, status: "running", startedAt: new Date() }).returning();
  } catch (e) {
    // Another request started a job between the check above and this insert; the unique index
    // on active jobs refused the second one. Report the one that won.
    if (!isUniqueViolation(e)) throw e;
    const winner = await activeJob(projectId);
    if (!winner) throw e;
    return { jobId: winner.id, alreadyRunning: true };
  }
  running.add(job.id);
  void (async () => {
    try {
      const msg = await work(makeProgress(job.id));
      await db()
        .update(schema.jobs)
        .set({ status: "done", finishedAt: new Date(), ...(msg ? { message: msg } : {}) })
        .where(eq(schema.jobs.id, job.id));
    } catch (e) {
      console.error(`job ${kind} failed`, e);
      await db()
        .update(schema.jobs)
        .set({ status: "error", error: String((e as Error)?.message ?? e).slice(0, 2000), finishedAt: new Date() })
        .where(eq(schema.jobs.id, job.id));
    } finally {
      running.delete(job.id);
    }
  })();
  return { jobId: job.id, alreadyRunning: false };
}

/** Jobs left "running" by a previous process can never finish. Mark them failed. */
export async function failStaleJobs() {
  const rows = await db()
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(inArray(schema.jobs.status, ["queued", "running"]));
  const stale = rows.filter((r) => !running.has(r.id)).map((r) => r.id);
  if (stale.length) {
    await db()
      .update(schema.jobs)
      .set({ status: "error", error: "The app restarted while this job was running.", finishedAt: new Date() })
      .where(inArray(schema.jobs.id, stale));
  }
}

function isUniqueViolation(e: unknown): boolean {
  const code = (x: unknown) => (x && typeof x === "object" && "code" in x ? (x as { code?: string }).code : undefined);
  return code(e) === "23505" || code((e as { cause?: unknown })?.cause) === "23505";
}
