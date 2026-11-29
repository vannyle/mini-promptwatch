"use client";

import {
  ArrowLeft,
  ArrowRight,
  Search,
  Check,
  Cpu,
  Monitor,
  Moon,
  Sun,
  ChevronsUpDown,
  FolderOpen,
  Globe,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Menu,
  MessageSquareText,
  Plus,
  Settings,
  TriangleAlert,
  Trophy,
  Wrench,
  X,
} from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { BrandLockup, BrandMark, SiteLogo } from "@/components/brand";
import { buttonClass } from "@/components/button-class";
import { toast } from "@/components/toaster";

export function SubmitButton({
  children,
  pendingText,
  className = "",
  variant = "primary",
  size = "md",
  confirm,
  title,
  pressed,
  ariaLabel,
  doneToast,
}: {
  children: ReactNode;
  pendingText?: string;
  className?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
  confirm?: string;
  title?: string;
  /** For toggle buttons: sets aria-pressed. */
  pressed?: boolean;
  ariaLabel?: string;
  /** Message shown (and announced) when the form's action has finished. */
  doneToast?: string;
}) {
  const { pending } = useFormStatus();
  // The message is taken when the action starts: by the time it finishes, the page may have
  // re-rendered with new state (a mark that is now on would otherwise read "Mark cleared").
  const startedWith = useRef<string | undefined>(undefined);
  const wasPending = useRef(false);
  useEffect(() => {
    if (pending && !wasPending.current) startedWith.current = doneToast;
    if (!pending && wasPending.current && startedWith.current) toast(startedWith.current);
    wasPending.current = pending;
  }, [pending, doneToast]);
  return (
    <button
      type="submit"
      disabled={pending}
      title={title}
      aria-pressed={pressed}
      aria-label={ariaLabel}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className={`${buttonClass(variant, size)} ${className}`}
    >
      {pending ? (
        <>
          <Loader2 aria-hidden className="size-3.5 animate-spin" />
          {pendingText ?? "Working…"}
        </>
      ) : (
        children
      )}
    </button>
  );
}

type Job = {
  id: string;
  kind: string;
  status: "queued" | "running" | "done" | "error";
  progressDone: number;
  progressTotal: number;
  message: string | null;
  error: string | null;
  finishedAt: string | null;
};

const JOB_LABEL: Record<string, string> = {
  full: "Full check",
  run: "Answering prompts",
  extract: "Extracting claims",
  group: "Grouping claims",
  crawl: "Fetching evidence",
  judge: "Checking claims",
  judge_all: "Re-checking all claims",
};

const subscribeWide = (cb: () => void) => {
  const m = window.matchMedia("(min-width: 768px)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const isWide = () => window.matchMedia("(min-width: 768px)").matches;

/**
 * The latest job, polled while one runs; refreshes the page when it ends. Rendered in the
 * sidebar on wide screens and under the top bar on phones; only the visible one polls.
 */
export function JobStatus({ projectId, placement }: { projectId: string; placement: "sidebar" | "mobile" }) {
  const wide = useSyncExternalStore(subscribeWide, isWide, () => null);
  const visible = wide === null ? false : placement === "sidebar" ? wide : !wide;
  const [job, setJob] = useState<Job | null>(null);
  const [recent, setRecent] = useState(false);
  const router = useRouter();
  const lastStatus = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await fetch(`/api/projects/${projectId}/job`, { cache: "no-store" });
        const { job } = (await r.json()) as { job: Job | null };
        if (stop) return;
        setJob(job);
        setRecent(!!job?.finishedAt && Date.now() - new Date(job.finishedAt).getTime() < 10 * 60_000);
        const active = job && (job.status === "running" || job.status === "queued");
        if (lastStatus.current && (lastStatus.current === "running" || lastStatus.current === "queued") && !active) {
          router.refresh();
        }
        lastStatus.current = job?.status ?? null;
        timer = setTimeout(tick, active ? 1500 : 5000);
      } catch {
        timer = setTimeout(tick, 5000);
      }
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [projectId, router, visible]);

  if (!visible || !job) return null;
  const active = job.status === "running" || job.status === "queued";
  if (!active && !recent) return null;
  const pctDone = job.progressTotal ? Math.round((job.progressDone / job.progressTotal) * 100) : null;
  const name = JOB_LABEL[job.kind] ?? job.kind.replace(/_/g, " ");
  return (
    <div
      role="status"
      className={`rounded-lg border p-2.5 text-xs ${job.status === "error" ? "border-bad/40 bg-bad-bg text-bad-fg" : "border-line bg-surface"} ${
        placement === "mobile" ? "mb-4" : ""
      }`}
    >
      <div className="flex items-center gap-1.5">
        {active ? (
          <Loader2 aria-hidden className="size-3.5 animate-spin text-accent" />
        ) : job.status === "error" ? (
          <TriangleAlert aria-hidden className="size-3.5" />
        ) : (
          <Check aria-hidden className="size-3.5 text-ok" />
        )}
        <span className="font-medium">{name}</span>
        <span className="ml-auto tabular-nums text-muted">
          {active ? (pctDone !== null ? `${job.progressDone}/${job.progressTotal}` : "starting") : job.status === "done" ? "done" : "failed"}
        </span>
      </div>
      {job.message && <div className="mt-1 truncate text-muted">{job.message}</div>}
      {active && pctDone !== null && (
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-track">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pctDone}%` }} />
        </div>
      )}
      {job.error && <div className="mt-1">{job.error}</div>}
    </div>
  );
}

