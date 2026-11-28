"use client";

import { Search } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { runStep } from "@/app/actions";
import { applyTheme, type ShellProject } from "@/components/client";
import { toast } from "@/components/toaster";
import { searchCommands, type CommandItem } from "@/lib/command-search";

const OPEN_EVENT = "mpw:command-menu";

/** Opens the menu from anywhere (the sidebar's search button). */
export function openCommandMenu() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const PAGES: Array<[string, string, string]> = [
  ["", "Overview", "dashboard home"],
  ["/prompts", "Answers", "prompts grid"],
  ["/market", "Market", "share of voice competitors leaderboard"],
  ["/sources", "Cited sources", "sources citations links sites"],
  ["/claims", "Claims", "review queue facts"],
  ["/needs-update", "Needs update", "fix pages wrong"],
  ["/settings", "Settings", "competitors aliases brand evidence pages fetch"],
];

type Action = { kind: "go"; href: string } | { kind: "run" } | { kind: "theme"; value: "light" | "dark" | "system" };

/**
 * ⌘K / Ctrl+K command menu: projects, the current project's pages, its claims, and actions.
 * A modal <dialog> (focus stays inside, Esc closes, focus returns to where it was) with a
 * combobox input driving a listbox: ↑/↓ move, Enter runs, the active option is announced
 * through aria-activedescendant.
 */
export function CommandMenu({ projects }: { projects: ShellProject[] }) {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const projectId = params?.id && projects.some((p) => p.id === params.id) ? params.id : undefined;
  const project = projects.find((p) => p.id === projectId);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [claims, setClaims] = useState<{ projectId: string; list: Array<{ id: string; statement: string }> } | null>(null);
  const listId = useId();

  const open = useCallback(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setActive(0);
    d.showModal();
    input.current?.focus();
  }, []);
  const close = useCallback(() => dialog.current?.close(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) close();
        else open();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, open);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, open);
    };
  }, [open, close]);

  // Claims of the current project load the first time the menu opens on that project.
  const loadClaims = useCallback(() => {
    if (!projectId || claims?.projectId === projectId) return;
    fetch(`/api/projects/${projectId}/claims`)
      .then((r) => (r.ok ? r.json() : { claims: [] }))
      .then((j: { claims: Array<{ id: string; statement: string }> }) => setClaims({ projectId, list: j.claims }))
      .catch(() => setClaims({ projectId, list: [] }));
  }, [projectId, claims?.projectId]);

  const { items, actions } = useMemo(() => {
    const items: CommandItem[] = [];
    const actions = new Map<string, Action>();
    const add = (item: CommandItem, action: Action) => {
      items.push(item);
      actions.set(item.id, action);
    };
    if (project) {
      for (const [path, name, kw] of PAGES)
        add({ id: `page:${path}`, group: project.name, label: name, keywords: kw }, { kind: "go", href: `/projects/${project.id}${path}` });
      add({ id: "action:run", group: "Actions", label: `Run a full check on ${project.name}`, keywords: "start answers prompts" }, { kind: "run" });
    }
    add({ id: "action:new", group: "Actions", label: "New project", keywords: "create add brand" }, { kind: "go", href: "/projects/new" });
    for (const t of ["light", "dark", "system"] as const)
      add({ id: `theme:${t}`, group: "Actions", label: `Theme: ${t.charAt(0).toUpperCase()}${t.slice(1)}`, keywords: "appearance mode colour color" }, { kind: "theme", value: t });
    for (const p of projects)
      if (p.id !== projectId) add({ id: `project:${p.id}`, group: "Projects", label: p.name, hint: hostname(p.websiteUrl) }, { kind: "go", href: `/projects/${p.id}` });
    add({ id: "page:/projects", group: "Projects", label: "All projects", keywords: "home list" }, { kind: "go", href: "/" });
    add({ id: "page:/models", group: "Projects", label: "Models", keywords: "keys providers configuration" }, { kind: "go", href: "/models" });
    if (project && claims?.projectId === project.id)
      for (const c of claims.list) add({ id: `claim:${c.id}`, group: "Claims", label: c.statement }, { kind: "go", href: `/projects/${project.id}/claims/${c.id}` });
    return { items, actions };
  }, [project, projectId, projects, claims]);

  // Claims only show once the person types: the empty menu lists places and actions.
  const results = useMemo(() => {
    const pool = query.trim() ? items : items.filter((i) => i.group !== "Claims");
    return searchCommands(pool, query, query.trim() ? 6 : 8);
  }, [items, query]);
  const current = Math.min(active, Math.max(0, results.length - 1));

  const run = (item: CommandItem | undefined) => {
    const action = item && actions.get(item.id);
    if (!action) return;
    close();
    if (action.kind === "go") router.push(action.href);
    else if (action.kind === "theme") {
      applyTheme(action.value);
      toast(`Theme: ${action.value}`);
    } else if (action.kind === "run" && projectId) {
      runStep(projectId, "full")
        .then(() => toast("Full check started. Progress shows in the sidebar."))
        .catch(() => toast("Couldn't start the run. Check the Overview for details.", "error"));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((current + 1) % Math.max(1, results.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current - 1 + results.length) % Math.max(1, results.length));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(results.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(results[current]);
    }
  };

  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, listId]);

  return (
    <dialog
      ref={dialog}
      aria-label="Command menu"
      onClose={() => returnFocus.current?.focus?.()}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      className="cmdk m-0 mx-auto mt-[12vh] w-[min(640px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-surface p-0 text-foreground shadow-float backdrop:bg-black/30"
    >
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search aria-hidden className="size-4 shrink-0 text-subtle" />
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results.length ? `${listId}-${current}` : undefined}
          aria-autocomplete="list"
          aria-label="Search pages, projects, claims and actions"
          placeholder={project ? `Search ${project.name}: pages, claims, actions…` : "Search projects and actions…"}
          value={query}
          onFocus={loadClaims}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-subtle focus-visible:outline-none"
        />
        <kbd className="shrink-0">esc</kbd>
      </div>
      <ul id={listId} role="listbox" aria-label="Results" className="max-h-[min(420px,60vh)] overflow-y-auto p-1.5">
        {results.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-muted">No matches for “{query}”.</li>}
        {results.map((item, i) => {
          const header = i === 0 || results[i - 1].group !== item.group ? item.group : null;
          return (
            <li key={item.id} role="presentation">
              {header && (
                <div role="presentation" className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium text-subtle">
                  {header}
                </div>
              )}
              <div
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === current}
                onMouseMove={() => i !== current && setActive(i)}
                onClick={() => run(item)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-[13.5px] ${
                  i === current ? "bg-selected text-foreground" : "text-muted"
                }`}
              >
                <span className={`min-w-0 ${item.group === "Claims" ? "line-clamp-2" : "truncate"}`}>{item.label}</span>
                {item.hint && <span className="shrink-0 text-xs text-subtle">{item.hint}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-subtle">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> move
        </span>
        <span>
          <kbd>↵</kbd> open
        </span>
        <span>
          <kbd>esc</kbd> close
        </span>
      </div>
    </dialog>
  );
}

function hostname(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
