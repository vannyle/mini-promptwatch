import type { Metadata } from "next";
import { SearchX } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/button-class";

export const metadata: Metadata = { title: "Not found" };

/** Unknown URLs and projects, claims or pages that no longer exist. */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <SearchX aria-hidden className="size-6 text-subtle" strokeWidth={1.75} />
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="text-[13px] text-muted">This page doesn&apos;t exist, or what it showed was deleted.</p>
      <Link href="/" className={`${buttonClass("secondary")} mt-2`}>
        All projects
      </Link>
    </div>
  );
}
