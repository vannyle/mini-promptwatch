"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A small tooltip for an icon-only element: shown on hover and on keyboard focus, hidden on
 * Escape. It is rendered at the end of <body> with fixed positioning, so table cards and
 * other scrolling boxes can't clip it, and flips below the trigger near the top of the screen.
 * The trigger gets aria-describedby; give it an accessible name too (aria-label).
 */
export function Tooltip({ content, children, className = "", label }: { content: ReactNode; children: ReactNode; className?: string; label: string }) {
  const id = useId();
  const trigger = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; below: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    const h = tip.current?.offsetHeight ?? 28;
    const w = tip.current?.offsetWidth ?? 120;
    const below = r.top < h + 12;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    setPos({ top: below ? r.bottom + 6 : r.top - h - 6, left, below });
  }, [open]);

  return (
    <span
      ref={trigger}
      tabIndex={0}
      aria-label={label}
      aria-describedby={open ? id : undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      className={`inline-flex cursor-default rounded-md focus-visible:outline-2 ${className}`}
    >
      {children}
      {open &&
        createPortal(
          <span
            ref={tip}
            id={id}
            role="tooltip"
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
            className="toast-in pointer-events-none fixed z-50 max-w-xs rounded-md bg-foreground px-2 py-1 text-xs leading-4 text-surface shadow-float"
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
}
