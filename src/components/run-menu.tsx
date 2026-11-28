import { ChevronDown, Play } from "lucide-react";
import { runStep } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { MenuDetails, SubmitButton } from "@/components/client";
import { usd } from "@/components/ui";
import { env } from "@/env";
import { estimateRun } from "@/lib/estimate";
import { modelKey } from "@/lib/queries";
import { enabledModels } from "@/pipeline/run-prompts";

/**
 * The run button, with the two kinds of run spelled out before anything starts: answers only,
 * or the full check (answers, then extract, group, fetch evidence and judge). Each shows the
 * number of model calls and an estimated cost from the price table.
 */
export function RunMenu({ projectId, prompts, label = "Run" }: { projectId: string; prompts: number; label?: string }) {
  const models = enabledModels().map((m) => modelKey(m.provider, m.model));
  const e = env();
  const common = { prompts, answerModels: models, searchOff: e.WEB_SEARCH_OFF, extractModel: e.EXTRACT_MODEL, groupModel: e.GROUP_MODEL, judgeModel: e.JUDGE_MODEL };
  const answersOnly = estimateRun({ ...common, full: false });
  const full = estimateRun({ ...common, full: true });
  const disabled = !models.length || !prompts;
  const cost = (c: number | null) => (c === null ? "price not set" : `about ${usd(c)}`);
  const options = [
    {
      step: "full" as const,
      title: "Full check",
      text: "Answers every prompt, then extracts the claims, fetches the brand's pages and checks each claim.",
      est: `${full.answerCalls} answer calls + about ${full.checkCalls} fact-check calls · ${cost(full.cost)}`,
      primary: true,
    },
    {
      step: "run" as const,
      title: "Answers only",
      text: "Asks every prompt on every model and measures mentions. No fact check.",
      est: `${answersOnly.answerCalls} calls (${prompts} prompts × ${models.length} model${models.length === 1 ? "" : "s"}) · ${cost(answersOnly.cost)}`,
      primary: false,
    },
  ];
  return (
    <MenuDetails
      summaryClassName={`${buttonClass("primary")} ${disabled ? "pointer-events-none opacity-50" : ""}`}
      summary={
        <>
          <Play aria-hidden className="size-3.5" /> {label} <ChevronDown aria-hidden className="size-3.5 opacity-70" />
        </>
      }
    >
      <div className="absolute right-0 z-30 mt-1 w-[22rem] max-w-[calc(100vw-2rem)] space-y-1 rounded-lg border border-line bg-surface p-1.5 shadow-float">
        {options.map((o) => (
          <form key={o.step} action={runStep.bind(null, projectId, o.step)} className="space-y-1.5 rounded-md p-2.5 hover:bg-panel">
            <div className="text-[13px] font-medium">{o.title}</div>
            <p className="text-xs text-muted">{o.text}</p>
            <p className="text-xs text-muted tabular-nums">{o.est}</p>
            <SubmitButton variant={o.primary ? "primary" : "secondary"} size="sm" pendingText="Starting…" doneToast={`${o.title} started. Progress shows in the sidebar.`}>
              Start {o.title.toLowerCase()}
            </SubmitButton>
          </form>
        ))}
        <p className="px-2.5 pb-1 text-[11px] text-subtle">Estimates use the price table and typical token counts; a free-tier key costs nothing.</p>
      </div>
    </MenuDetails>
  );
}
