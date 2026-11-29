import { ArrowUpRight, CircleCheck, ClipboardCopy, RefreshCw } from "lucide-react";
import { recheckPage } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { CopyButton, SubmitButton } from "@/components/client";
import { A, Badge, Empty, label, PageRef, shortUrl, textFragmentUrl, usd } from "@/components/ui";
import { env, parseModelRef, providerConfigured } from "@/env";
import { costUsd } from "@/lib/cost";
import { plural } from "@/lib/display";
import { ASSUME } from "@/lib/estimate";
import { authorityPhrase, corrections, fixNotes, type PageToUpdate } from "@/lib/needs-update-groups";

/**
 * Brand pages that currently state something the deciding page (or your mark) says is wrong,
 * one card per page, most model mentions affected first. Each card reads as a task: which
 * sentence to change, what is correct instead (with its source), and three actions: open the
 * page to edit it, copy a brief for whoever edits it, and re-check once it is changed.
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
  const judge = parseModelRef(env().JUDGE_MODEL);
  const canRecheck = providerConfigured(judge.provider);
  const perCheck = costUsd(judge.provider, judge.model, ASSUME.judge);

  return (
    <ol className="space-y-4">
      {pages.slice(0, limit).map((p) => (
        <li key={p.pageId} id={`page-${p.pageId}`} className="scroll-mt-8 overflow-hidden rounded-[10px] border border-line">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                <Badge kind="conflicting">Out of date</Badge>
                <span>{label(p.pageType)}</span>
                <span className="truncate">{shortUrl(p.pageUrl)}</span>
              </div>
              <h3 className="text-[15px] leading-6 font-semibold">{p.pageTitle || shortUrl(p.pageUrl)}</h3>
              <p className="text-[13px] text-muted">
                States {plural(p.facts, "fact")} that {authorityPhrase(p)} contradict. AI answers repeated {p.facts === 1 ? "it" : "them"}{" "}
                {plural(p.mentions, "time")}.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <a
                href={textFragmentUrl(p.pageUrl, p.sentences[0]?.quote ?? "")}
                target="_blank"
                rel="noreferrer noopener"
                className={buttonClass("primary")}
                title="Opens the page on your site, scrolled to the sentence"
              >
                Open page to edit <ArrowUpRight aria-hidden className="size-3.5" />
              </a>
              <CopyButton text={fixNotes(p)} done="Fix notes copied: paste them into a ticket or a message">
                <ClipboardCopy aria-hidden className="size-3.5" /> Copy fix notes
              </CopyButton>
            </div>
          </div>

          {p.sentences.map((s) => (
            <div key={s.quoteId} className="grid gap-4 border-t border-line p-4 text-[13px] lg:grid-cols-2">
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-bad-fg">Change this sentence</div>
                <blockquote className="rounded-md border-l-2 border-bad bg-bad-bg/50 px-3 py-2 leading-6">&ldquo;{s.quote}&rdquo;</blockquote>
                <A href={`${base}/sources/${p.pageId}?from=needs-update#q-${s.quoteId}`} className="text-xs text-muted">
                  See it in the page text
                </A>
              </div>
              <div className="space-y-3">
                <div className="text-xs font-medium text-ok-fg">What is correct</div>
                {corrections(s).map((c) => (
                  <div key={`${c.url}|${c.quote}`} className="space-y-1.5">
                    {c.quote ? (
                      <>
                        <blockquote className="rounded-md border-l-2 border-ok bg-ok-bg/50 px-3 py-2 leading-6">&ldquo;{c.quote}&rdquo;</blockquote>
                        {c.url && (
                          <div className="flex min-w-0 items-center gap-1 text-xs text-muted">
                            <span className="shrink-0">From</span>
                            <PageRef url={c.url} title={c.title} type={c.pageType} href={c.pageId ? `${base}/sources/${c.pageId}?from=needs-update` : undefined} className="text-xs" />
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-muted">You marked these wrong on Claims; there is no source sentence.</p>
                    )}
                    <ul className="space-y-0.5 text-xs">
                      {c.facts.map((f) => (
                        <li key={f.flagId} className="flex flex-wrap items-baseline gap-x-1.5">
                          <span className="text-bad-fg">Wrong here:</span>
                          <A href={`${base}/claims/${f.propositionId}`}>{f.statement}</A>
                          <span className="text-muted">· {plural(f.mentions, "mention")}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <form
            action={recheckPage.bind(null, projectId, p.pageId)}
            className="flex flex-col gap-2 border-t border-line bg-panel px-4 py-3 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"
          >
            <span>
              {canRecheck
                ? `Changed the page? Re-check fetches it again and checks its ${plural(p.facts, "fact")}${perCheck !== null ? ` (about ${usd(perCheck * p.facts)})` : ""}.`
                : "Re-checking after an edit needs an API key for the fact-check model (JUDGE_MODEL in .env)."}
            </span>
            {canRecheck && (
              <SubmitButton variant="secondary" size="sm" pendingText="Starting…" doneToast="Re-check started. Progress shows in the sidebar.">
                <RefreshCw aria-hidden className="size-3.5" /> Re-check page
              </SubmitButton>
            )}
          </form>
        </li>
      ))}
    </ol>
  );
}
