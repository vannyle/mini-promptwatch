import { CircleCheck, Wrench } from "lucide-react";
import { plural } from "@/lib/display";
import { A, Empty, label, PageRef } from "@/components/ui";
import type { PageToUpdate } from "@/lib/needs-update-groups";

/**
 * Brand pages that currently state something the deciding page (or your mark) says is wrong,
 * one card per page, most model mentions affected first. Each wrong sentence is shown once,
 * with the right answer for every wrong fact it states.
 */
export function NeedsUpdateList({ projectId, pages, limit }: { projectId: string; pages: PageToUpdate[]; limit?: number }) {
  if (!pages.length)
    return (
      <Empty title="Nothing to fix" icon={CircleCheck}>
        No brand page needs an update. A page is flagged when it currently states something that the deciding page (or your mark) says is wrong.
        Past statements and third-party pages are never flagged.
      </Empty>
    );
  const base = `/projects/${projectId}`;
  return (
    <ol className="space-y-3">
      {pages.slice(0, limit).map((p) => (
        <li key={p.pageId} className="space-y-3 rounded-[10px] border border-line p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="font-medium">
              <div className="mb-0.5 text-xs font-medium text-bad-fg">
                Change on your site · {p.facts} wrong fact{p.facts === 1 ? "" : "s"}
              </div>
              <Wrench aria-hidden className="mr-2 inline size-4 align-[-3px] text-bad" strokeWidth={1.75} />
              <A href={`${base}/sources/${p.pageId}`}>{p.pageTitle || p.pageUrl}</A>
              <span className="ml-2 rounded-md bg-hover px-1.5 text-xs font-normal text-muted">{label(p.pageType)}</span>
            </div>
            <span className="text-xs text-muted">
              {p.mentions} model mention{p.mentions === 1 ? "" : "s"} affected
            </span>
          </div>
          {p.sentences.map((s) => (
            <div key={s.quoteId} className="space-y-2 border-t border-line pt-3 text-[13px]">
              <div>
                <div className="text-xs text-muted">Wrong sentence on this page</div>
                <blockquote className="mt-1 rounded-md border-l-2 border-bad bg-bad-bg/50 px-3 py-2">
                  <A href={`${base}/sources/${p.pageId}?claim=${s.facts[0]?.propositionId ?? ""}#q-${s.quoteId}`} className="text-foreground">
                    &ldquo;{s.quote}&rdquo;
                  </A>
                </blockquote>
              </div>
              <ul className="space-y-2">
                {s.facts.map((f) => (
                  <li key={f.flagId} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="text-xs leading-5">
                      <span className="text-muted">Wrong fact: </span>
                      <A href={`${base}/claims/${f.propositionId}`}>{f.statement}</A>
                      <div className="text-muted">
                        {plural(f.mentions, "mention")} · {f.reason}
                      </div>
                    </div>
                    {f.authoritativeQuote && (
                      <div>
                        <div className="flex min-w-0 items-center gap-1 text-xs text-muted">
                          <span className="shrink-0">Deciding page</span>
                          {f.authoritativeUrl && <PageRef url={f.authoritativeUrl} className="text-xs" />}
                        </div>
                        <blockquote className="mt-1 rounded-md border-l-2 border-ok bg-ok-bg/50 px-3 py-2">&ldquo;{f.authoritativeQuote}&rdquo;</blockquote>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </li>
      ))}
    </ol>
  );
}
