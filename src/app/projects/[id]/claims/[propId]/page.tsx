import type { Metadata } from "next";
import { and, desc, eq, inArray } from "drizzle-orm";
import { ChevronRight, RefreshCw } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { runStep } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { MarkButtons } from "@/components/mark-buttons";
import { A, ago, Badge, day, Empty, label, ModelLabel, Mono, OutcomeBadge, PageHeader, PageRef, Section, Segmented, textFragmentUrl, usd, when } from "@/components/ui";
import { plainExcerpt, plural, verdictReason } from "@/lib/display";
import { isUuid, loadProject } from "@/lib/project";
import { claimsWithOutcomes } from "@/lib/queries";
import { invertOutcome } from "@/lib/verdict";

export const metadata: Metadata = { title: "Claim" };

const SOURCE_FILTERS = [
  ["all", "All sources"],
  ["brand", "Brand site"],
  ["third", "Third party"],
] as const;

async function ClaimDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; propId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await loadProject(params);
  const { propId } = await params;
  const sp = await searchParams;
  const src = sp.src === "brand" || sp.src === "third" ? sp.src : "all";
  if (!isUuid(propId)) notFound();
  const [prop] = await db()
    .select()
    .from(schema.propositions)
    .where(and(eq(schema.propositions.id, propId), eq(schema.propositions.projectId, p.id)));
  if (!prop) notFound();

  const claims = (await claimsWithOutcomes(p.id)).filter((c) => c.propositionId === prop.id);
  const mentions = claims.length
    ? await db()
        .select({ m: schema.claimMentions, run: schema.runs })
        .from(schema.claimMentions)
        .innerJoin(schema.runs, eq(schema.claimMentions.runId, schema.runs.id))
        .where(inArray(schema.claimMentions.claimId, claims.map((c) => c.claimId)))
        .orderBy(desc(schema.runs.createdAt))
    : [];
  const checks = await db()
    .select()
    .from(schema.checks)
    .where(eq(schema.checks.propositionId, prop.id))
    .orderBy(desc(schema.checks.startedAt));
  const check = checks.find((c) => c.finishedAt) ?? null;

  const verdicts = check
    ? await db()
        .select({ v: schema.sourceVerdicts, page: schema.pages })
        .from(schema.sourceVerdicts)
        .innerJoin(schema.pages, eq(schema.sourceVerdicts.pageId, schema.pages.id))
        .where(eq(schema.sourceVerdicts.checkId, check.id))
    : [];
  const quotes = check
    ? await db().select().from(schema.evidenceQuotes).where(eq(schema.evidenceQuotes.checkId, check.id))
    : [];
  const flags = check ? await db().select().from(schema.pageFlags).where(eq(schema.pageFlags.checkId, check.id)) : [];
  const flaggedQuoteIds = new Set(flags.map((f) => f.quoteId));
  const sortedVerdicts = [...verdicts].sort(
    (a, b) =>
      Number(b.page.id === check?.decidingPageId) - Number(a.page.id === check?.decidingPageId) ||
      Number(b.page.isBrand) - Number(a.page.isBrand) || (a.page.tier ?? 9) - (b.page.tier ?? 9) || (a.v.verdict === "nothing_relevant" ? 1 : 0) - (b.v.verdict === "nothing_relevant" ? 1 : 0),
  );
  const shownVerdicts = sortedVerdicts.filter(({ page }) => src === "all" || page.isBrand === (src === "brand"));
  const hiddenCount = sortedVerdicts.length - shownVerdicts.length;
  const base = `/projects/${p.id}/claims/${prop.id}`;

  const quotePages = shownVerdicts.filter(({ page }) => quotes.some((q) => q.pageId === page.id));
  // The verdict in one plain sentence plus the pages that carry it, deciding page first. The
  // stored explanation is kept when it gives a rule's reason (e.g. a higher tier that covers the
  // topic but doesn't settle it), since that is the useful part there.
  const decidedPages = sortedVerdicts.filter(({ v }) => v.verdict !== "nothing_relevant");
  const keyPages = (decidedPages.some(({ page }) => page.isBrand) ? decidedPages.filter(({ page }) => page.isBrand) : decidedPages).slice(0, 5);
  const verdictText = verdictReason(
    check?.explanation,
    sortedVerdicts.map(({ page, v }) => ({ isBrand: page.isBrand, pageType: page.pageType, verdict: v.verdict })),
  );

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <PageHeader
          back={{ href: `/projects/${p.id}/claims`, label: "Claims" }}
          title={prop.statement}
          description={
            <>
              {label(prop.topic)} · {prop.attribute}
              {prop.value ? ` · ${prop.value}` : ""}
            </>
          }
          actions={
            <form action={runStep.bind(null, p.id, "judge")}>
              <input type="hidden" name="propositionId" value={prop.id} />
              <SubmitButton variant="secondary" pendingText="Starting…" doneToast="Re-check started">
                <RefreshCw aria-hidden className="size-3.5" /> {check ? "Re-check" : "Check now"}
              </SubmitButton>
            </form>
          }
        />
      </div>

      {/* Highlights first: the verdict and the quotes that decided it. Everything else is collapsed. */}
      <div className="grid grid-cols-1 gap-8 border-t border-line pt-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-8">
          <Section title="Verdict">
            {check ? (
              <div className="space-y-3 rounded-[10px] border border-line p-4">
                <OutcomeBadge outcome={check.outcome} leaning={check.leaning} inconsistent={check.brandInconsistent} />
                <p className="text-[14px] leading-6">{verdictText}</p>
                {keyPages.length > 0 && (
                  <ul className="space-y-1.5 border-t border-line pt-3 text-[13px]">
                    {keyPages.map(({ page, v }) => (
                      <li key={page.id} className="flex min-w-0 items-center gap-2">
                        <Badge kind={v.verdict} />
                        <PageRef url={page.finalUrl ?? page.url} title={page.title} href={`/projects/${p.id}/sources/${page.id}?claim=${propId}`} className="min-w-0 flex-1" />
                        {page.id === check.decidingPageId && <span className="shrink-0 text-xs text-muted">deciding</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {check.error && <p className="text-[13px] text-warn-fg">{check.error}</p>}
                <p className="flex flex-wrap items-center gap-x-1 text-xs text-muted">
                  Checked {ago(check.startedAt)} with <ModelLabel model={check.model} /> · {plural(check.quotesProposed ?? 0, "quote")} proposed,{" "}
                  {check.quotesRejected} rejected · {usd(check.costUsd)}
                </p>
              </div>
            ) : (
              <Empty title="Not checked yet">Press Check now to read the brand&apos;s pages for this claim.</Empty>
            )}
          </Section>

          <Section title="How the models said it">
            <div className="space-y-3">
              {claims.map((c) => (
                <div key={c.claimId} className="space-y-3 rounded-[10px] border border-line p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1.5">
                      <div className="text-xs text-muted">
                        {c.polarity === "affirms" ? "Affirms" : "Denies"} · {plural(c.mentions, "mention")}
                      </div>
                      <OutcomeBadge outcome={c.outcome} leaning={c.leaning} mark={c.mark} />
                      {c.mark && (
                        <div className="text-xs text-muted">
                          {c.outcome === null || c.outcome === "inconclusive"
                            ? "Evidence doesn't settle it."
                            : (c.outcome === "confirmed") === (c.mark === "accurate")
                              ? "Evidence agrees with your mark."
                              : "Evidence disagrees: the quotes say otherwise."}
                        </div>
                      )}
                    </div>
                    <MarkButtons c={c} />
                  </div>
                  <ul className="space-y-2 border-t border-line pt-3 text-[13px]">
                    {mentions
                      .filter((x) => x.m.claimId === c.claimId)
                      .map(({ m, run }) => (
                        <li key={m.id} className="space-y-0.5">
                          <ModelLabel model={`${run.provider}:${run.model}`} className="text-xs text-muted" />
                          <div>
                            &ldquo;{plainExcerpt(m.answerSpan)}&rdquo;{" "}
                            <A href={`/projects/${p.id}/runs/${run.id}#claim-${m.id}`} className="text-accent-fg">
                              answer
                            </A>
                          </div>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </Section>
        </div>

        <Section
          title="Evidence"
          actions={
            sortedVerdicts.length > 0 ? (
              <Segmented
                label="Source filter"
                items={SOURCE_FILTERS.map(([k, name]) => ({ href: k === "all" ? base : `${base}?src=${k}`, label: name, active: k === src }))}
              />
            ) : undefined
          }
        >
          {!check ? (
            <Empty>No pages have been read for this claim yet.</Empty>
          ) : sortedVerdicts.length === 0 ? (
            <Empty title="No matching page">No crawled page matched this claim. Add a page under Settings → Evidence pages, then re-check.</Empty>
          ) : (
            <div className="space-y-5">
              {hiddenCount > 0 && (
                <p className="text-xs text-muted">
                  Showing {shownVerdicts.length} of {sortedVerdicts.length} sources. The filter only changes what you see; the verdict always uses every
                  source.
                </p>
              )}
              {quotePages.length === 0 && <Empty>No quotes from these sources.</Empty>}
              {quotePages.map(({ page, v }) => (
                <div key={page.id} className="space-y-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                    <PageRef url={page.finalUrl ?? page.url} title={page.title} type={page.pageType} className="min-w-0 basis-full sm:basis-auto" />
                    <Badge kind={v.verdict} />
                    {page.id === check.decidingPageId && (
                      <Badge kind="pending" dot={false}>
                        deciding page
                      </Badge>
                    )}
                  </div>
                  <ul className="space-y-2">
                    {quotes
                      .filter((q) => q.pageId === page.id)
                      .map((q) => (
                        <li
                          key={q.id}
                          className={`rounded-lg border-l-2 bg-panel px-3 py-2.5 text-[13px] ${
                            q.stance === "supports" ? "border-ok" : q.stance === "contradicts" ? "border-bad" : "border-info"
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {/* The page's verdict is shown once above; repeat the stance only when this quote differs. */}
                            {(q.asOf === "past" || q.stance !== v.verdict) && <Badge kind={q.stance} />}
                            {q.asOf === "past" && <Badge kind="past">past</Badge>}
                            {q.hint !== "none" && <span className="text-xs text-muted">{label(q.hint)}</span>}
                            {q.matchMethod !== "exact" && (
                              <span
                                className="text-xs text-muted"
                                title="The model's quote differed from the page only in punctuation, case or spacing. The page's own words are shown."
                              >
                                {q.matchMethod === "repaired" ? "matched ignoring case and punctuation" : "matched ignoring quote marks and spacing"}
                              </span>
                            )}
                            {flaggedQuoteIds.has(q.id) && <Badge kind="contradicts">needs update</Badge>}
                          </div>
                          <blockquote className="mt-1.5 text-[14px] leading-6">&ldquo;{q.quote}&rdquo;</blockquote>
                          <div className="mt-1.5 text-xs text-muted">
                            {q.explanation} ·{" "}
                            <a href={textFragmentUrl(page.finalUrl ?? page.url, q.quote)} target="_blank" rel="noreferrer" className="hover:text-accent-fg hover:underline">
                              open on page
                            </a>{" "}
                            · <A href={`/projects/${p.id}/sources/${page.id}?claim=${propId}#q-${q.id}`}>see in stored text</A>
                          </div>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
              <p className="text-xs text-muted">
                Every quote is the exact stored page text at the given offsets. Quotes the model proposed that could not be found on the page were
                dropped.
              </p>

              <details className="group rounded-[10px] border border-line">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-[13px] font-medium hover:bg-panel [&::-webkit-details-marker]:hidden">
                  <ChevronRight aria-hidden className="size-4 text-subtle transition-transform group-open:rotate-90" />
                  All sources read <span className="font-normal text-muted">{shownVerdicts.length}</span>
                </summary>
                <div className="scroll-x border-t border-line px-3 pb-2">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Page</th>
                        <th>Type</th>
                        <th className="text-right">Tier</th>
                        <th>Date</th>
                        <th>Verdict</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownVerdicts.map(({ v, page }) => (
                        <tr key={v.id}>
                          <td>
                            <A href={`/projects/${p.id}/sources/${page.id}?claim=${propId}`}>{page.title || page.url}</A>
                            <div className="text-xs text-muted">
                              {page.isBrand ? "brand site" : "third party"}
                              {page.id === check.decidingPageId ? " · deciding page" : ""}
                            </div>
                          </td>
                          <td className="text-muted">{page.pageType}</td>
                          <td className="text-right">{page.tier ?? "—"}</td>
                          <td className="whitespace-nowrap text-muted">{day(page.modifiedAt ?? page.publishedAt ?? page.lastModified ?? page.sitemapLastmod)}</td>
                          <td>
                            <Badge kind={v.verdict} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          )}
        </Section>
      </div>

      <details className="group rounded-[10px] border border-line">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[13px] font-medium hover:bg-panel [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-4 text-subtle transition-transform group-open:rotate-90" />
          Check history <span className="font-normal text-muted">{checks.length}</span>
        </summary>
        <div className="border-t border-line p-4">
          {checks.length === 0 ? (
            <Empty>No checks yet.</Empty>
          ) : (
            <div className="table-card">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Outcome</th>
                    <th>Model</th>
                    <th className="text-right">Quotes (rejected)</th>
                    <th className="text-right">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {checks.map((c) => (
                    <tr key={c.id}>
                      <td className="whitespace-nowrap">{when(c.startedAt)}</td>
                      <td>
                        {c.finishedAt ? <OutcomeBadge outcome={c.outcome} leaning={c.leaning} /> : <span className="text-muted">running</span>}
                        {c.error && <div className="text-xs text-warn-fg">{c.error}</div>}
                      </td>
                      <td>
                        <ModelLabel model={c.model} />
                      </td>
                      <td className="text-right">
                        {c.quotesProposed} ({c.quotesRejected})
                      </td>
                      <td className="text-right">
                        <Mono>{usd(c.costUsd)}</Mono>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted">
                Outcomes are for the affirmative proposition; a claim that denies it gets the inverse (
                {claims.map((c) => `${c.polarity}: ${label(invertOutcome(check?.outcome ?? null, c.polarity) ?? "not checked")}`).join(", ")}).
              </p>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

export default function Page({ params, searchParams }: PageProps<"/projects/[id]/claims/[propId]">) {
  return (
    <Suspense
      fallback={
        <div aria-busy="true" aria-label="Loading the claim" className="space-y-6">
          <div className="skeleton h-7 w-2/3" />
          <div className="skeleton h-40 w-full" />
        </div>
      }
    >
      <ClaimDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}
