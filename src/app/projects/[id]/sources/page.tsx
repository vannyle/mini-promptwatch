import type { Metadata } from "next";
import { ArrowUpRight, Link2 } from "lucide-react";
import { SiteLogo } from "@/components/brand";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { A, Badge, Empty, Kpi, KpiStrip, Meter, ModelLabel, PageHeader, pct, Section, Segmented } from "@/components/ui";
import { type CitedSite, type CitedSitePage, type SiteKind } from "@/lib/cited-sources";
import { loadCitedSources } from "@/lib/cited-sources-data";
import { loadProject } from "@/lib/project";
import { modelKey, shownModels } from "@/lib/queries";
import { enabledModels } from "@/pipeline/run-prompts";

export const metadata: Metadata = { title: "Cited sources" };

/**
 * Which websites the models link to when they answer the project's prompts. The pages a model
 * cites shape what it says, so this answers "where do the models get their facts about us?",
 * and the fact check adds "which of those pages repeat something our own site contradicts?".
 */
const VIEWS = ["all", "brand", "competitor", "other"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, string> = { all: "All", brand: "Your site", competitor: "Competitors", other: "Other sites" };
const LIMIT = 20;

function KindBadge({ site }: { site: CitedSite }) {
  if (site.kind === "brand") return <Badge kind="ok">Your site</Badge>;
  if (site.kind === "competitor") return <Badge kind="mixed">Competitor · {site.competitor}</Badge>;
  return null;
}

function PageLink({ projectId, page }: { projectId: string; page: CitedSitePage }) {
  const name = page.title || page.url.replace(/^https?:\/\/(www\.)?/, "");
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {page.pageId && page.fetched ? (
        <A href={`/projects/${projectId}/sources/${page.pageId}?from=sources`} className="truncate">
          {name}
        </A>
      ) : (
        <span className="truncate">{name}</span>
      )}
      <a href={page.url} target="_blank" rel="noreferrer noopener" className="shrink-0 text-subtle hover:text-accent-fg" aria-label={`Open ${name} on its site`}>
        <ArrowUpRight aria-hidden className="size-3.5" />
      </a>
      {page.answers > 1 && <span className="shrink-0 tabular-nums text-subtle">×{page.answers}</span>}
    </span>
  );
}

function Facts({ projectId, site }: { projectId: string; site: CitedSite }) {
  // The brand's own pages are compared with each other on Needs update.
  if (site.kind === "brand")
    return (
      <A href={`/projects/${projectId}/needs-update`} className="text-muted">
        See Needs update
      </A>
    );
  if (!site.agrees && !site.disagrees) return <span className="text-subtle">–</span>;
  return (
    <span className="inline-flex flex-wrap justify-end gap-x-2 tabular-nums">
      {site.disagrees > 0 && <span className="text-bad-fg">{site.disagrees} disagree</span>}
      {site.agrees > 0 && <span className="text-muted">{site.agrees} agree</span>}
    </span>
  );
}

