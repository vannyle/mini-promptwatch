import type { Metadata } from "next";
import { desc, sql } from "drizzle-orm";
import { FolderOpen, Plus } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { db, schema } from "@/db/client";
import { buttonClass } from "@/components/button-class";
import { ProjectDirectory } from "@/components/client";
import { ago, Empty, PageHeader, shortUrl } from "@/components/ui";

export const metadata: Metadata = { title: "Projects" };

const STEPS = [
  ["Create a project", "One brand: its name, website and competitors."],
  ["Add prompts", "The questions a buyer would ask an AI assistant."],
  ["Run a full check", "Every model answers; the claims are checked against the brand's own site."],
] as const;

export default async function Home() {
  await connection();
  const rows = await db()
    .select({
      p: schema.projects,
      prompts: sql<number>`(select count(*)::int from prompts where project_id = projects.id)`,
      runs: sql<number>`(select count(*)::int from runs where project_id = projects.id)`,
      claims: sql<number>`(select count(*)::int from propositions where project_id = projects.id)`,
      lastRun: sql<string | null>`(select max(started_at)::text from run_batches where project_id = projects.id)`,
    })
    .from(schema.projects)
    .orderBy(desc(schema.projects.createdAt));
  const projects = rows.map(({ p, prompts, runs, claims, lastRun }) => ({
    id: p.id,
    name: p.name,
    site: shortUrl(p.websiteUrl),
    prompts,
    answers: runs,
    claims,
    lastRun: lastRun ? ago(new Date(lastRun)) : null,
  }));

  return (
      <div className="space-y-8">
        <PageHeader
          eyebrow="Mini Promptwatch"
          size="lg"
          title="Projects"
          description="Each project tracks one brand: what AI assistants say about it, and whether that is true according to the brand's own website."
          actions={
            <Link href="/projects/new" className={buttonClass("primary")}>
              <Plus aria-hidden className="size-3.5" /> New project
            </Link>
          }
        />

        {projects.length === 0 ? (
          <Empty
            title="No projects yet"
            icon={FolderOpen}
            action={
              <Link href="/projects/new" className={buttonClass("primary")}>
                <Plus aria-hidden className="size-3.5" /> New project
              </Link>
            }
          >
            Create your first project, or run <code>npm run db:seed</code> on an empty database to load the demo projects with their results.
          </Empty>
        ) : (
          <ProjectDirectory projects={projects} />
        )}

        <section aria-labelledby="how" className="space-y-4 border-t border-line pt-8">
          <h2 id="how" className="text-[15px] font-semibold">
            How it works
          </h2>
          <ol className="grid grid-cols-1 gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="flex gap-3 bg-surface p-4">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-hover text-xs font-semibold tabular-nums text-muted">{i + 1}</span>
                <div className="space-y-0.5">
                  <div className="text-[13px] font-medium">{title}</div>
                  <div className="text-xs text-muted">{text}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
  );
}
