import type { Metadata } from "next";
import { Suspense } from "react";
import { ClaimPanel } from "@/components/claim-panel";
import { SidePanel, TriageKeys } from "@/components/client";
import { MarkButtons } from "@/components/mark-buttons";
import { ModelMark } from "@/components/brand";
import { A, Empty, label, OutcomeBadge, PageHeader, Pager, Segmented } from "@/components/ui";
import { pageOf, paginate } from "@/lib/paginate";
import { isUuid, loadProject } from "@/lib/project";
import { claimsWithOutcomes, type ClaimRow } from "@/lib/queries";

export const metadata: Metadata = { title: "Claims" };

/**
 * Claims as a review queue. The default view holds what still needs a human: claims you
 * have not marked whose evidence does not confirm them, worst and most repeated first.
 * Opening a claim shows it in a side panel, so the queue stays in view.
 */
const VIEWS = ["review", "confirmed", "conflicting", "inconclusive", "unchecked", "marked", "all"] as const;
type View = (typeof VIEWS)[number];
const PAGE_SIZE = 30;

const VIEW_LABEL: Record<View, string> = {
  review: "Needs review",
  confirmed: "Confirmed",
  conflicting: "Conflicting",
  inconclusive: "Inconclusive",
  unchecked: "Not checked",
  marked: "Marked by you",
  all: "All",
};

const inView = (v: View) => (c: ClaimRow) => {
  switch (v) {
    case "review":
      return !c.mark && c.outcome !== "confirmed";
    case "unchecked":
      return !c.outcome;
    case "marked":
      return !!c.mark;
    case "all":
      return true;
    default:
      return !!c.outcome && c.effective === v;
  }
};

/** Lower is more urgent: contradicted, then a lean, then undecided, then not checked. */
function urgency(c: ClaimRow): number {
  if (c.effective === "conflicting") return 0;
  if (c.outcome === "inconclusive" && c.leaning) return 1;
  if (c.outcome === "inconclusive") return 2;
  if (!c.outcome) return 3;
  return 4;
}

