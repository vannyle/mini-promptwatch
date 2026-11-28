"use client";

import { ArrowRight, Loader2, Plus, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";
import { applyProjectChanges, autofillProject, createProject } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { toast } from "@/components/toaster";
import { SubmitButton } from "@/components/client";
import { changesFor, fewCompetitorsNote, type Change } from "@/lib/project-autofill";
import { useRouter } from "next/navigation";

type Alias = { text: string; caseSensitive: boolean };
type Competitor = { name: string; domain: string; aliases: string; source?: string };

function AiTag() {
  return (
    <span title="Filled by AI; edit it to make it yours" className="ml-1.5 rounded bg-accent-soft px-1 align-[1px] text-[10px] font-medium text-accent-fg">
      AI
    </span>
  );
}

function Label({ children, htmlFor, ai, help }: { children: React.ReactNode; htmlFor?: string; ai?: boolean; help?: string }) {
  return (
    <div className="grid gap-0.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium">
        {children}
        {ai && <AiTag />}
      </label>
      {help && <p className="text-xs text-muted">{help}</p>}
    </div>
  );
}

/**
 * The New project form. Website first, with "Fill with AI": one model call proposes the name,
 * domains, category, aliases and competitors; each AI-filled field is tagged until edited.
 * Nothing is saved until Create.
 */
export function NewProjectForm({ canAutofill, modelName }: { canAutofill: boolean; modelName: string }) {
  const [website, setWebsite] = useState("");
  const [name, setName] = useState("");
  const [domains, setDomains] = useState("");
  const [category, setCategory] = useState("");
  const [aliases, setAliases] = useState<Alias[]>([{ text: "", caseSensitive: false }]);
  const [competitors, setCompetitors] = useState<Competitor[]>([{ name: "", domain: "", aliases: "" }]);
  const [ai, setAi] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<string | null>(null);
  const [few, setFew] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filling, startFill] = useTransition();
  const touch = (k: string) => setAi((prev) => (prev.has(k) ? new Set([...prev].filter((x) => x !== k)) : prev));

  const fill = () =>
    startFill(async () => {
      setError(null);
      setStatus("Reading the website…");
      const url = website.trim() && !/^https?:\/\//.test(website.trim()) ? `https://${website.trim()}` : website.trim();
      if (url !== website) setWebsite(url);
      const r = await autofillProject(url);
      if (!r.ok) {
        setStatus(null);
        setError(r.error);
        return;
      }
      setName(r.name);
      setDomains(r.brandDomains.join(", "));
      setCategory(r.category);
      setAliases(r.aliases.length ? r.aliases : [{ text: "", caseSensitive: false }]);
      setCompetitors(r.competitors.map((c) => ({ name: c.name, domain: c.domain, aliases: c.aliases.join(", "), source: c.source })));
      setAi(new Set(["name", "domains", "category", "aliases", "competitors"]));
      setFew(fewCompetitorsNote(r.competitors.length));
      setStatus(
        `${r.note ? `${r.note} ` : ""}Read ${r.read.length} page${r.read.length === 1 ? "" : "s"}${r.read.length ? ` (${r.read.map((u) => u.replace(/^https?:\/\/(www\.)?/, "")).join(", ")})` : ""}. Check everything, then Create.`,
      );
    });

  const aliasValue = JSON.stringify(aliases.filter((a) => a.text.trim()));
  const competitorValue = competitors
    .filter((c) => c.name.trim())
    .map((c) => [c.name.trim(), c.domain.trim(), c.aliases.trim()].join(" | ").replace(/( \| )+$/, ""))
    .join("\n");

  return (
    <form action={createProject} className="space-y-6 border-t border-line pt-8">
      <div className="grid gap-1.5">
        <Label htmlFor="websiteUrl" help="Its main website. The brand's own pages are the evidence.">
          Website
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="websiteUrl"
            name="websiteUrl"
            type="url"
            required
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            className="input flex-1"
            placeholder="https://acme.com"
          />
          <button
            type="button"
            onClick={fill}
            disabled={!canAutofill || filling || !website.trim()}
            title={canAutofill ? `Reads the website and asks ${modelName} (one call)` : "Needs a fact-check model with an API key"}
            className={buttonClass("secondary")}
          >
            {filling ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Sparkles aria-hidden className="size-3.5" />}
            Fill with AI
          </button>
        </div>
        <p className="text-xs text-muted">
          {canAutofill
            ? `Fill with AI reads the homepage and up to two linked pages (comparison, pricing, about), respecting robots.txt, and makes one call to ${modelName}.`
            : "Fill with AI needs a fact-check model with an API key (EXTRACT_MODEL in .env). You can fill the form by hand."}
        </p>
        {status && <p className="text-xs text-muted">{status}</p>}
        {error && <p className="rounded-md bg-bad-bg px-3 py-2 text-xs text-bad-fg">Couldn&apos;t fill the form: {error}</p>}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="name" ai={ai.has("name")} help="The brand as people write it.">
          Brand name
        </Label>
        <input id="name" name="name" required maxLength={100} value={name} onChange={(e) => (setName(e.target.value), touch("name"))} className="input" placeholder="Acme" />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="brandDomains" ai={ai.has("domains")} help="Pages on these hosts count as the brand's own site. Defaults to the website's host.">
          Brand domains (optional)
        </Label>
        <input
          id="brandDomains"
          name="brandDomains"
          value={domains}
          onChange={(e) => (setDomains(e.target.value), touch("domains"))}
          className="input"
          placeholder="acme.com, docs.acme.com"
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="category" ai={ai.has("category")} help="The market in a few words. Used to suggest prompts that don't name the brand.">
          Category (optional)
        </Label>
        <input
          id="category"
          name="category"
          maxLength={80}
          value={category}
          onChange={(e) => (setCategory(e.target.value), touch("category"))}
          className="input"
          placeholder="e.g. project management software"
        />
      </div>

      <div className="grid gap-1.5">
        <Label ai={ai.has("aliases")} help="Other names the models might use. Tick case-sensitive for names that are also everyday words.">
          Aliases
        </Label>
        <input type="hidden" name="aliases" value={aliasValue} />
        {aliases.map((a, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              aria-label={`Alias ${i + 1}`}
              maxLength={100}
              value={a.text}
              onChange={(e) => (setAliases(aliases.map((x, j) => (j === i ? { ...x, text: e.target.value } : x))), touch("aliases"))}
              placeholder="Other name, e.g. Acme Cloud"
              className="input min-w-40 flex-1"
            />
            <label className="flex items-center gap-1.5 whitespace-nowrap text-[13px] text-muted">
              <input
                type="checkbox"
                className="accent-[var(--accent)]"
                checked={a.caseSensitive}
                onChange={(e) => (setAliases(aliases.map((x, j) => (j === i ? { ...x, caseSensitive: e.target.checked } : x))), touch("aliases"))}
              />
              Case-sensitive
            </label>
            <button type="button" className={buttonClass("ghost", "sm")} onClick={() => (setAliases(aliases.filter((_, j) => j !== i)), touch("aliases"))}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" className={`${buttonClass("ghost", "sm")} w-fit`} onClick={() => setAliases([...aliases, { text: "", caseSensitive: false }])}>
          <Plus aria-hidden className="size-3.5" /> Add alias
        </button>
      </div>

      <div className="grid gap-1.5">
        <Label
          ai={ai.has("competitors")}
          help="Who buyers compare you with. They make the Market page (leaderboard, share of voice) and the comparison prompts we suggest. 3–6 is plenty."
        >
          Competitors (optional)
        </Label>
        {few && ai.has("competitors") && <p className="w-fit rounded-md bg-warn-bg px-2 py-1 text-xs text-warn-fg">{few}</p>}
        <input type="hidden" name="competitors" value={competitorValue} />
        <div className="hidden grid-cols-[1fr_1fr_1.2fr_auto] gap-2 px-0.5 text-xs text-muted sm:grid">
          <span>Name</span>
          <span>Domain</span>
          <span>Other names (comma separated)</span>
          <span className="w-16" />
        </div>
        {competitors.map((c, i) => {
          const set = (patch: Partial<Competitor>) => (setCompetitors(competitors.map((x, j) => (j === i ? { ...x, ...patch, source: undefined } : x))), touch("competitors"));
          return (
            <div key={i} className="space-y-1">
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-line p-2 sm:grid-cols-[1fr_1fr_1.2fr_auto] sm:border-0 sm:p-0">
                <input aria-label={`Competitor ${i + 1} name`} maxLength={80} value={c.name} onChange={(e) => set({ name: e.target.value })} placeholder="Competitor" className="input" />
                <input aria-label={`Competitor ${i + 1} domain`} maxLength={100} value={c.domain} onChange={(e) => set({ domain: e.target.value })} placeholder="competitor.com" className="input" />
                <input aria-label={`Competitor ${i + 1} other names`} value={c.aliases} onChange={(e) => set({ aliases: e.target.value })} placeholder="optional" className="input" />
                <button type="button" className={buttonClass("ghost", "sm")} onClick={() => (setCompetitors(competitors.filter((_, j) => j !== i)), touch("competitors"))}>
                  Remove
                </button>
              </div>
              {c.source && (
                <p className={`px-0.5 text-xs ${c.source.startsWith("named on") ? "text-muted" : "text-warn-fg"}`}>
                  <AiTag /> {c.source}
                </p>
              )}
            </div>
          );
        })}
        <button type="button" className={`${buttonClass("ghost", "sm")} w-fit`} onClick={() => setCompetitors([...competitors, { name: "", domain: "", aliases: "" }])}>
          <Plus aria-hidden className="size-3.5" /> Add competitor
        </button>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
        <span className="text-xs text-muted">Next: pick suggested prompts, then run.</span>
        <SubmitButton pendingText="Creating…">
          Create project <ArrowRight aria-hidden className="size-3.5" />
        </SubmitButton>
      </div>
    </form>
  );
}

function describe(c: Change): { title: string; detail?: string; warn?: boolean } {
  switch (c.kind) {
    case "competitor":
      return {
        title: `Add competitor ${c.competitor.name}${c.competitor.domain ? ` (${c.competitor.domain})` : ""}`,
        detail: c.competitor.source,
        warn: !c.competitor.named,
      };
    case "alias":
      return { title: `Add alias “${c.alias.text}”${c.alias.caseSensitive ? " (case-sensitive)" : ""}` };
    case "category":
      return { title: c.replaces ? `Change category “${c.replaces}” → “${c.value}”` : `Set category to “${c.value}”` };
    case "name":
      return { title: `Rename “${c.replaces}” → “${c.value}”` };
  }
}

/**
 * Settings: "Suggest with AI" lists proposed changes as checkboxes. Additions are ticked;
 * anything that would replace a value is unticked. Only ticked changes are applied.
 */
export function SuggestChanges({
  projectId,
  website,
  current,
  canAutofill,
  modelName,
}: {
  projectId: string;
  website: string;
  current: { name: string; category: string | null; aliases: string[]; competitors: Array<{ name: string; domain: string | null }> };
  canAutofill: boolean;
  modelName: string;
}) {
  const router = useRouter();
  const [items, setItems] = useState<Array<{ change: Change; ticked: boolean }> | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [applying, startApply] = useTransition();

  const suggest = () =>
    start(async () => {
      setError(null);
      setStatus("Reading the website…");
      const r = await autofillProject(website, projectId);
      if (!r.ok) {
        setStatus(null);
        setError(r.error);
        return;
      }
      const list = changesFor(current, r);
      setItems(list);
      // Count the competitors the project would end up with, so a full list gets no note.
      const few = fewCompetitorsNote(current.competitors.length + list.filter((x) => x.change.kind === "competitor").length);
      setStatus(`${r.note ? `${r.note} ` : ""}${few ? `Competitors: ${few} ` : ""}Read ${r.read.length} page${r.read.length === 1 ? "" : "s"}. ${list.length ? "Tick what to apply." : "Nothing new to suggest."}`);
    });
  const apply = () =>
    startApply(async () => {
      await applyProjectChanges(
        projectId,
        (items ?? []).filter((x) => x.ticked).map((x) => x.change),
      );
      setItems(null);
      setStatus("Applied. Mentions in existing answers were recomputed.");
      toast(`Applied ${ticked} change${ticked === 1 ? "" : "s"}`);
      router.refresh();
    });
  const ticked = (items ?? []).filter((x) => x.ticked).length;

  return (
    <div className="space-y-3 rounded-[10px] border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-[13px] font-medium">
            <Sparkles aria-hidden className="size-4 text-accent" /> Suggest with AI
          </div>
          <p className="text-xs text-muted">
            {canAutofill
              ? `Reads ${website.replace(/^https?:\/\//, "")} and asks ${modelName} (one call) for competitors, aliases and a category. Nothing changes until you apply.`
              : "Needs a fact-check model with an API key (EXTRACT_MODEL in .env)."}
          </p>
        </div>
        <button type="button" onClick={suggest} disabled={!canAutofill || busy} className={buttonClass("secondary", "sm")}>
          {busy ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Sparkles aria-hidden className="size-3.5" />}
          Suggest with AI
        </button>
      </div>
      {status && <p className="text-xs text-muted">{status}</p>}
      {error && <p className="rounded-md bg-bad-bg px-3 py-2 text-xs text-bad-fg">Couldn&apos;t suggest: {error}</p>}
      {items && items.length > 0 && (
        <>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {items.map((x, i) => {
              const d = describe(x.change);
              return (
                <li key={i} className="flex items-start gap-2.5 px-3 py-2 text-[13px]">
                  <input
                    type="checkbox"
                    aria-label={d.title}
                    checked={x.ticked}
                    onChange={(e) => setItems(items.map((y, j) => (j === i ? { ...y, ticked: e.target.checked } : y)))}
                    className="mt-1 accent-[var(--accent)]"
                  />
                  <span className="min-w-0">
                    {d.title}
                    {d.detail && <span className={`block text-xs ${d.warn ? "text-warn-fg" : "text-muted"}`}>{d.detail}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted">Replacements are unticked; existing entries are never removed.</span>
            <button type="button" onClick={apply} disabled={!ticked || applying} className={buttonClass("primary", "sm")}>
              {applying && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
              Apply {ticked} change{ticked === 1 ? "" : "s"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
