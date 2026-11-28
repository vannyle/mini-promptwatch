"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";

type Toast = { id: number; text: string; tone: "ok" | "error" };
const EVENT = "mpw:toast";

/**
 * One feedback pattern for the whole app: a short message at the bottom of the screen after
 * an action (a mark saved, settings applied, a run started), read out by screen readers
 * through a polite live region. Call toast() from any client component.
 */
export function toast(text: string, tone: Toast["tone"] = "ok") {
  window.dispatchEvent(new CustomEvent<Omit<Toast, "id">>(EVENT, { detail: { text, tone } }));
}

let next = 1;

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const { text, tone } = (e as CustomEvent<Omit<Toast, "id">>).detail;
      const id = next++;
      // Keep at most three; each one leaves after four seconds.
      setItems((xs) => [...xs.slice(-2), { id, text, tone }]);
      window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4000);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
      {items.map((t) => (
        <div
          key={t.id}
          className="toast-in pointer-events-auto flex max-w-md items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-[13px] text-foreground shadow-float"
        >
          {t.tone === "ok" ? (
            <CircleCheck aria-hidden className="size-4 shrink-0 text-ok" />
          ) : (
            <CircleAlert aria-hidden className="size-4 shrink-0 text-bad" />
          )}
          {t.text}
        </div>
      ))}
    </div>
  );
}
