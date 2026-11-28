import { eq } from "drizzle-orm";
import { ArrowUpRight, X } from "lucide-react";
import Link from "next/link";
import { db, schema } from "@/db/client";
import { buttonClass } from "@/components/button-class";
import { MarkButtons } from "@/components/mark-buttons";
import { Badge, label, OutcomeBadge, PageRef } from "@/components/ui";
import { plural, verdictReason } from "@/lib/display";
import type { ClaimRow } from "@/lib/queries";
import { latestChecks } from "@/pipeline/judge-claims";

/**
 * Claim summary in a side panel next to the queue (Attio / Sentry style): verdict,
 * explanation, the deciding quotes and the mark buttons. The full page has everything else.
 */
export async function ClaimPanel({ projectId, rows, closeHref }: { projectId: string; rows: ClaimRow[]; closeHref: string }) {
  const first = rows[0];
  const check = (await latestChecks([first.propositionId])).get(first.propositionId) ?? null;
  const quotes = check
    ? await db()
        .select({ q: schema.evidenceQuotes, page: schema.pages })
        .from(schema.evidenceQuotes)
        .innerJoin(schema.pages, eq(schema.evidenceQuotes.pageId, schema.pages.id))
        .where(eq(schema.evidenceQuotes.checkId, check.id))
    : [];
  const verdicts = check
    ? await db()
        .select({ verdict: schema.sourceVerdicts.verdict, isBrand: schema.pages.isBrand, pageType: schema.pages.pageType })
        .from(schema.sourceVerdicts)
        .innerJoin(schema.pages, eq(schema.sourceVerdicts.pageId, schema.pages.id))
        .where(eq(schema.sourceVerdicts.checkId, check.id))
    : [];
  const sorted = quotes
    .sort(
      (a, b) =>
        Number(b.page.id === check?.decidingPageId) - Number(a.page.id === check?.decidingPageId) ||
        Number(b.page.isBrand) - Number(a.page.isBrand) ||
        (a.page.tier ?? 9) - (b.page.tier ?? 9),
    )
    .slice(0, 4);
  const fullHref = `/projects/${projectId}/claims/${first.propositionId}`;

  return (
    <aside aria-label="Claim" className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="text-xs font-medium text-muted">
          {label(first.topic)} · {first.attribute}
        </div>
        <div className="flex items-center gap-1">
          <Link href={fullHref} className={buttonClass("ghost", "sm")}>
            Full page <ArrowUpRight aria-hidden className="size-3.5" />
          </Link>
          <Link href={closeHref} scroll={false} aria-label="Close panel" title="Close (Esc)" className={buttonClass("ghost", "sm")}>
            <X aria-hidden className="size-4" />
          </Link>
        </div>
      </div>
      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        <div className="space-y-2">
          <h2 className="text-base leading-6 font-semibold">{first.statement}</h2>
          {check ? (
            <>
              <OutcomeBadge outcome={check.outcome} leaning={check.leaning} inconsistent={check.brandInconsistent} />
              <p className="text-[13px] text-muted">{verdictReason(check.explanation, verdicts)}</p>
            </>
          ) : (
            <Badge kind="pending">Not checked</Badge>
          )}
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-medium text-muted">How the models said it</h3>
          <ul className="space-y-2">
            {rows.map((c) => (
              <li key={c.claimId} className="space-y-2 rounded-lg border border-line p-3">
                <div className="text-[13px]">{c.canonicalText}</div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted">
                    {c.polarity === "affirms" ? "Affirms" : "Denies"} · {plural(c.mentions, "mention")}
                  </span>
                  <MarkButtons c={c} />
                </div>
              </li>
            ))}
          </ul>
        </div>

        {sorted.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted">Evidence</h3>
            <ul className="space-y-2">
              {sorted.map(({ q, page }) => (
                <li key={q.id} className="space-y-1.5 rounded-lg bg-panel p-3 text-[13px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge kind={q.stance} />
                    {q.asOf === "past" && <Badge kind="past">past</Badge>}
                    {page.id === check?.decidingPageId && <Badge kind="pending" dot={false}>deciding page</Badge>}
                  </div>
                  <blockquote>&ldquo;{q.quote}&rdquo;</blockquote>
                  <PageRef url={page.finalUrl ?? page.url} title={page.title} type={page.pageType} className="text-xs" />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}
