import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";

/** A project's claims (one per proposition) for the ⌘K menu's search. Read only. */
export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[id]/claims">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "bad id" }, { status: 400 });
  const rows = await db()
    .select({ id: schema.propositions.id, statement: schema.propositions.statement })
    .from(schema.propositions)
    .where(eq(schema.propositions.projectId, id));
  return Response.json({ claims: rows }, { headers: { "cache-control": "no-store" } });
}
