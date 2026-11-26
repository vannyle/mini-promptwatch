import { CircleCheck, Wrench } from "lucide-react";
import { A, Empty, Ext, label } from "@/components/ui";
import type { FlagRow } from "@/lib/queries";

/**
 * Brand pages that currently state something the deciding page (or your mark) says is wrong,
 * most-repeated first. Each item shows the wrong sentence next to the right one.
 */
export function FixesList({ projectId, flags, limit }: { projectId: string; flags: FlagRow[]; limit?: number }) {
  if (!flags.length)
    return (
      <Empty title="Nothing to fix" icon={CircleCheck}>
        No brand page needs an update. A page is flagged when it currently states something that the deciding page (or your mark) says is wrong.
        Past statements and third-party pages are never flagged.
      </Empty>
    );
  const base = `/projects/${projectId}`;
  return (
    <ol className="space-y-3">
      {flags.slice(0, limit).map((f) => (
        <li key={f.flagId} className="space-y-3 rounded-[10px] border border-line p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="font-medium">
              <Wrench aria-hidden className="mr-2 inline size-4 align-[-3px] text-bad" strokeWidth={1.75} />
              <A href={`${base}/sources/${f.pageId}#q-${f.quoteId}`}>{f.pageTitle || f.pageUrl}</A>
              <span className="ml-2 rounded-md bg-hover px-1.5 text-xs font-normal text-muted">{label(f.pageType)}</span>
            </div>
            <span className="text-xs text-muted">
              {f.mentions} model mention{f.mentions === 1 ? "" : "s"} affected
            </span>
          </div>
          <div className="grid gap-3 text-[13px] sm:grid-cols-2">
            <div>
              <div className="text-xs text-muted">This page says</div>
              <blockquote className="mt-1 rounded-md border-l-2 border-bad bg-bad-bg/50 px-3 py-2">&ldquo;{f.quote}&rdquo;</blockquote>
            </div>
            {f.authoritativeQuote && (
              <div>
                <div className="text-xs text-muted">But {f.authoritativeUrl ? <Ext href={f.authoritativeUrl} /> : "the deciding page"} says</div>
                <blockquote className="mt-1 rounded-md border-l-2 border-ok bg-ok-bg/50 px-3 py-2">&ldquo;{f.authoritativeQuote}&rdquo;</blockquote>
              </div>
            )}
          </div>
          <div className="text-xs text-muted">
            {f.reason} · Claim: <A href={`${base}/claims/${f.propositionId}`}>{f.statement}</A>
          </div>
        </li>
      ))}
    </ol>
  );
}
