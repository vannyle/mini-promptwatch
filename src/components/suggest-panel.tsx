"use client";

import { Loader2, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { addSuggestedPrompts, researchPromptSuggestions } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { GROUP_HELP, GROUP_LABEL, PROMPT_GROUPS, templatePrompts, withoutExisting, type PromptGroup, type Suggestion } from "@/lib/prompt-suggestions";

type Row = Suggestion & { key: string; source: "template" | "research" };

/**
 * Suggested prompts: instant templates from the brand, competitors and category, plus an
 * optional "Research from the website" (one model call). Tick, edit inline, add in one go.
 */
export function SuggestPanel({
  projectId,
  brand,
  site,
  competitors,
  category: initialCategory,
  existing,
  canResearch,
  closeHref,
}: {
  projectId: string;
  brand: string;
  site: string;
  competitors: string[];
  category: string | null;
  existing: string[];
  canResearch: boolean;
  closeHref: string;
}) {
  const router = useRouter();
  const [category, setCategory] = useState(initialCategory ?? "");
  const [research, setResearch] = useState<Row[]>([]);
  const [edits, setEdits] = useState<Record<string, { text?: string; selected?: boolean }>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [researching, startResearch] = useTransition();
  const [adding, startAdding] = useTransition();

  const templates: Row[] = useMemo(
    () =>
      withoutExisting(templatePrompts({ brand, competitors, category: category || null }), existing).map((s, i) => ({
        ...s,
        key: `t${i}`,
        source: "template" as const,
      })),
    [brand, competitors, category, existing],
  );
  const rows = [...research, ...templates.filter((t) => !research.some((r) => r.text.toLowerCase() === t.text.toLowerCase()))].map((r) => ({
    ...r,
    text: edits[r.key]?.text ?? r.text,
    selected: edits[r.key]?.selected ?? (research.length ? r.source === "research" && r.selected : r.selected),
  }));
  const selected = rows.filter((r) => r.selected && r.text.trim().length >= 3);
  const setAll = (list: Row[], on: boolean) =>
    setEdits((prev) => ({ ...prev, ...Object.fromEntries(list.map((r) => [r.key, { ...prev[r.key], selected: on }])) }));

  const runResearch = () =>
    startResearch(async () => {
      setError(null);
      setStatus(`Reading ${site} and its pricing page…`);
      const r = await researchPromptSuggestions(projectId);
      if (!r.ok) {
        setStatus(null);
        setError(r.error);
        return;
      }
      if (!category) setCategory(r.category);
      setResearch(r.suggestions.map((s, i) => ({ ...s, key: `r${Date.now()}-${i}`, source: "research" as const })));
      setEdits({});
      setStatus(`Read ${r.read.length} page${r.read.length === 1 ? "" : "s"}: ${r.suggestions.length} suggestions for “${r.category}”.`);
    });

  const add = () =>
    startAdding(async () => {
      await addSuggestedPrompts(
        projectId,
        selected.map((r) => ({ text: r.text.trim(), group: r.group })),
        category || undefined,
      );
      router.replace(closeHref, { scroll: false });
    });

  return (
    <section aria-label="Suggested prompts" className="space-y-4 rounded-[10px] border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <Sparkles aria-hidden className="size-4 text-accent" /> Suggested prompts
          </h2>
          <p className="max-w-2xl text-[13px] text-muted">
            Start with 8–15. Discovery prompts measure visibility (they never name {brand}); pricing and feature prompts give the fact check claims to verify.
          </p>
        </div>
        <Link href={closeHref} scroll={false} aria-label="Close suggestions" className={buttonClass("ghost", "sm")}>
          <X aria-hidden className="size-4" />
        </Link>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="grid flex-1 gap-1 text-[13px] font-medium">
          Category
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="e.g. transactional email API"
            className="input font-normal"
          />
        </label>
        {canResearch && (
          <button type="button" onClick={runResearch} disabled={researching} className={buttonClass("secondary")}>
            {researching ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Search aria-hidden className="size-3.5" />}
            Research from the website
          </button>
        )}
      </div>
      <p className="-mt-2 text-xs text-muted">
        The category fills the discovery templates.{" "}
        {canResearch ? "Research reads your homepage and pricing page (respecting robots.txt) and makes one model call." : "Research needs a fact-check model with an API key."}
      </p>
      {status && <p className="text-xs text-muted">{status}</p>}
      {error && <p className="rounded-md bg-bad-bg px-3 py-2 text-xs text-bad-fg">Research failed: {error}</p>}

      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-xs">
          <span className="text-muted">
            {selected.length} of {rows.length} selected
          </span>
          <button type="button" onClick={() => setAll(rows, true)} className="text-accent-fg hover:underline">
            Select all
          </button>
          <button type="button" onClick={() => setAll(rows, false)} className="text-accent-fg hover:underline">
            Clear
          </button>
        </div>
      )}

      <div className="space-y-4">
        {PROMPT_GROUPS.map((g: PromptGroup) => {
          const list = rows.filter((r) => r.group === g);
          if (!list.length) return null;
          return (
            <fieldset key={g} className="space-y-1.5">
              <legend className="flex w-full flex-wrap items-baseline justify-between gap-x-3 text-xs font-medium">
                <span>
                  {GROUP_LABEL[g]} <span className="font-normal text-muted">· {GROUP_HELP[g]}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setAll(list, !list.every((r) => r.selected))}
                  className="font-normal text-accent-fg hover:underline"
                >
                  {list.every((r) => r.selected) ? "Clear group" : "Select group"}
                </button>
              </legend>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {list.map((r) => (
                  <li key={r.key} className="flex items-start gap-2.5 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Add “${r.text}”`}
                      checked={r.selected}
                      onChange={(e) => setEdits({ ...edits, [r.key]: { ...edits[r.key], selected: e.target.checked } })}
                      className="mt-2 accent-[var(--accent)]"
                    />
                    <div className="min-w-0 flex-1">
                      <input
                        value={r.text}
                        onChange={(e) => setEdits({ ...edits, [r.key]: { ...edits[r.key], text: e.target.value } })}
                        className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[13px] hover:border-line focus:border-accent focus:outline-none"
                      />
                      <p className="px-1.5 text-xs text-muted">
                        {r.source === "research" && <span className="mr-1 rounded bg-accent-soft px-1 text-accent-fg">from your site</span>}
                        {r.intent} · {r.reason}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </fieldset>
          );
        })}
        {!rows.length && <p className="text-[13px] text-muted">Every suggestion is already in your prompts.</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <span className="text-xs text-muted">
          {selected.length} of {rows.length} selected{existing.length ? ` · ${existing.length} already tracked` : ""}
        </span>
        <button type="button" onClick={add} disabled={!selected.length || adding} className={buttonClass("primary")}>
          {adding && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
          {selected.length ? `Add ${selected.length} prompt${selected.length === 1 ? "" : "s"}` : "Add prompts"}
        </button>
      </div>
    </section>
  );
}
