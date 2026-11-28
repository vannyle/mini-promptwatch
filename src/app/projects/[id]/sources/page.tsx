import type { Metadata } from "next";
import { desc, eq, sql } from "drizzle-orm";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { addPage, runStep } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { redirect } from "next/navigation";
import { Globe, RefreshCw } from "lucide-react";
import { A, Badge, day, Empty, PageHeader } from "@/components/ui";
import { loadProject } from "@/lib/project";

export const metadata: Metadata = { title: "Sources" };

async function Sources({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await loadProject(params);
  const sp = await searchParams;
  if (sp.tab === "flags") redirect(`/projects/${p.id}/needs-update`);
  return <Pages projectId={p.id} site={p.websiteUrl} />;
}

async function Pages({ projectId, site }: { projectId: string; site: string }) {
  const pages = await db()
    .select({
      page: schema.pages,
      words: sql<number>`coalesce(array_length(regexp_split_to_array(trim(${schema.pages.text}), '\\s+'), 1), 0)`,
      quotes: sql<number>`(select count(*)::int from evidence_quotes q where q.page_id = pages.id)`,
    })
    .from(schema.pages)
    .where(eq(schema.pages.projectId, projectId))
    .orderBy(desc(schema.pages.isBrand), schema.pages.tier, schema.pages.url);
  return (
    <div className="space-y-6">
      <PageHeader
        site={site}
        title="Sources"
        description="Pages read as evidence, brand site first. The tier comes from the page type and decides which page wins."
        actions={
          <form action={runStep.bind(null, projectId, "crawl")}>
            <input type="hidden" name="force" value="1" />
            <SubmitButton variant="secondary" pendingText="Starting…">
              <RefreshCw aria-hidden className="size-3.5" /> Re-fetch all
            </SubmitButton>
          </form>
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <form action={addPage.bind(null, projectId)} className="flex max-w-xl flex-1 gap-2">
          <input name="url" type="url" required placeholder="Add a page by URL" className="input flex-1" />
          <SubmitButton variant="secondary" pendingText="Fetching…">
            Add
          </SubmitButton>
        </form>
      </div>
      {pages.length === 0 ? (
        <Empty title="No pages yet" icon={Globe}>A full check fetches the brand&apos;s pages, or add a URL above.</Empty>
      ) : (
        <div className="table-card">
          <table className="table">
            <thead>
              <tr>
                <th>Page</th>
                <th>Type</th>
                <th className="text-right">Tier</th>
                <th>Date</th>
                <th>Fetch</th>
                <th className="text-right">Words</th>
                <th className="text-right">Quotes</th>
              </tr>
            </thead>
            <tbody>
              {pages.map(({ page, words, quotes }) => (
                <tr key={page.id}>
                  <td className="min-w-72">
                    <A href={`/projects/${projectId}/sources/${page.id}`} className="font-medium">{page.title || page.url}</A>
                    <div className="text-xs text-muted">
                      {page.isBrand ? "brand" : "third party"} · {page.origin}
                      {page.probablyClientRendered ? " · probably rendered in the browser" : ""}
                    </div>
                  </td>
                  <td className="text-muted">{page.pageType}</td>
                  <td className="text-right">{page.tier ?? "—"}</td>
                  <td className="whitespace-nowrap">{day(page.modifiedAt ?? page.publishedAt ?? page.lastModified ?? page.sitemapLastmod)}</td>
                  <td>
                    <Badge kind={page.fetchStatus === "ok" ? "ok" : page.fetchStatus === "pending" ? "pending" : "error"} title={page.fetchError ?? ""}>
                      {page.fetchStatus.replace(/_/g, " ")}
                      {page.httpStatus && page.fetchStatus !== "ok" ? ` ${page.httpStatus}` : ""}
                    </Badge>
                  </td>
                  <td className="text-right">{page.text ? words : "—"}</td>
                  <td className="text-right">{quotes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/projects/[id]/sources">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <Sources params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