async function Claims({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await loadProject(params);
  const sp = await searchParams;
  // `?outcome=` is the old parameter; keep old links working.
  const askedView = String(sp.view ?? sp.outcome ?? "review");
  const view: View = (VIEWS as readonly string[]).includes(askedView) ? (askedView as View) : "review";
  const openId = typeof sp.open === "string" && isUuid(sp.open) ? sp.open : null;
  const all = await claimsWithOutcomes(p.id);
  const base = `/projects/${p.id}/claims`;
  const asked = Number(sp.page ?? 1);
  // The page stays in every link on it (open a claim, close the panel), and resets when the view changes.
  const viewHref = (v: View, open?: string, pg = 1) => {
    const q = new URLSearchParams();
    if (v !== "review") q.set("view", v);
    if (pg > 1) q.set("page", String(pg));
    if (open) q.set("open", open);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };

  const header = (
    <PageHeader
        site={p.websiteUrl}
      title="Claims"
      description="Every fact the models stated about the brand, checked against its own pages. Review the ones the evidence doesn't confirm."
    />
  );
  if (!all.length)
    return (
      <div className="space-y-6">
        {header}
        <Empty title="No claims yet">They appear after the answers are extracted and grouped. Press Run → Full check on the overview.</Empty>
      </div>
    );

  const claims = all.filter(inView(view)).sort((a, b) => urgency(a) - urgency(b) || b.mentions - a.mentions);
  // A link that opens a claim without a page (⌘K, a claim's back link, Cited sources) lands on the page that holds it.
  const openAt = openId && sp.page === undefined ? claims.findIndex((c) => c.propositionId === openId) : -1;
  const paged = paginate(claims, pageOf(openAt, PAGE_SIZE, asked), PAGE_SIZE);
  const closeHref = viewHref(view, undefined, paged.page);
  const openRows = openId ? all.filter((c) => c.propositionId === openId) : [];

  // Same topic and attribute with different values: the models disagree with each other.
  const valuesByAttr = new Map<string, Set<string>>();
  for (const c of all) {
    if (!c.value) continue;
    const k = `${c.topic}\u0000${c.attribute}`;
    (valuesByAttr.get(k) ?? valuesByAttr.set(k, new Set()).get(k)!).add(c.value);
  }
  const disagreement = (c: ClaimRow) => {
    const vals = valuesByAttr.get(`${c.topic}\u0000${c.attribute}`);
    return vals && vals.size > 1 ? [...vals] : null;
  };

  return (
    <div className="space-y-6">
      {header}
      <Segmented
        label="Claim views"
        items={VIEWS.map((v) => ({ href: viewHref(v), label: VIEW_LABEL[v], count: all.filter(inView(v)).length, active: v === view }))}
      />

      <div className={openRows.length ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]" : ""}>
        <div className="min-w-0">
          {claims.length === 0 ? (
            <Empty title={view === "review" ? "All caught up" : "Nothing here"}>
              {view === "review"
                ? "Every claim is confirmed by the evidence or marked by you."
                : "No claims in this view."}
            </Empty>
          ) : (
            <TriageKeys closeHref={openRows.length ? closeHref : undefined}>
              <div className="table-card">
                <table className="table">
                  <thead>
                    <tr>
                      <th className="hidden sm:table-cell">Status</th>
                      <th>Claim</th>
                      {!openRows.length && <th className="hidden sm:table-cell">Said by</th>}
                      <th className="hidden text-right sm:table-cell">Mentions</th>
                      <th className="text-right">Your mark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.items.map((c) => {
                      const href = viewHref(view, c.propositionId, paged.page);
                      const disagree = disagreement(c);
                      const isOpen = c.propositionId === openId;
                      return (
                        <tr
                          key={c.claimId}
                          data-triage-row
                          data-href={href}
                          data-open={isOpen ? "true" : undefined}
                          className={`group/row data-[active=true]:[&>td]:bg-hover data-[active=true]:[&>td:first-child]:shadow-[inset_2px_0_0_var(--accent)] ${
                            isOpen ? "[&>td]:bg-selected" : ""
                          }`}
                        >
                          <td className="hidden whitespace-nowrap align-top !pt-2.5 sm:table-cell">
                            <OutcomeBadge outcome={c.outcome} leaning={c.leaning} inconsistent={c.brandInconsistent} />
                          </td>
                          <td className="align-top sm:min-w-64">
                            {/* On phones the status column folds into the claim cell. */}
                            <div className="mb-1 sm:hidden">
                              <OutcomeBadge outcome={c.outcome} leaning={c.leaning} inconsistent={c.brandInconsistent} />
                            </div>
                            <A href={href} scroll={false} className="font-medium">
                              {c.canonicalText}
                            </A>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                              <span>
                                {label(c.topic)} · {c.attribute}
                              </span>
                              {disagree && (
                                <span className="rounded bg-warn-bg px-1.5 text-warn-fg">models disagree: {disagree.join(" vs ")}</span>
                              )}
                              {c.polarity === "denies" && <span>denies: {c.statement}</span>}
                            </div>
                            {c.checkError && <div className="mt-0.5 text-xs text-warn-fg">{c.checkError}</div>}
                          </td>
                          {!openRows.length && (
                            <td className="hidden align-top sm:table-cell">
                              <div className="flex items-center gap-2.5 whitespace-nowrap">
                                {Object.entries(c.byModel)
                                  .sort((a, b) => b[1] - a[1])
                                  .map(([m, n]) => (
                                    <ModelMark key={m} model={m} count={n} />
                                  ))}
                              </div>
                            </td>
                          )}
                          <td className="hidden text-right align-top sm:table-cell">{c.mentions}</td>
                          <td className="text-right align-top">
                            <MarkButtons c={c} compact />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mt-3">
                <Pager
                  page={paged.page}
                  pageCount={paged.pageCount}
                  from={paged.from}
                  to={paged.to}
                  total={paged.total}
                  noun="claims"
                  label="Claim pages"
                  href={(n) => viewHref(view, undefined, n)}
                />
              </div>
            </TriageKeys>
          )}
          <p className="mt-4 text-xs text-muted">
            A claim is one fact as the models stated it; &quot;has no free plan&quot; is checked against the same proposition as &quot;has a free
            plan&quot;, with the outcome inverted. Your mark replaces the evidence outcome in the score and on Needs update.
          </p>
        </div>

        {openRows.length > 0 && (
          <SidePanel label="Claim" className="panel-in fixed inset-0 z-40 bg-surface lg:sticky lg:inset-auto lg:top-6 lg:z-auto lg:h-[calc(100dvh-3rem)] lg:overflow-hidden lg:rounded-[10px] lg:border lg:border-line lg:shadow-float">
            <ClaimPanel projectId={p.id} rows={openRows} closeHref={closeHref} />
          </SidePanel>
        )}
      </div>

      {claims.length > 0 && (
        <div className="sticky bottom-0 z-10 -mx-4 hidden items-center gap-5 border-t border-line bg-surface/90 px-4 py-2 text-xs text-muted backdrop-blur sm:flex md:-mx-8 md:px-8">
          <span className="inline-flex items-center gap-1.5">
            <kbd>j</kbd>
            <kbd>k</kbd> move
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd>↵</kbd> open
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd>a</kbd> accurate
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd>x</kbd> inaccurate
          </span>
          {openRows.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <kbd>esc</kbd> close
            </span>
          )}
          <span>
            {view === "review"
              ? "· marked claims move to Marked by you, where a mark can be cleared"
              : "· press a mark again to clear it"}
          </span>
        </div>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/projects/[id]/claims">) {
  return (
    <Suspense
      fallback={
        <div aria-busy="true" aria-label="Loading claims" className="space-y-6">
          <div className="skeleton h-7 w-32" />
          <div className="skeleton h-8 w-[28rem] max-w-full" />
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-10 w-full" />
          ))}
        </div>
      }
    >
      <Claims params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
