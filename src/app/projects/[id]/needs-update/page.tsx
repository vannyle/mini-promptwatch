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
            ? `${pagesAndFacts(pages)} to update. Each page states something your authoritative page contradicts; AI engines read both. Most model mentions first.`
            : "Brand pages that contradict your authoritative page show up here."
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
