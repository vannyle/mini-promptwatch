import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { removePage, setPageType } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { SubmitButton } from "@/components/client";
import { A, ago, Badge, day, Empty, Ext, Highlighted, label, PageHeader, STANCE_MARK, when } from "@/components/ui";
import { PAGE_TYPES } from "@/lib/crawl/page-type";
import { GAP } from "@/lib/excerpt-page";
import { plural } from "@/lib/display";
import { isUuid, loadProject } from "@/lib/project";
import { needsUpdateList } from "@/lib/queries";
import { latestChecks } from "@/pipeline/judge-claims";

export const metadata: Metadata = { title: "Page" };

/** Where "back" goes: the page the reader came from, said by the link that opened this one. */
const FROM = {
  "needs-update": { path: "/needs-update", label: "Needs update" },
  sources: { path: "/sources", label: "Cited sources" },
  settings: { path: "/settings#evidence-pages", label: "Evidence pages" },
  claims: { path: "/claims", label: "Claims" },
} as const;

/** How a quote relates to the claim it was found for, as a reader of this page sees it. */
const STANCE_LABEL: Record<string, string> = { supports: "States", contradicts: "Denies", related: "On topic" };
const OUTDATED_MARK = "bg-bad-bg text-inherit underline decoration-bad decoration-wavy decoration-1 underline-offset-[5px]";
const TIER_TEXT: Record<number, string> = {
  1: "Tier 1: pricing, legal and docs pages decide over the rest of the site",
  2: "Tier 2: product, FAQ and other pages decide when no tier 1 page settles a claim",
  3: "Tier 3: blog and changelog pages decide only when nothing above settles a claim",
};

