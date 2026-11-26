import { Check, X } from "lucide-react";
import { markClaim } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import type { ClaimRow } from "@/lib/queries";

const KEY = { accurate: "a", inaccurate: "x" } as const;

/** Accurate / Inaccurate toggles. Pressing the active one clears the mark. */
export function MarkButtons({ c, showKeys = false }: { c: Pick<ClaimRow, "claimId" | "mark">; showKeys?: boolean }) {
  return (
    <div className="flex gap-1">
      {(["accurate", "inaccurate"] as const).map((m) => {
        const on = c.mark === m;
        const Icon = m === "accurate" ? Check : X;
        return (
          <form key={m} data-mark={m} action={markClaim.bind(null, c.claimId, on ? null : m)}>
            <SubmitButton
              variant="secondary"
              size="sm"
              pendingText="…"
              title={on ? "Clear your mark" : `Mark ${m}`}
              className={on ? (m === "accurate" ? "!border-ok/50 !bg-ok-bg !text-ok-fg" : "!border-bad/50 !bg-bad-bg !text-bad-fg") : ""}
            >
              <Icon aria-hidden className="size-3.5" />
              {m === "accurate" ? "Accurate" : "Inaccurate"}
              {showKeys && <kbd className="ml-0.5 hidden sm:inline-flex">{KEY[m]}</kbd>}
            </SubmitButton>
          </form>
        );
      })}
    </div>
  );
}
