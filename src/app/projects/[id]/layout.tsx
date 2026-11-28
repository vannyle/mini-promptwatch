import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { db, schema } from "@/db/client";
import { isUuid } from "@/lib/project";

/**
 * Browser tab titles for a project's pages: "Market · Netlify · Mini Promptwatch". Each page sets
 * its own short title; this adds the project's name. The pages already render at request time,
 * so reading the name here streams in with them.
 */
export async function generateMetadata({ params }: LayoutProps<"/projects/[id]">): Promise<Metadata> {
  const { id } = await params;
  const [p] = isUuid(id) ? await db().select({ name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.id, id)) : [];
  if (!p) return {};
  return { title: { template: `%s · ${p.name} · Mini Promptwatch`, default: `${p.name} · Mini Promptwatch` } };
}

/** The shell lives in the root layout; project pages check the project themselves (loadProject). */
export default function ProjectLayout({ children }: LayoutProps<"/projects/[id]">) {
  return children;
}