async function PageViewer({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; pageId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await loadProject(params);
  const { pageId } = await params;
  // Opened from a claim (?claim=<propositionId>): its quotes are coloured by its own labels,
  // win where quotes for other claims overlap, and come first in the list.
  const sp = await searchParams;
  const focusProp = typeof sp.claim === "string" && isUuid(sp.claim) ? sp.claim : null;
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
  // Only quotes from each claim's latest check: older checks of the same claim are history.
  const latest = await latestChecks([...new Set(quotes.map((x) => x.propId))]);
  const current = quotes.filter(({ q, propId }) => latest.get(propId)?.id === q.checkId);
  // Each quote is checked again here: the stored text at its offsets must equal it.
  const verified = current.filter(({ q }) => text.slice(q.startOffset, q.endOffset) === q.quote);
  const flags = page.isBrand ? (await needsUpdateList(p.id)).filter((f) => f.pageId === page.id) : [];
  const outdated = new Set(flags.map((f) => f.quoteId));
  const outdatedFacts = new Set(flags.map((f) => f.propositionId)).size;

  const base = `/projects/${p.id}`;
  const from = typeof sp.from === "string" && sp.from in FROM ? FROM[sp.from as keyof typeof FROM] : null;
  const back = focusProp
    ? { href: `${base}/claims/${focusProp}`, label: "Claim" }
    : from
      ? { href: base + from.path, label: from.label }
      : flags.length
        ? { href: `${base}/needs-update`, label: "Needs update" }
        : page.origin === "citation"
          ? { href: `${base}/sources`, label: "Cited sources" }
          : { href: `${base}/claims`, label: "Claims" };

  // The side list: out-of-date sentences first, then what the page states, denies, or only
  // touches on. The claim the reader came from leads its group.
  const groups = [
    { key: "outdated", title: "Out of date", mark: OUTDATED_MARK, items: verified.filter(({ q }) => outdated.has(q.id)) },
    ...(["supports", "contradicts", "related"] as const).map((st) => ({
      key: st,
      title: STANCE_LABEL[st],
      mark: STANCE_MARK[st],
      items: verified.filter(({ q }) => q.stance === st && !outdated.has(q.id)),
    })),
  ]
    .map((g) => ({ ...g, items: [...g.items].sort((a, b) => Number(b.propId === focusProp) - Number(a.propId === focusProp) || a.q.startOffset - b.q.startOffset) }))
    .filter((g) => g.items.length);
  const updated = page.modifiedAt ?? page.lastModified;

  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        title={page.title || page.url}
        description={
          <span className="font-mono text-[12.5px]">
            <Ext href={page.finalUrl ?? page.url} />
          </span>
        }
        actions={
          <a href={page.finalUrl ?? page.url} target="_blank" rel="noreferrer noopener" className={buttonClass("secondary")}>
            Open on site <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <Badge kind={page.isBrand ? "related" : "pending"} dot={false}>
          {page.isBrand ? "Your site" : "Third party"}
        </Badge>
        <span>{label(page.pageType)}</span>
        {page.tier && (
          <span title={TIER_TEXT[page.tier]} className="cursor-help underline decoration-dotted underline-offset-2">
            tier {page.tier}
          </span>
        )}
        {updated && <span>· updated {day(updated)}</span>}
        <span>· fetched {ago(page.fetchedAt)}</span>
        {page.fetchStatus !== "ok" && <Badge kind="error">{page.fetchStatus.replace(/_/g, " ")}</Badge>}
      </div>

      {flags.length > 0 && (
        <div className="flex flex-col gap-3 rounded-[10px] border border-bad/40 bg-bad-bg/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px]">
            <span className="font-medium">This page is out of date.</span> It states {plural(outdatedFacts, "fact")} that your deciding pages contradict;
            the sentences are underlined in red below.
          </p>
          <Link href={`${base}/needs-update#page-${page.id}`} className={`${buttonClass("primary")} shrink-0`}>
            See what to change
          </Link>
        </div>
      )}

      {page.fetchError && <Empty title="This page couldn't be fetched">{page.fetchError}</Empty>}
      {page.probablyClientRendered && (
        <Empty title="Probably rendered in the browser">
          Less than 200 characters of text came back, so this page is probably built in the browser and its text here is incomplete.
        </Empty>
      )}

      <div className={groups.length ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]" : ""}>
        <section aria-label="Page text" className="min-w-0 space-y-3">
          {groups.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span>Highlights:</span>
              {groups.map((g) => (
                <span key={g.key} className="inline-flex items-center gap-1.5">
                  <mark className={`rounded px-1 ${g.mark}`}>{g.title}</mark>
                </span>
              ))}
            </p>
          )}
          <div className="rounded-[10px] border border-line bg-surface p-5 sm:p-6">
            {text ? (
              <div className="max-w-[72ch] whitespace-pre-wrap text-[14px] leading-7">
                <Highlighted
                  text={text}
                  ranges={verified.map(({ q, statement, propId }) => ({
                    start: q.startOffset,
                    end: q.endOffset,
                    className: outdated.has(q.id) ? OUTDATED_MARK : STANCE_MARK[q.stance],
                    title: `${outdated.has(q.id) ? "Out of date" : STANCE_LABEL[q.stance]}${q.asOf === "past" ? " (past)" : ""}: ${statement}`,
                    id: `q-${q.id}`,
                    // Where quotes overlap, the claim you came from wins; otherwise an out-of-date sentence does.
                    focus: focusProp ? propId === focusProp : outdated.has(q.id),
                  }))}
                />
              </div>
            ) : (
              <p className="text-[13px] text-muted">No text was stored for this page.</p>
            )}
          </div>
          {text.includes(GAP) && (
            <p className="text-xs text-muted">This copy keeps only the passages that quotes point at; [&hellip;] marks the cuts. Re-fetching the page brings back its full text.</p>
          )}
        </section>

        {groups.length > 0 && (
          <aside aria-label="Claims found on this page" className="space-y-4 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto">
            <h2 className="text-[13px] font-semibold">
              Found on this page <span className="font-normal text-muted">· {plural(verified.length, "quote")}</span>
            </h2>
            {groups.map((g) => (
              <div key={g.key} className="space-y-1.5">
                <div className="text-xs font-medium text-muted">
                  <mark className={`rounded px-1 ${g.mark}`}>{g.title}</mark> {g.items.length}
                </div>
                <ul className="space-y-1.5 text-[13px]">
                  {g.items.map(({ q, statement, propId }) => (
                    <li key={q.id} className={`rounded-md px-2 py-1.5 ${propId === focusProp ? "bg-selected" : "hover:bg-hover"}`}>
                      <A href={`${base}/claims/${propId}`}>{statement}</A>
                      <div className="mt-0.5 flex gap-2 text-xs text-muted">
                        <a href={`#q-${q.id}`} className="hover:text-foreground hover:underline">
                          Show in text
                        </a>
                        {q.asOf === "past" && <span>· about the past</span>}
                        {propId === focusProp && <span>· the claim you opened</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {current.length !== verified.length && (
              <p className="text-xs text-muted">{plural(current.length - verified.length, "quote")} no longer match the stored text and are not shown.</p>
            )}
          </aside>
        )}
      </div>

      <details className="group rounded-[10px] border border-line">
        <summary className="cursor-pointer list-none px-4 py-3 text-[13px] font-medium hover:bg-panel [&::-webkit-details-marker]:hidden">
          Page details and type
        </summary>
        <div className="space-y-4 border-t border-line p-4 text-[13px]">
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1">
            <dt className="text-muted">Found through</dt>
            <dd>{page.origin === "citation" ? "a model's citation" : page.origin === "manual" ? "added by hand" : page.origin === "claim" ? "a claim's topic" : page.origin}</dd>
            <dt className="text-muted">Published</dt>
            <dd>{day(page.publishedAt)}</dd>
            <dt className="text-muted">Modified</dt>
            <dd>{day(updated)}</dd>
            <dt className="text-muted">In sitemap</dt>
            <dd>{day(page.sitemapLastmod)}</dd>
            <dt className="text-muted">Fetched</dt>
            <dd>
              {when(page.fetchedAt)} · {page.fetchStatus.replace(/_/g, " ")}
              {page.httpStatus ? ` (HTTP ${page.httpStatus})` : ""}
            </dd>
          </dl>
          <div className="flex flex-wrap items-center gap-3">
            <form action={setPageType.bind(null, page.id)} className="flex items-center gap-2">
              <label htmlFor="pageType">Page type</label>
              <select id="pageType" name="pageType" defaultValue={page.pageType} className="input">
                {PAGE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {label(t)}
                  </option>
                ))}
              </select>
              <SubmitButton variant="secondary" pendingText="Saving…" doneToast="Page type saved. Re-check claims for it to change outcomes.">
                Save
              </SubmitButton>
            </form>
            <form action={removePage.bind(null, p.id, page.id)}>
              <SubmitButton variant="ghost" confirm="Remove this page and its evidence quotes?">
                Remove page
              </SubmitButton>
            </form>
          </div>
          <p className="text-xs text-muted">The page type sets the tier, which decides which page wins when pages disagree. Fix it here when the URL rules got it wrong.</p>
        </div>
      </details>
    </div>
  );
}

export default function Page({ params, searchParams }: PageProps<"/projects/[id]/sources/[pageId]">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <PageViewer params={params} searchParams={searchParams} />
    </Suspense>
  );
}