export type AliasRow = { text: string; caseSensitive: boolean };

/** Alias rows with a case-sensitive toggle, serialized into a hidden input. */
export function AliasEditor({ name, initial }: { name: string; initial: AliasRow[] }) {
  const [rows, setRows] = useState<AliasRow[]>(initial.length ? initial : [{ text: "", caseSensitive: false }]);
  const clean = rows.filter((r) => r.text.trim());
  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={JSON.stringify(clean)} />
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <input
            value={r.text}
            maxLength={100}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
            placeholder="Other name, e.g. Acme Cloud"
            className="input min-w-40 flex-1"
          />
          <label className="flex items-center gap-1.5 whitespace-nowrap text-[13px] text-muted">
            <input
              type="checkbox"
              className="accent-[var(--accent)]"
              checked={r.caseSensitive}
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, caseSensitive: e.target.checked } : x)))}
            />
            Case-sensitive
          </label>
          <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setRows([...rows, { text: "", caseSensitive: false }])}>
        <Plus aria-hidden className="size-3.5" /> Add alias
      </button>
      <p className="text-xs text-muted">
        Tick case-sensitive for names that are also everyday words (a brand called &quot;Resend&quot; shouldn&apos;t match &quot;resend the
        email&quot;). Domains always match without case.
      </p>
    </div>
  );
}

/** A field's error under it, announced by screen readers when it appears. */
export function FieldError({ id, message }: { id: string; message: string | null }) {
  return (
    <p id={id} role="alert" className={message ? "mt-1.5 text-xs text-bad-fg" : "sr-only"}>
      {message ?? ""}
    </p>
  );
}

