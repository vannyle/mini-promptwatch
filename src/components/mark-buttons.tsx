import { Check, X } from "lucide-react";
import { markClaim } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import type { ClaimRow } from "@/lib/queries";

/**
 * Accurate / Inaccurate toggles. Pressing the active one clears the mark.
 * `compact` (the Claims list) is a two-icon segmented control with tooltips; the keyboard
 * hints live in the shortcut bar. The full version, with words, is used on the claim page.
 */
export function MarkButtons({ c, compact = false }: { c: Pick<ClaimRow, "claimId" | "mark">; compact?: boolean }) {
  const options = (["accurate", "inaccurate"] as const).map((m) => {
    const on = c.mark === m;
    const Icon = m === "accurate" ? Check : X;
    const word = m === "accurate" ? "Accurate" : "Inaccurate";
    const tip = on ? `Clear your mark (${word.toLowerCase()})` : `Mark ${m}`;
    const onClass = m === "accurate" ? "!bg-ok-bg !text-ok-fg" : "!bg-bad-bg !text-bad-fg";
    return { m, on, Icon, word, tip, onClass };
  });
  if (compact)
    return (
      <div role="group" aria-label="Your mark" className="inline-flex rounded-md border border-line p-0.5">
        {options.map(({ m, on, Icon, word, tip, onClass }) => (
          <form key={m} data-mark={m} action={markClaim.bind(null, c.claimId, on ? null : m)}>
            <SubmitButton
              variant="ghost"
              size="sm"
              pendingText=""
              title={tip}
              ariaLabel={word}
              doneToast={on ? "Mark cleared" : `Marked ${m}`}
              pressed={on}
              className={`!h-6 !w-7 !justify-center !px-0 ${on ? onClass : "text-subtle hover:text-foreground"}`}
            >
              <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />
            </SubmitButton>
          </form>
        ))}
      </div>
    );
  return (
    <div role="group" aria-label="Your mark" className="flex gap-1">
      {options.map(({ m, on, Icon, word, tip, onClass }) => (
        <form key={m} data-mark={m} action={markClaim.bind(null, c.claimId, on ? null : m)}>
          <SubmitButton
            variant="secondary"
            size="sm"
            pendingText="…"
            title={tip}
            pressed={on}
            doneToast={on ? "Mark cleared" : `Marked ${m}`}
            className={on ? `${onClass} ${m === "accurate" ? "!border-ok/50" : "!border-bad/50"}` : ""}
          >
            <Icon aria-hidden className="size-3.5" />
            {word}
          </SubmitButton>
        </form>
      ))}
    </div>
  );
}