async function Sources({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await loadProject(params);
  const sp = await searchParams;
  // Old link: Needs update used to be a tab here.
  if (sp.tab === "flags") redirect(`/projects/${p.id}/needs-update`);
  const view: View = (VIEWS as readonly string[]).includes(String(sp.view)) ? (sp.view as View) : "all";
  const models = await shownModels(p.id, enabledModels().map((m) => modelKey(m.provider, m.model)));
  const { sites, totals } = await loadCitedSources(p, models);
  const base = `/projects/${p.id}/sources`;

  const header = (
    <PageHeader
      site={p.websiteUrl}
      title="Cited sources"
      description="The websites the models link to in their latest answers. These pages shape what the models say about you: keep your own pages clear, and get outdated pages elsewhere fixed."
    />
  );
  if (!totals.answers)
    return (
      <div className="space-y-6">
        {header}
        <Empty title="No answers yet" icon={Link2}>
          Sources appear once the models have answered your prompts. Press Run → Full check on the overview.
        </Empty>
      </div>
    );
  if (!totals.citations)
    return (
      <div className="space-y-6">
        {header}
        <Empty title="No answer links to a page" icon={Link2}>
          Only answers with web search cite pages. Turn web search on for at least one answer model (see WEB_SEARCH_OFF on the Models page).
        </Empty>
      </div>
    );

  const spreading = sites.filter((s) => s.disagrees > 0).sort((a, b) => b.disagrees - a.disagrees || b.answers - a.answers);
  const inView = sites.filter((s) => view === "all" || s.kind === (view as SiteKind));
  // Most sites are cited once; the long tail opens on request.
  const showAll = sp.all === "1";
  const shown = showAll ? inView : inView.slice(0, LIMIT);
  const viewHref = (v: View, all = false) => {
    const q = new URLSearchParams();
    if (v !== "all") q.set("view", v);
    if (all) q.set("all", "1");
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const maxAnswers = Math.max(1, ...sites.map((s) => s.answers));
  const ofCitations = (n: number) => `${n} of ${totals.citations} citations`;

  return (
    <div className="space-y-8">
      {header}

      <KpiStrip>
        <Kpi title="Answers with sources" value={`${totals.withCitations} of ${totals.answers}`} sub="Only answers with web search link to pages." />
        <Kpi title="Your site" value={pct(totals.brand / totals.citations)} sub={ofCitations(totals.brand)} />
        <Kpi title="Competitors' sites" value={pct(totals.competitor / totals.citations)} sub={ofCitations(totals.competitor)} />
        <Kpi title="Other sites" value={totals.otherSites} sub={`${pct(totals.other / totals.citations)} of citations`} />
      </KpiStrip>

      {spreading.length > 0 && (
        <Section
          title="Cited pages that contradict your site"
          description="Pages the models cite that state something your own site contradicts, or deny something it confirms. Ask the site to update the page, or make your own page say it more clearly."
        >
          <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line">
            {spreading.flatMap((s) =>
              s.pages
                .filter((pg) => pg.disagrees.length)
                .map((pg) => (
                  <li key={pg.url} className="space-y-2 px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0 text-[13px] font-medium">
                        <PageLink projectId={p.id} page={pg} />
                      </div>
                      <span className="text-xs text-muted">
                        {s.host} · cited in {pg.answers} answer{pg.answers === 1 ? "" : "s"}
                      </span>
                    </div>
                    <ul className="space-y-1">
                      {pg.disagrees.map((d) => (
                        <li key={d.propositionId} className="flex items-start gap-2 text-[13px]">
                          <Badge kind="conflicting" dot={false}>
                            {d.says === "states" ? "Says" : "Denies"}
                          </Badge>
                          <A href={`/projects/${p.id}/claims/${d.propositionId}`} className="min-w-0">
                            {d.statement}
                          </A>
                        </li>
                      ))}
                    </ul>
                  </li>
                )),
            )}
          </ul>
        </Section>
      )}

      <Section title="All cited sites" description="Each site the models link to, most cited first. Open a page to read what the fact check found on it.">
        <Segmented
          label="Site views"
          items={VIEWS.map((v) => ({
            href: viewHref(v),
            label: VIEW_LABEL[v],
            count: sites.filter((s) => v === "all" || s.kind === v).length,
            active: v === view,
          }))}
        />
        {shown.length === 0 ? (
          <Empty title="Nothing here">No cited site in this view.</Empty>
        ) : (
          <div className="table-card">
            <table className="table">
              <thead>
                <tr>
                  <th>Site and pages</th>
                  <th className="hidden w-40 sm:table-cell" title="Answers that link to at least one page of the site">
                    Cited in
                  </th>
                  <th className="hidden md:table-cell">By</th>
                  <th className="text-right" title="Facts the fact check found on the site's pages, compared with what your own site settles">
                    Facts vs your site
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.host}>
                    <td className="max-w-0 align-top sm:min-w-72">
                      <div className="flex flex-wrap items-center gap-2">
                        <SiteLogo site={s.host} name={s.host} size={18} />
                        <span className="font-medium">{s.host}</span>
                        <KindBadge site={s} />
                        <span className="text-xs text-muted sm:hidden">
                          {s.answers} answer{s.answers === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="mt-1 space-y-0.5 text-xs text-muted">
                        {s.pages.slice(0, 2).map((pg) => (
                          <PageLink key={pg.url} projectId={p.id} page={pg} />
                        ))}
                        {s.pages.length > 2 && (
                          <details className="group">
                            <summary className="cursor-pointer list-none text-subtle hover:text-foreground [&::-webkit-details-marker]:hidden">
                              <span className="group-open:hidden">{s.pages.length - 2} more pages</span>
                              <span className="hidden group-open:inline">Fewer pages</span>
                            </summary>
                            <div className="mt-0.5 space-y-0.5">
                              {s.pages.slice(2).map((pg) => (
                                <PageLink key={pg.url} projectId={p.id} page={pg} />
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    </td>
                    <td className="hidden align-top sm:table-cell">
                      <div className="flex items-center gap-2">
                        <span className="w-6 text-right tabular-nums">{s.answers}</span>
                        <Meter value={s.answers / maxAnswers} label={`${s.host}: cited in ${s.answers} answers`} highlight={s.kind === "brand"} />
                      </div>
                    </td>
                    <td className="hidden align-top md:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(s.byModel)
                          .sort((a, b) => b[1] - a[1])
                          .map(([m, n]) => (
                            <span key={m} className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-hover px-1.5 text-xs leading-5 text-muted">
                              <ModelLabel model={m} />
                              {n > 1 && <span className="tabular-nums">×{n}</span>}
                            </span>
                          ))}
                      </div>
                    </td>
                    <td className="text-right align-top text-xs">
                      <Facts projectId={p.id} site={s} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {inView.length > shown.length && (
          <A href={viewHref(view, true)} scroll={false} className="inline-block text-[13px] font-medium">
            Show all {inView.length} sites
          </A>
        )}
        <p className="text-xs text-muted">
          From each model&apos;s latest answer to each prompt; a page counts once per answer. A cited page disagrees when it states a claim your own site
          contradicts or denies one your site confirms; your marks on Claims count. Every page the fact check read, with its fetch status and page type,
          is under Settings → Evidence pages.
        </p>
      </Section>
    </div>
  );
}

export default function Page(props: PageProps<"/projects/[id]/sources">) {
  return (
    <Suspense
      fallback={
        <div aria-busy="true" aria-label="Loading cited sources" className="space-y-6">
          <div className="skeleton h-7 w-40" />
          <div className="skeleton h-24 w-full" />
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-10 w-full" />
          ))}
        </div>
      }
    >
      <Sources params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
