import type { Metadata } from "next";
import { Suspense } from "react";
import { NeedsUpdateList } from "@/components/needs-update-list";
import { PageHeader } from "@/components/ui";
import { loadProject } from "@/lib/project";
import { groupByPage, pagesAndFacts } from "@/lib/needs-update-groups";
import { needsUpdateList } from "@/lib/queries";

export const metadata: Metadata = { title: "Needs update" };

async function NeedsUpdate({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadProject(params);
  const pages = groupByPage(await needsUpdateList(p.id));
  return (
    <div className="space-y-6">
      <PageHeader
        site={p.websiteUrl}
        title="Needs update"
        description={
          pages.length
            ? `${pagesAndFacts(pages)} to fix. These pages on your site say something your own deciding pages contradict, and AI answers repeat it. Fix the page, then re-check it. Most repeated first.`
            : "Pages on your site that contradict your own deciding pages show up here, with what to change."
        }
      />
      <NeedsUpdateList projectId={p.id} pages={pages} />
    </div>
  );
}

export default function Page({ params }: PageProps<"/projects/[id]/needs-update">) {
  return (
    <Suspense fallback={<p className="text-muted">Loading pages that need an update…</p>}>
      <NeedsUpdate params={params} />
    </Suspense>
  );
}