/** A prompt row that switches to an inline edit form. Row actions show on hover or focus. */
export function PromptRow({
  text,
  updateText,
  updateAction,
  deleteAction,
  extra,
}: {
  text: ReactNode;
  /** The plain text to edit, when `text` is a link or other markup. */
  updateText?: string;
  updateAction: (fd: FormData) => Promise<{ error: string } | undefined>;
  deleteAction: () => Promise<void>;
  extra?: ReactNode;
}) {
  const original = updateText ?? (typeof text === "string" ? text : "");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  if (editing) {
    return (
      <form
        action={async (fd) => {
          const res = await updateAction(fd);
          setError(res?.error ?? null);
          if (!res?.error) setEditing(false);
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-start"
      >
        <div className="flex-1">
          <textarea
            name="text"
            value={draft}
            rows={2}
            className="input w-full"
            required
            maxLength={2000}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(null);
            }}
          />
          <FieldError id={errorId} message={error} />
        </div>
        <div className="flex gap-2">
          <SubmitButton pendingText="Saving…">Save</SubmitButton>
          <button
            type="button"
            className={buttonClass("ghost")}
            onClick={() => {
              setEditing(false);
              setError(null);
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className="group/row flex flex-col gap-1 sm:flex-row sm:items-center">
      <div className="flex-1">{text}</div>
      <div className="flex items-center gap-0.5 transition-opacity sm:opacity-0 sm:group-hover/row:opacity-100 sm:focus-within:opacity-100 [@media(hover:none)]:opacity-100">
        {extra}
        <button
          type="button"
          className={buttonClass("ghost", "sm")}
          onClick={() => {
            setDraft(original);
            setEditing(true);
          }}
        >
          Edit
        </button>
        <form action={deleteAction}>
          <SubmitButton variant="ghost" size="sm" pendingText="Deleting…" confirm="Delete this prompt? Its past runs are kept.">
            Delete
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}

/** A focused element that handles Enter and Space itself. */
function isControl(t: HTMLElement | null): boolean {
  return !!t?.closest("a[href], button, summary, [role='button'], [role='tab'], [role='option'], [role='menuitem']");
}

/**
 * Keyboard triage for rows marked with `data-triage-row` and `data-href`.
 * j / k (or arrows) move, Enter opens the row, a / x submit its `form[data-mark=…]`,
 * Esc goes to `closeHref` (closes the side panel). The active row survives refreshes by index.
 */
export function TriageKeys({ children, closeHref }: { children: ReactNode; closeHref?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const index = useRef(-1);
  const router = useRouter();

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const rows = () => [...el.querySelectorAll<HTMLElement>("[data-triage-row]")];
    // Start on the row that is open in the panel, if any.
    const open = rows().findIndex((r) => r.dataset.open === "true");
    if (open >= 0) index.current = open;
    const paint = (scroll: boolean) => {
      const list = rows();
      if (index.current >= list.length) index.current = list.length - 1;
      list.forEach((r, i) => {
        const on = i === index.current;
        if (on) r.setAttribute("data-active", "true");
        else r.removeAttribute("data-active");
        if (on && scroll) r.scrollIntoView({ block: "nearest" });
      });
    };
    paint(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      // Enter and Space belong to a focused link, button or menu: they open what has focus.
      if ((e.key === "Enter" || e.key === " ") && isControl(t)) return;
      if (e.key === "Escape" && closeHref) {
        router.push(closeHref, { scroll: false });
        e.preventDefault();
        return;
      }
      const list = rows();
      if (!list.length) return;
      const row = list[index.current];
      if (e.key === "j" || e.key === "ArrowDown" || e.key === "k" || e.key === "ArrowUp") {
        const down = e.key === "j" || e.key === "ArrowDown";
        index.current = down ? Math.min(list.length - 1, index.current + 1) : Math.max(0, index.current - 1);
        // The keyboard row now leads: drop focus from a link in the list so Enter opens this row.
        if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      }
      else if (e.key === "Enter" && row?.dataset.href) router.push(row.dataset.href, { scroll: false });
      else if ((e.key === "a" || e.key === "x") && row) {
        row.querySelector<HTMLFormElement>(`form[data-mark="${e.key === "a" ? "accurate" : "inaccurate"}"]`)?.requestSubmit();
      } else return;
      e.preventDefault();
      paint(true);
    };
    const observer = new MutationObserver(() => paint(false));
    observer.observe(el, { childList: true, subtree: true });
    document.addEventListener("keydown", onKey);
    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKey);
    };
  }, [router, closeHref]);

  return <div ref={box}>{children}</div>;
}

/* ---------- App shell ---------- */

export type ShellProject = { id: string; name: string; websiteUrl: string };

/** `exact`: only the page itself is this entry, not pages under it (the page viewer at /sources/<id> serves every section). */
type NavEntry = { path: string; name: string; icon: typeof LayoutDashboard; also?: string[]; exact?: boolean };

/** Project navigation in groups: what the models say, then the fact-check. */
const NAV_GROUPS: Array<{ label: string; items: NavEntry[] }> = [
  {
    label: "Visibility",
    items: [
      { path: "", name: "Overview", icon: LayoutDashboard },
      { path: "/prompts", name: "Answers", icon: MessageSquareText, also: ["/runs"] },
      { path: "/market", name: "Market", icon: Trophy },
      { path: "/sources", name: "Cited sources", icon: Globe, exact: true },
    ],
  },
  {
    label: "Fact-check",
    items: [
      { path: "/claims", name: "Claims", icon: ListChecks },
      { path: "/needs-update", name: "Needs update", icon: Wrench, also: ["/fixes"] },
    ],
  },
];

function isActive(pathname: string, base: string, path: string, also: string[] = [], exact = false) {
  if (path === "" || exact) return pathname === base + path;
  return [path, ...also].some((x) => pathname === base + x || pathname.startsWith(`${base}${x}/`));
}

function NavItem({
  href,
  icon: Icon,
  name,
  active,
  count,
}: {
  href: string;
  icon: typeof LayoutDashboard;
  name: string;
  active: boolean;
  count?: number;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] ${
        active ? "bg-selected font-medium text-foreground" : "text-muted hover:bg-hover hover:text-foreground"
      }`}
    >
      <Icon aria-hidden className={`size-4 ${active ? "text-foreground" : "text-subtle"}`} strokeWidth={1.75} />
      <span className="flex-1">{name}</span>
      {!!count && (
        <span className="min-w-5 rounded-full bg-bad-bg px-1.5 text-center text-[11px] leading-5 font-medium tabular-nums text-bad-fg">{count}</span>
      )}
    </Link>
  );
}

function initial(name: string) {
  return name.trim().charAt(0).toUpperCase() || "?";
}

function ProjectAvatar({ name, site }: { name: string; site?: string }) {
  if (site) return <SiteLogo site={site} name={name} size={20} />;
  return (
    <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-[5px] bg-foreground text-[11px] font-semibold text-surface">
      {initial(name)}
    </span>
  );
}

/** Project switcher: the current project, opening a list of the others. */
function ProjectSwitcher({ projects, currentId }: { projects: ShellProject[]; currentId?: string }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  const current = projects.find((p) => p.id === currentId);
  // Switching projects keeps the section you're in (Answers stays Answers), like Vercel and Linear.
  const section = /^\/projects\/[^/]+(\/(?:prompts|market|claims|needs-update|sources|settings|runs))(?:\/|$)/.exec(pathname)?.[1] ?? "";
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !ref.current?.open) return;
      ref.current.open = false;
      ref.current.querySelector("summary")?.focus();
      e.stopPropagation();
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", esc, true);
    };
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-md px-2 hover:bg-hover [&::-webkit-details-marker]:hidden">
        {current ? <ProjectAvatar name={current.name} site={current.websiteUrl} /> : <BrandMark size={20} />}
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{current?.name ?? "All projects"}</span>
        <ChevronsUpDown aria-hidden className="size-3.5 text-subtle" />
      </summary>
      <div className="absolute left-0 right-0 z-30 mt-1 min-w-56 rounded-lg border border-line bg-surface p-1 shadow-float">
        <div className="px-2 py-1.5 text-xs font-medium text-muted">Projects</div>
        {projects.map((p) => (
          <Link key={p.id} href={`/projects/${p.id}${section}`} className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] hover:bg-hover">
            <ProjectAvatar name={p.name} site={p.websiteUrl} />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {p.id === currentId && <Check aria-hidden className="size-3.5 text-accent" />}
          </Link>
        ))}
        <div className="my-1 h-px bg-line" />
        <Link href="/" className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-foreground">
          <FolderOpen aria-hidden className="size-4" strokeWidth={1.75} /> All projects
        </Link>
        <Link href="/projects/new" className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-foreground">
          <Plus aria-hidden className="size-4" strokeWidth={1.75} /> New project
        </Link>
      </div>
    </details>
  );
}

function NavList({ projectId, fixes }: { projectId?: string; fixes?: number }) {
  const pathname = usePathname();
  if (!projectId)
    return (
      <nav aria-label="Main" className="space-y-0.5">
        <NavItem href="/" icon={FolderOpen} name="Projects" active={pathname === "/" || pathname === "/projects/new"} />
        <NavItem href="/models" icon={Cpu} name="Models" active={pathname === "/models"} />
      </nav>
    );
  const base = `/projects/${projectId}`;
  return (
    <nav aria-label="Project" className="space-y-4">
      <Link href="/" className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4 text-subtle" strokeWidth={1.75} /> All projects
      </Link>
      {NAV_GROUPS.map((g) => (
        <div key={g.label} className="space-y-0.5">
          <div className="px-2 pb-1 text-[11px] font-medium text-subtle">{g.label}</div>
          {g.items.map((n) => (
            <NavItem
              key={n.name}
              href={base + n.path}
              icon={n.icon}
              name={n.name}
              active={isActive(pathname, base, n.path, n.also, n.exact)}
              count={n.path === "/needs-update" ? fixes : undefined}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

type Theme = "light" | "dark" | "system";
const THEMES: Array<{ value: Theme; label: string; icon: typeof Sun }> = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

const readTheme = (): Theme => {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
};
const subscribeTheme = (cb: () => void) => {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => o.disconnect();
};

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", t);
  try {
    if (t === "system") localStorage.removeItem("mpw-theme");
    else localStorage.setItem("mpw-theme", t);
  } catch {
    // Storage can be unavailable (private mode); the switch still works for this page.
  }
}

/** Light / Dark / System. Saved in this browser; System follows the operating system. */
export function ThemeSwitch() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as Theme);
  const set = applyTheme;
  return (
    <div role="group" aria-label="Theme" className="inline-flex gap-0.5 rounded-md bg-hover p-0.5">
      {THEMES.map((t) => (
        <button
          key={t.value}
          type="button"
          aria-pressed={theme === t.value}
          title={t.label}
          onClick={() => set(t.value)}
          className={`grid size-6 place-items-center rounded ${theme === t.value ? "bg-surface text-foreground shadow-raised" : "text-subtle hover:text-foreground"}`}
        >
          <t.icon aria-hidden className="size-3.5" strokeWidth={1.75} />
          <span className="sr-only">{t.label}</span>
        </button>
      ))}
    </div>
  );
}

function SettingsLink({ projectId }: { projectId?: string }) {
  const pathname = usePathname();
  if (!projectId) return null;
  const href = `/projects/${projectId}/settings`;
  return <NavItem href={href} icon={Settings} name="Settings" active={pathname === href} />;
}

/** The project in the URL (/projects/[id]/…), read on the client so the shell can live in the root layout. */
function useProjectId(projects: ShellProject[]): string | undefined {
  const params = useParams<{ id?: string }>();
  const id = typeof params?.id === "string" ? params.id : undefined;
  return id && projects.some((p) => p.id === id) ? id : undefined;
}

/**
 * Left sidebar on wide screens: dimmer than the page so the content leads. It lives in the root
 * layout and stays mounted across navigation, including when switching projects.
 */
export function Sidebar({ projects, fixesByProject }: { projects: ShellProject[]; fixesByProject: Record<string, number> }) {
  const projectId = useProjectId(projects);
  const fixes = projectId ? fixesByProject[projectId] : undefined;
  return (
    <div className="hidden w-[232px] shrink-0 bg-sidebar md:block">
    <aside className="sticky top-0 flex h-dvh flex-col gap-4 px-3 py-3">
      <ProjectSwitcher projects={projects} currentId={projectId} />
      <SearchButton />
      <NavList projectId={projectId} fixes={fixes} />
      <div className="mt-auto space-y-3">
        {projectId && <JobStatus key={projectId} projectId={projectId} placement="sidebar" />}
        <SettingsLink projectId={projectId} />
        <div className="space-y-2.5 border-t border-line px-2 pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-subtle">Theme</span>
            <ThemeSwitch />
          </div>
          <BrandLockup size={16} className="text-[12px] text-muted" />
        </div>
      </div>
    </aside>
    </div>
  );
}

const noopSubscribe = () => () => {};

/** Opens the ⌘K menu; shows the shortcut so people learn it. */
function SearchButton() {
  const mac = useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => true,
  );
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("mpw:command-menu"))}
      className="flex h-8 w-full items-center gap-2 rounded-md border border-line bg-surface px-2 text-[13px] text-subtle hover:border-line-strong hover:text-muted"
    >
      <Search aria-hidden className="size-3.5" strokeWidth={1.75} />
      <span className="flex-1 text-left">Search…</span>
      <kbd aria-label={mac ? "Command K" : "Control K"}>{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

/** Top bar on phones: project switcher and a menu with the same items as the sidebar. */
export function MobileBar({ projects, fixesByProject }: { projects: ShellProject[]; fixesByProject: Record<string, number> }) {
  const projectId = useProjectId(projects);
  const fixes = projectId ? fixesByProject[projectId] : undefined;
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }
  return (
    <div className="sticky top-0 z-20 border-b border-line bg-sidebar/95 backdrop-blur md:hidden">
      <div className="flex h-12 items-center gap-2 px-3">
        <div className="min-w-0 flex-1">
          <ProjectSwitcher projects={projects} currentId={projectId} />
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen(!open)}
          className={buttonClass("ghost")}
        >
          {open ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </div>
      {open && (
        <div className="space-y-1 border-t border-line px-3 py-2">
          <NavList projectId={projectId} fixes={fixes} />
          <SettingsLink projectId={projectId} />
          <div className="flex justify-end pt-1">
            <ThemeSwitch />
          </div>
        </div>
      )}
    </div>
  );
}

export type DirectoryProject = {
  id: string;
  name: string;
  site: string;
  prompts: number;
  answers: number;
  claims: number;
  lastRun: string | null;
};

/** The project directory: a search box and one card per project. */
export function ProjectDirectory({ projects }: { projects: DirectoryProject[] }) {
  const [q, setQ] = useState("");
  const shown = projects.filter((p) => `${p.name} ${p.site}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-4">
      {projects.length > 3 && (
        <div className="relative max-w-sm">
          <Search aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-4 text-subtle" />
          <input aria-label="Search projects" placeholder="Search projects…" value={q} onChange={(e) => setQ(e.target.value)} className="input w-full !pl-8" />
        </div>
      )}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p) => (
          <li key={p.id}>
            <Link
              href={`/projects/${p.id}`}
              className="group flex h-full min-w-0 flex-col gap-5 rounded-[10px] border border-line p-5 hover:border-line-strong hover:bg-panel"
            >
              <div className="flex items-start justify-between">
                <SiteLogo site={p.site} name={p.name} size={40} />
                <ArrowRight aria-hidden className="size-4 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-[15px] font-medium">{p.name}</h2>
                <p className="mt-1.5 flex items-center gap-1.5 truncate text-xs text-muted">
                  <Globe aria-hidden className="size-3.5 shrink-0" />
                  {p.site}
                </p>
              </div>
              <dl className="mt-auto grid grid-cols-3 gap-2 border-t border-line pt-4 text-xs">
                {(
                  [
                    ["Prompts", p.prompts],
                    ["Answers", p.answers],
                    ["Claims", p.claims],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted">{k}</dt>
                    <dd className="mt-0.5 text-sm font-medium tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="-mt-2 text-xs text-muted">{p.lastRun ? `Last run ${p.lastRun}` : "Not run yet"}</p>
            </Link>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="border-y border-line py-12 text-center text-[13px] text-muted">No projects match “{q}”.</p>}
    </div>
  );
}

/**
 * Inline "add prompts" input: Enter saves, Shift+Enter starts a new line, and pasting several
 * lines adds one prompt per line.
 */
export function PromptAdder({
  action,
  autoFocus = false,
  keepOpenHref,
}: {
  action: (fd: FormData) => Promise<{ error: string } | undefined>;
  autoFocus?: boolean;
  keepOpenHref?: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  // Controlled, so a refused prompt stays in the box to be corrected (React resets uncontrolled
  // fields after every form action).
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  return (
    <form
      ref={form}
      action={async (fd) => {
        const res = await action(fd);
        if (res?.error) {
          setError(res.error);
          form.current?.querySelector("textarea")?.focus();
          return;
        }
        setError(null);
        setValue("");
        // Stay in "adding" mode so the box doesn't disappear after the first prompt.
        if (keepOpenHref) router.replace(keepOpenHref, { scroll: false });
        form.current?.querySelector("textarea")?.focus();
      }}
      className="flex items-start gap-2"
    >
      <div className="flex-1">
        <textarea
          name="text"
          rows={1}
          required
          autoFocus={autoFocus}
          aria-label="New prompt"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder="Add a prompt a buyer would ask… (paste several lines to add several)"
          className="input min-h-8 w-full resize-y field-sizing-content"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <FieldError id={errorId} message={error} />
      </div>
      <SubmitButton pendingText="Adding…">Add</SubmitButton>
    </form>
  );
}

/**
 * List keyboard for a list with a side peek (Linear-style). Rows carry `data-row`, `data-peek`
 * (open in the peek), `data-page` (full page) and optionally `data-rerun` (a form id).
 * J/K or ↓/↑ move (and the peek follows when open), Space toggles the peek, Enter opens the
 * full page, R re-runs, Esc closes the peek.
 */
export function ListKeys({ children, openIndex, closeHref }: { children: ReactNode; openIndex: number; closeHref: string }) {
  const box = useRef<HTMLDivElement>(null);
  const index = useRef(openIndex);
  const router = useRouter();
  useEffect(() => {
    index.current = openIndex;
  }, [openIndex]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const rows = () => [...el.querySelectorAll<HTMLElement>("[data-row]")];
    const paint = (scroll: boolean) =>
      rows().forEach((r, i) => {
        if (i === index.current) {
          r.setAttribute("data-active", "true");
          if (scroll) r.scrollIntoView({ block: "nearest" });
        } else r.removeAttribute("data-active");
      });
    paint(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(t.tagName))) return;
      if ((e.key === "Enter" || e.key === " ") && isControl(t)) return;
      const list = rows();
      if (!list.length) return;
      const open = openIndex >= 0;
      const move = (d: number) => {
        index.current = Math.max(0, Math.min(list.length - 1, (index.current < 0 ? (d > 0 ? -1 : list.length) : index.current) + d));
        if (open && list[index.current]?.dataset.peek) router.push(list[index.current].dataset.peek!, { scroll: false });
      };
      const row = list[index.current];
      if (e.key === "j" || e.key === "ArrowDown" || e.key === "k" || e.key === "ArrowUp") {
        move(e.key === "j" || e.key === "ArrowDown" ? 1 : -1);
        if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      }
      else if (e.key === " ") {
        if (open) router.push(closeHref, { scroll: false });
        else router.push((row ?? list[0]).dataset.peek!, { scroll: false });
      } else if (e.key === "Enter" && row?.dataset.page) router.push(row.dataset.page);
      else if (e.key === "Escape" && open) router.push(closeHref, { scroll: false });
      else if ((e.key === "r" || e.key === "R") && row) {
        const form = (open ? document.getElementById("rerun-prompt") : null) ?? (row.dataset.rerun ? document.getElementById(row.dataset.rerun) : null);
        (form as HTMLFormElement | null)?.requestSubmit();
      } else return;
      e.preventDefault();
      paint(true);
    };
    const observer = new MutationObserver(() => paint(false));
    observer.observe(el, { childList: true, subtree: true });
    document.addEventListener("keydown", onKey);
    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKey);
    };
  }, [router, closeHref, openIndex]);
  return <div ref={box}>{children}</div>;
}

