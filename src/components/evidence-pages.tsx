import { desc, eq, sql } from "drizzle-orm";
import { RefreshCw } from "lucide-react";
import { db, schema } from "@/db/client";
import { addPage, runStep } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { A, Badge, day } from "@/components/ui";

/**
 * Settings → Evidence pages: every page the fact check has read, for the person running the
 * tool rather than the reader of the results. Add a page the crawler missed, re-fetch after the
 * site changed, see which pages couldn't be read, and open any page to fix its type.
 */
export async function EvidencePages({ projectId }: { projectId: string }) {
  const pages = await db()
    .select({
      page: schema.pages,
      quotes: sql<number>`(select count(*)::int from evidence_quotes q where q.page_id = pages.id)`,
    })
    .from(schema.pages)
    .where(eq(schema.pages.projectId, projectId))
    .orderBy(desc(schema.pages.isBrand), schema.pages.tier, schema.pages.url);
  const problems = pages.filter(({ page }) => page.fetchStatus !== "ok" || page.probablyClientRendered);
  const href = (id: string) => `/projects/${projectId}/sources/${id}?from=settings`;

  return (
    <div className="space-y-5 rounded-[10px] border border-line p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <form action={addPage.bind(null, projectId)} className="flex min-w-0 flex-1 gap-2">
          <input name="url" type="url" required aria-label="Page URL" placeholder="Add a page by URL" className="input min-w-0 flex-1" />
          <SubmitButton variant="secondary" pendingText="Fetching…">
            Add
          </SubmitButton>
        </form>
        <form action={runStep.bind(null, projectId, "crawl")}>
          <input type="hidden" name="force" value="1" />
          <SubmitButton variant="secondary" pendingText="Starting…" doneToast="Re-fetching every page. Progress shows in the sidebar.">
            <RefreshCw aria-hidden className="size-3.5" /> Re-fetch all
          </SubmitButton>
        </form>
      </div>

      {problems.length > 0 && (
        <div className="space-y-2">
          <p className="text-[13px] font-medium">
            {problems.length} page{problems.length === 1 ? "" : "s"} couldn&apos;t be read
          </p>
          <ul className="space-y-1 text-[13px]">
            {problems.map(({ page }) => (
              <li key={page.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <A href={href(page.id)} className="min-w-0 truncate">
                  {page.title || page.url}
                </A>
                <span className="text-xs text-muted">
                  {page.fetchStatus !== "ok"
                    ? `${page.fetchStatus.replace(/_/g, " ")}${page.httpStatus ? ` ${page.httpStatus}` : ""}`
                    : "probably rendered in the browser, so its text is incomplete"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="group">
        <summary className="cursor-pointer list-none text-[13px] font-medium hover:text-accent-fg [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Show all {pages.length} pages</span>
          <span className="hidden group-open:inline">Hide the pages</span>
        </summary>
        {pages.length === 0 ? (
          <p className="mt-3 text-[13px] text-muted">No pages yet. A full check fetches the brand&apos;s pages.</p>
        ) : (
          <div className="table-card mt-3">
            <table className="table">
              <thead>
                <tr>
                  <th>Page</th>
                  <th>Type</th>
                  <th className="text-right" title="Tier 1 (pricing, legal, docs) decides over tier 2 (product, FAQ), which decides over tier 3 (blog, changelog)">
                    Tier
                  </th>
                  <th className="hidden sm:table-cell">Date</th>
                  <th>Fetch</th>
                  <th className="text-right">Quotes</th>
                </tr>
              </thead>
              <tbody>
                {pages.map(({ page, quotes }) => (
                  <tr key={page.id}>
                    <td className="max-w-0 sm:min-w-64">
                      <A href={href(page.id)} className="block truncate font-medium">
                        {page.title || page.url}
                      </A>
                      <div className="text-xs text-muted">
                        {page.isBrand ? "brand" : "third party"} · {page.origin}
                      </div>
                    </td>
                    <td className="text-muted">{page.pageType}</td>
                    <td className="text-right">{page.tier ?? "–"}</td>
                    <td className="hidden whitespace-nowrap sm:table-cell">{day(page.modifiedAt ?? page.publishedAt ?? page.lastModified ?? page.sitemapLastmod)}</td>
                    <td>
                      <Badge kind={page.fetchStatus === "ok" ? "ok" : page.fetchStatus === "pending" ? "pending" : "error"} title={page.fetchError ?? ""}>
                        {page.fetchStatus.replace(/_/g, " ")}
                      </Badge>
                    </td>
                    <td className="text-right tabular-nums">{quotes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
      <p className="text-xs text-muted">Open a page to read its stored text with the quotes highlighted, or to change its page type when the URL rules got it wrong.</p>
    </div>
  );
}
