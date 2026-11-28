import { desc } from "drizzle-orm";
import type { ReactNode } from "react";
import { db, schema } from "@/db/client";
import { MobileBar, MobileJobStatus, Sidebar } from "@/components/client";
import { CommandMenu } from "@/components/command-menu";
import { Toaster } from "@/components/toaster";
import { groupByPage } from "@/lib/needs-update-groups";
import { needsUpdateList } from "@/lib/queries";

/**
 * The app frame, rendered once in the root layout so it stays mounted while pages change
 * (switching projects only swaps the content). A dimmed sidebar on wide screens, a top bar on
 * phones, and the page in a 1200px column. The client parts read the current project from the URL.
 */
export async function AppShell({ children }: { children: ReactNode }) {
  const projects = await db()
    .select({ id: schema.projects.id, name: schema.projects.name, websiteUrl: schema.projects.websiteUrl })
    .from(schema.projects)
    .orderBy(desc(schema.projects.createdAt));
  const counts = await Promise.all(projects.map(async (p) => [p.id, groupByPage(await needsUpdateList(p.id)).length] as const));
  const fixesByProject = Object.fromEntries(counts);
  return (
    <div className="flex min-h-dvh">
      <Sidebar projects={projects} fixesByProject={fixesByProject} />
      <div className="min-w-0 flex-1">
        <MobileBar projects={projects} fixesByProject={fixesByProject} />
        <main className="mx-auto w-full max-w-[1200px] px-4 py-6 md:px-8 md:py-8">
          <MobileJobStatus projects={projects} />
          {children}
        </main>
      </div>
      <CommandMenu projects={projects} />
      <Toaster />
    </div>
  );
}

/** Shown while the shell's own data loads on the very first request. */
export function ShellFallback() {
  return (
    <div className="flex min-h-dvh">
      <div className="hidden w-[232px] shrink-0 bg-sidebar md:block" />
      <div className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-[1200px] space-y-6">
          <div className="skeleton h-7 w-48" />
          <div className="skeleton h-32 w-full" />
        </div>
      </div>
    </div>
  );
}
