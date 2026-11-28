"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { buttonClass } from "@/components/button-class";

/**
 * Shown in place of a page when rendering it or one of its actions fails. The sidebar stays,
 * so people can go elsewhere. In production the message is generic; the reference matches the
 * server log. Forms validate their own input and show those errors inline, so this is for the
 * unexpected: a database that went away, a bug.
 */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <TriangleAlert aria-hidden className="size-6 text-bad" strokeWidth={1.75} />
      <h1 className="text-lg font-semibold">This page couldn&apos;t load</h1>
      <p className="text-[13px] text-muted">
        Something went wrong while loading it. Your saved data is safe. Try again, or go back to your projects.
      </p>
      {digest && <p className="font-mono text-xs text-subtle">Reference: {digest}</p>}
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => retry()} className={buttonClass("primary")}>
          <RotateCcw aria-hidden className="size-3.5" /> Try again
        </button>
        <Link href="/" className={buttonClass("secondary")}>
          All projects
        </Link>
      </div>
    </div>
  );
}
