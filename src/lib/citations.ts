import type { Citation } from "@/db/schema";
import { canonicalUrl } from "./crawl/select-pages";

const URL_RE = /\bhttps?:\/\/[^\s<>()"'\]\[]+[^\s<>()"'\]\[.,;:!?]/g;

/** URLs written inline in an answer (markdown links included). */
export function inlineUrls(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((m) => m[0]);
}

/**
 * Citations from the SDK's sources plus inline URLs: strip utm_* parameters and
 * fragments, remove duplicates, keep the first title seen. Empty is fine.
 */
export function normalizeCitations(sources: Array<{ url: string; title?: string | null }>, answerText = ""): Citation[] {
  const byUrl = new Map<string, Citation>();
  const add = (url: string, title?: string | null) => {
    let u: string;
    try {
      const parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol)) return;
      u = canonicalUrl(parsed.toString());
    } catch {
      return;
    }
    const existing = byUrl.get(u);
    if (!existing) byUrl.set(u, title ? { url: u, title } : { url: u });
    else if (!existing.title && title) existing.title = title;
  };
  for (const s of sources) add(s.url, s.title);
  for (const u of inlineUrls(answerText)) add(u);
  return [...byUrl.values()];
}
