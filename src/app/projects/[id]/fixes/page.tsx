import { Suspense } from "react";
import { FixesList } from "@/components/fixes-list";
import { PageHeader } from "@/components/ui";
import { loadProject } from "@/lib/project";
import { needsUpdateList } from "@/lib/queries";

async function Fixes({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadProject(params);
  const flags = await needsUpdateList(p.id);
  return (
    <div className="space-y-6">
      <PageHeader
        site={p.websiteUrl}
        title="Fixes"
        description={
          flags.length
            ? `${flags.length} brand page${flags.length === 1 ? "" : "s"} to update. Each says something your authoritative page contradicts; AI engines read both. Most-repeated first.`
            : "Brand pages that contradict your authoritative page show up here."
        }
      />
      <FixesList projectId={p.id} flags={flags} />
    </div>
  );
}

export default function Page({ params }: PageProps<"/projects/[id]/fixes">) {
  return (
    <Suspense fallback={<p className="text-muted">Loading pages to fix…</p>}>
      <Fixes params={params} />
    </Suspense>
  );
}
