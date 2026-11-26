import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db/client";

/** Latest job for a project. The UI polls this while a job runs. */
export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[id]/job">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "bad id" }, { status: 400 });
  const [job] = await db()
    .select()
    .from(schema.jobs)
    .where(eq(schema.jobs.projectId, id))
    .orderBy(desc(schema.jobs.createdAt))
    .limit(1);
  return Response.json({ job: job ?? null }, { headers: { "cache-control": "no-store" } });
}
