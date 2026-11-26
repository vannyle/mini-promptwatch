import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { removePage, setPageType } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { A, Badge, day, Empty, Ext, Highlighted, PageHeader, STANCE_MARK, when } from "@/components/ui";
import { PAGE_TYPES } from "@/lib/crawl/page-type";
import { isUuid, loadProject } from "@/lib/project";

async function PageViewer({ params }: { params: Promise<{ id: string; pageId: string }> }) {
  const p = await loadProject(params);
  const { pageId } = await params;
  if (!isUuid(pageId)) notFound();
  const [page] = await db()
    .select()
    .from(schema.pages)
    .where(and(eq(schema.pages.id, pageId), eq(schema.pages.projectId, p.id)));
  if (!page) notFound();
  const quotes = await db()
    .select({ q: schema.evidenceQuotes, statement: schema.propositions.statement, propId: schema.propositions.id })
    .from(schema.evidenceQuotes)
    .innerJoin(schema.checks, eq(schema.evidenceQuotes.checkId, schema.checks.id))
    .innerJoin(schema.propositions, eq(schema.checks.propositionId, schema.propositions.id))
    .where(eq(schema.evidenceQuotes.pageId, page.id));
  const text = page.text ?? "";
  // Each quote is checked again here: the stored text at its offsets must equal it.
  const verified = quotes.filter(({ q }) => text.slice(q.startOffset, q.endOffset) === q.quote);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <PageHeader
          back={{ href: `/projects/${p.id}/sources`, label: "Sources" }}
          title={page.title || page.url}
          description={
            <span className="font-mono text-[12.5px]">
              <Ext href={page.finalUrl ?? page.url} />
            </span>
          }
        />
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <span>{page.isBrand ? "brand site" : "third party"}</span>
          <span>· tier {page.tier ?? "—"}</span>
          <span>· published {day(page.publishedAt)}</span>
          <span>· modified {day(page.modifiedAt ?? page.lastModified)}</span>
          <span>· sitemap {day(page.sitemapLastmod)}</span>
          <span>· fetched {when(page.fetchedAt)}</span>
          <Badge kind={page.fetchStatus === "ok" ? "ok" : "error"}>{page.fetchStatus.replace(/_/g, " ")}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <form action={setPageType.bind(null, page.id)} className="flex items-center gap-2 text-[13px]">
            <label htmlFor="pageType">Page type</label>
            <select id="pageType" name="pageType" defaultValue={page.pageType} className="input">
              {PAGE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <SubmitButton variant="secondary" pendingText="Saving…">
              Save
            </SubmitButton>
          </form>
          <form action={removePage.bind(null, p.id, page.id)}>
            <SubmitButton variant="ghost" confirm="Remove this page and its evidence quotes?">
              Remove page
            </SubmitButton>
          </form>
        </div>
        <p className="text-xs text-muted">Changing the type changes the tier. Re-check claims for it to affect outcomes.</p>
      </div>

      {page.fetchError && <Empty title="Fetch failed">{page.fetchError}</Empty>}
      {page.probablyClientRendered && (
        <Empty title="Probably rendered in the browser">Less than 200 characters of text: this page is probably rendered in the browser, so plain fetching misses its content.</Empty>
      )}

      {verified.length > 0 && (
        <div className="space-y-2 text-[13px]">
          <div className="font-medium">
            {verified.length} quote(s) highlighted{quotes.length !== verified.length ? ` (${quotes.length - verified.length} no longer match)` : ""}
          </div>
          <ul className="space-y-1">
            {verified.map(({ q, statement, propId }) => (
              <li key={q.id}>
                <a href={`#q-${q.id}`} className="text-accent-fg hover:underline">
                  {q.stance}
                  {q.asOf === "past" ? " (past)" : ""}
                </a>{" "}
                for <A href={`/projects/${p.id}/claims/${propId}`}>{statement}</A>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2 className="border-t border-line pt-8 text-[15px] font-semibold">Stored text</h2>
      <div className="whitespace-pre-wrap rounded-[10px] border border-line bg-panel p-5 font-mono text-[12.5px] leading-6">
        {text ? (
          <Highlighted
            text={text}
            ranges={verified.map(({ q, statement }) => ({
              start: q.startOffset,
              end: q.endOffset,
              className: STANCE_MARK[q.stance],
              title: `${q.stance}${q.asOf === "past" ? ", past" : ""}: ${statement}`,
              id: `q-${q.id}`,
            }))}
          />
        ) : (
          <span className="text-muted">No stored text.</span>
        )}
      </div>
    </div>
  );
}

export default function Page({ params }: PageProps<"/projects/[id]/sources/[pageId]">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <PageViewer params={params} />
    </Suspense>
  );
}