/** Copies text to the clipboard and confirms with a toast (or says it couldn't). */
export function CopyButton({ text, children, done = "Copied", variant = "secondary" }: { text: string; children: ReactNode; done?: string; variant?: "primary" | "secondary" }) {
  return (
    <button
      type="button"
      className={buttonClass(variant)}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => toast(done),
          () => toast("Couldn't copy: the browser blocked the clipboard", "error"),
        );
      }}
    >
      {children}
    </button>
  );
}

/**
 * A details/summary menu that behaves like a menu button: a mouse click doesn't leave a focus
 * ring (keyboard focus still shows one), and a click outside closes it.
 */
export function MenuDetails({ summary, children, summaryClassName = "" }: { summary: ReactNode; children: ReactNode; summaryClassName?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    // Escape closes the menu and puts focus back on its button, like any menu.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !ref.current?.open) return;
      ref.current.open = false;
      ref.current.querySelector("summary")?.focus();
      e.stopPropagation();
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", esc, true);
    };
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary onMouseDown={(e) => e.preventDefault()} className={`cursor-pointer list-none [&::-webkit-details-marker]:hidden ${summaryClassName}`}>
        {summary}
      </summary>
      {children}
    </details>
  );
}

/**
 * The side panel (claim or answer peek). A non-modal dialog on wide screens and a full-screen
 * one on phones: when it opens, focus moves into it so keyboard and screen reader users land
 * on what they opened; when it closes, focus goes back to where it was. Moving between rows
 * with j / k keeps the panel mounted, so focus doesn't jump on every key.
 */
