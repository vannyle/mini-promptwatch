import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { db, schema } from "@/db/client";

/** Load a project for a page, or 404. Marks the render as request-time. */
export async function loadProject(params: Promise<{ id: string }>) {
  await connection();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [p] = await db().select().from(schema.projects).where(eq(schema.projects.id, id));
  if (!p) notFound();
  return p;
}

export const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
