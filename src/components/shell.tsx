import { desc } from "drizzle-orm";
import type { ReactNode } from "react";
import { db, schema } from "@/db/client";
import { JobStatus, MobileBar, Sidebar } from "@/components/client";
import { needsUpdateList } from "@/lib/queries";

/**
 * The app frame: a dimmed sidebar (project switcher, navigation, run status, settings) on
 * wide screens, a top bar on phones, and the page in a 1200px column.
 */
export async function AppShell({ projectId, children }: { projectId?: string; children: ReactNode }) {
  const [projects, fixes] = await Promise.all([
    db()
      .select({ id: schema.projects.id, name: schema.projects.name, websiteUrl: schema.projects.websiteUrl })
      .from(schema.projects)
      .orderBy(desc(schema.projects.createdAt)),
    projectId ? needsUpdateList(projectId).then((f) => f.length) : Promise.resolve(undefined),
  ]);
  return (
    <div className="flex min-h-dvh">
      <Sidebar projects={projects} projectId={projectId} fixes={fixes} />
      <div className="min-w-0 flex-1">
        <MobileBar projects={projects} projectId={projectId} fixes={fixes} />
        <main className="mx-auto w-full max-w-[1200px] px-4 py-6 md:px-8 md:py-8">
          {projectId && <JobStatus projectId={projectId} placement="mobile" />}
          {children}
        </main>
      </div>
    </div>
  );
}