export function SidePanel({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    return () => {
      if (before && before.isConnected && (document.activeElement === document.body || !document.activeElement)) before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div ref={ref} role="dialog" aria-modal="false" aria-label={label} tabIndex={-1} className={`outline-none ${className}`}>
      {children}
    </div>
  );
}

/** Run status under the phone top bar, for the project in the URL. */
export function MobileJobStatus({ projects }: { projects: ShellProject[] }) {
  const projectId = useProjectId(projects);
  return projectId ? <JobStatus key={projectId} projectId={projectId} placement="mobile" /> : null;
}

/** A link used as a toggle (segmented controls): drops focus after a mouse click so no ring lingers; keyboard focus still shows. */
export function ToggleLink(props: React.ComponentProps<typeof Link>) {
  return <Link {...props} onMouseUp={(e) => e.currentTarget.blur()} />;
}

export type CompetitorRow = { name: string; domain: string; aliases: string };

/**
 * Competitors as rows (name, domain, other names), serialized into the existing
 * "Name | domain | alias, alias" text field the server parses.
 */
export function CompetitorEditor({ name, initial }: { name: string; initial: CompetitorRow[] }) {
  const [rows, setRows] = useState<CompetitorRow[]>(initial.length ? initial : [{ name: "", domain: "", aliases: "" }]);
  const [logoFor, setLogoFor] = useState<Record<number, string>>({});
  const value = rows
    .filter((r) => r.name.trim())
    .map((r) => [r.name.trim(), r.domain.trim(), r.aliases.trim()].join(" | ").replace(/( \| )+$/, ""))
    .join("\n");
  const set = (i: number, patch: Partial<CompetitorRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={value} />
      <div className="hidden grid-cols-[1fr_1fr_1.2fr_auto] gap-2 px-0.5 text-xs text-muted sm:grid">
        <span>Name</span>
        <span>Domain</span>
        <span>Other names (comma separated)</span>
        <span className="w-16" />
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-line p-2 sm:grid-cols-[1fr_1fr_1.2fr_auto] sm:border-0 sm:p-0">
          <div className="relative">
            {/* The logo follows the domain once the field is left, so typing doesn't fetch icons for half-typed names. */}
            <SiteLogo site={logoFor[i] ?? r.domain} name={r.name || "?"} size={18} className="absolute top-1/2 left-2 -translate-y-1/2" />
            <input aria-label={`Competitor ${i + 1} name`} maxLength={80} value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Competitor" className="input w-full !pl-8" />
          </div>
          <input
            aria-label={`Competitor ${i + 1} domain`}
            maxLength={100}
            value={r.domain}
            onChange={(e) => {
              set(i, { domain: e.target.value });
              setLogoFor({ ...logoFor, [i]: "" });
            }}
            onBlur={(e) => setLogoFor({ ...logoFor, [i]: e.target.value })}
            placeholder="competitor.com"
            className="input"
          />
          <input aria-label={`Competitor ${i + 1} other names`} value={r.aliases} onChange={(e) => set(i, { aliases: e.target.value })} placeholder="optional" className="input" />
          <button
            type="button"
            className={buttonClass("ghost", "sm")}
            onClick={() => {
              setRows(rows.filter((_, j) => j !== i));
              setLogoFor({});
            }}
          >
            Remove
          </button>
        </div>
      ))}
      <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setRows([...rows, { name: "", domain: "", aliases: "" }])}>
        <Plus aria-hidden className="size-3.5" /> Add competitor
      </button>
    </div>
  );
}
