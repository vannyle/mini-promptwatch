import { ProviderLogo, SiteLogo } from "@/components/brand";
import { hostOf, pageName, providerName, providerOf } from "@/lib/display";
import { modelName } from "@/lib/run-errors";
import { resolveHighlights, type HighlightRange } from "@/lib/text/highlights";
import { ArrowLeft, ChevronLeft, ChevronRight, Inbox, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { ToggleLink } from "@/components/client";
import { buttonClass } from "@/components/button-class";
import { pageWindow } from "@/lib/paginate";
import type { ReactNode } from "react";

export function pct(n: number | null | undefined, digits = 0): string {
  return n === null || n === undefined ? "—" : `${(n * 100).toFixed(digits)}%`;
}

export function usd(n: number | null | undefined, unknown = 0): string {
  if (n === null || n === undefined) return "price not set";
  const s = n < 0.01 && n > 0 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
  return unknown ? `${s} + ${unknown} unpriced` : s;
}

export function day(d: Date | null | undefined): string {
  return d ? d.toISOString().slice(0, 10) : "—";
}

export function when(d: Date | null | undefined): string {
  return d ? d.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—";
}

/** "3h ago", "2d ago": for metadata lines. Falls back to the date after a week. */
export function ago(d: Date | null | undefined, now = Date.now()): string {
  if (!d) return "—";
  const s = Math.max(0, Math.round((now - d.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)}d ago`;
  return day(d);
}

export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, "") + u.pathname + u.search).replace(/\/$/, "");
  } catch {
    return url;
  }
}

/**
 * Semantic tones. Colour is only used for meaning, and always next to a text label.
 * green = confirmed / supports, red = conflicting / error, amber = inconclusive,
 * blue = related, violet = past, neutral = not checked or nothing relevant.
 */
type Tone = "ok" | "bad" | "warn" | "info" | "past" | "neutral";
const TONE_OF: Record<string, Tone> = {
  confirmed: "ok",
  supports: "ok",
  ok: "ok",
  conflicting: "bad",
  contradicts: "bad",
  error: "bad",
  inconclusive: "warn",
  mixed: "warn",
  related: "info",
  past: "past",
  nothing_relevant: "neutral",
  pending: "neutral",
};
const TONE_BADGE: Record<Tone, string> = {
  ok: "bg-ok-bg text-ok-fg",
  bad: "bg-bad-bg text-bad-fg",
  warn: "bg-warn-bg text-warn-fg",
  info: "bg-info-bg text-info-fg",
  past: "bg-past-bg text-past-fg",
  neutral: "bg-hover text-muted",
};
const TONE_DOT: Record<Tone, string> = {
  ok: "bg-ok",
  bad: "bg-bad",
  warn: "bg-warn",
  info: "bg-info",
  past: "bg-past",
  neutral: "bg-subtle",
};
export const toneOf = (kind: string): Tone => TONE_OF[kind] ?? "neutral";

const LABEL: Record<string, string> = {
  nothing_relevant: "Nothing relevant",
  leans_confirmed: "leans confirmed",
  leans_conflicting: "leans conflicting",
};

export function label(s: string): string {
  return LABEL[s] ?? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function Dot({ kind, className = "" }: { kind: string; className?: string }) {
  return <span aria-hidden className={`inline-block size-1.5 shrink-0 rounded-full ${TONE_DOT[toneOf(kind)]} ${className}`} />;
}

/** Status badge: a dot plus a label on a soft fill. */
export function Badge({ kind, children, title, dot = true }: { kind: string; children?: ReactNode; title?: string; dot?: boolean }) {
  const tone = toneOf(kind);
  return (
    <span
      title={title}
      className={`inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-xs font-medium ${TONE_BADGE[tone]}`}
    >
      {dot && <span aria-hidden className={`size-1.5 rounded-full ${TONE_DOT[tone]}`} />}
      {children ?? label(kind)}
    </span>
  );
}

export function OutcomeBadge({
  outcome,
  leaning,
  mark,
  inconsistent,
}: {
  outcome: string | null;
  leaning?: string | null;
  mark?: string | null;
  inconsistent?: boolean;
}) {
  if (!outcome) return <Badge kind="pending">Not checked</Badge>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
      <Badge kind={outcome} />
      {leaning && <span className="text-xs text-muted">{label(leaning)}</span>}
      {inconsistent && <span className="text-xs text-warn-fg">site disagrees with itself</span>}
      {mark && (
        <span className="text-xs text-muted" title="Your mark replaces the evidence outcome in the score">
          · you marked {mark}
        </span>
      )}
    </span>
  );
}

/** Solid fill per outcome, for bars and legends. Same hues as the badges. */
export const OUTCOME_FILL: Record<string, string> = {
  confirmed: "bg-ok",
  conflicting: "bg-bad",
  inconclusive: "bg-warn",
  unchecked: "bg-line-strong",
};

/** Thin horizontal bar: length encodes the value. `highlight` marks the brand's own row. */
export function Meter({ value, label: aria, highlight = false }: { value: number | null | undefined; label: string; highlight?: boolean }) {
  const w = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, value)) * 100;
  return (
    <div role="img" aria-label={`${aria}: ${pct(value)}`} className="h-1.5 w-full min-w-0 overflow-hidden rounded-full bg-track">
      <div className={`h-full rounded-full ${highlight ? "bg-accent" : "bg-bar"}`} style={{ width: `${w}%` }} />
    </div>
  );
}

/** One stacked bar for a mix of outcomes, with a legend that doubles as filter links. */
export function OutcomeBar({ parts, hrefFor }: { parts: Array<{ key: string; n: number }>; hrefFor?: (key: string) => string }) {
  const total = parts.reduce((s, p) => s + p.n, 0);
  return (
    <div className="space-y-3">
      <div role="img" aria-label={parts.map((p) => `${label(p.key)} ${p.n}`).join(", ")} className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-track">
        {total > 0 &&
          parts.filter((p) => p.n > 0).map((p) => <div key={p.key} className={OUTCOME_FILL[p.key]} style={{ width: `${(p.n / total) * 100}%` }} />)}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        {parts.map((p) => {
          const body = (
            <>
              <span className={`inline-block size-2 rounded-full ${OUTCOME_FILL[p.key]}`} aria-hidden />
              <span>{label(p.key)}</span>
              <span className="tabular-nums text-muted">{p.n}</span>
            </>
          );
          return (
            <li key={p.key}>
              {hrefFor ? (
                <Link href={hrefFor(p.key)} className="inline-flex items-center gap-1.5 hover:text-accent-fg">
                  {body}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1.5">{body}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Tiny line chart of a series (0–1), newest last. */
export function Sparkline({ values, label: aria }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const w = 72;
  const h = 24;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - Math.max(0, Math.min(1, v)) * (h - 6)).toFixed(1)}`);
  const last = pts[pts.length - 1].split(",");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={aria} className="text-accent">
      <polyline points={pts.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.25" fill="currentColor" />
    </svg>
  );
}

/** Change between two rates in percentage points, coloured only when it means something. */
export function Delta({ now, before, betterWhenUp = true }: { now: number | null; before: number | null; betterWhenUp?: boolean }) {
  if (now === null || before === null) return null;
  const pts = Math.round((now - before) * 100);
  if (pts === 0) return <span className="text-muted">no change since the previous run</span>;
  const good = pts > 0 === betterWhenUp;
  return (
    <span className={good ? "text-ok-fg" : "text-bad-fg"}>
      {pts > 0 ? "↑" : "↓"} {Math.abs(pts)} pts <span className="text-muted">since the previous run</span>
    </span>
  );
}

/**
 * The one header every page starts with: an optional link back to the list,
 * an optional context line (the website, or an eyebrow), the title, one line of description,
 * and the page actions on the right.
 */
export function PageHeader({
  title,
  description,
  actions,
  back,
  site,
  eyebrow,
  size = "md",
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  site?: string;
  eyebrow?: string;
  size?: "md" | "lg";
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        {back && (
          <Link href={back.href} className="mb-1 inline-flex w-fit items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
            <ArrowLeft aria-hidden className="size-3.5" />
            {back.label}
          </Link>
        )}
        {eyebrow && <p className="mb-1 text-[11px] font-medium tracking-[0.12em] text-muted uppercase">{eyebrow}</p>}
        {site && (
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <SiteLogo site={site} name={shortUrl(site)} size={14} />
            <span className="truncate">{shortUrl(site)}</span>
          </p>
        )}
        <h1 className={`font-semibold tracking-[-0.02em] [overflow-wrap:anywhere] ${size === "lg" ? "text-[28px] leading-9" : "text-2xl leading-8"}`}>
          {title}
        </h1>
        {description && <div className="max-w-3xl text-[13px] leading-5 text-muted">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A status dot, for lists of things that are ready, need attention or have a problem. */
export function StatusDot({ tone }: { tone: "ok" | "warn" | "bad" | "off" }) {
  const c = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", off: "bg-line-strong" }[tone];
  return <span aria-hidden className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${c}`} />;
}

/** A row of key numbers in one container, split by dividers. */
export function KpiStrip({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-[10px] border border-line lg:grid-cols-4 [&>*]:border-line max-lg:[&>*:nth-child(-n+2)]:border-b max-lg:[&>*:nth-child(odd)]:border-r lg:[&>*:not(:last-child)]:border-r">
      {children}
    </div>
  );
}

export function Kpi({
  title,
  value,
  sub,
  aside,
  href,
}: {
  title: string;
  value: ReactNode;
  sub?: ReactNode;
  aside?: ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <div className="text-xs font-medium text-muted">{title}</div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <div className="text-[28px] leading-8 font-semibold tracking-[-0.02em] tabular-nums">{value}</div>
        {aside}
      </div>
      {sub && <div className="mt-1.5 text-xs text-muted">{sub}</div>}
    </>
  );
  return href ? (
    <Link href={href} className="block min-w-0 p-4 hover:bg-panel">
      {body}
    </Link>
  ) : (
    <div className="min-w-0 p-4">{body}</div>
  );
}

/** Segmented control made of links: one selected view, each with a count. */
export function Segmented({ items, label: aria }: { items: Array<{ href: string; label: string; count?: number; active: boolean }>; label: string }) {
  return (
    <nav aria-label={aria} className="scroll-x">
      <div className="inline-flex gap-0.5 rounded-lg bg-hover p-0.5">
        {items.map((it) => (
          <ToggleLink
            key={it.href}
            href={it.href}
            scroll={false}
            aria-current={it.active ? "page" : undefined}
            className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] ${
              it.active ? "bg-surface font-medium text-foreground shadow-raised" : "text-muted hover:text-foreground"
            }`}
          >
            {it.label}
            {it.count !== undefined && <span className="tabular-nums text-subtle">{it.count}</span>}
          </ToggleLink>
        ))}
      </div>
    </nav>
  );
}

/**
 * Page links under a long list: "31–60 of 142", previous, the page numbers (with gaps when
 * there are many) and next. On phones the numbers fold into "Page 2 of 5".
 */
export function Pager({
  page,
  pageCount,
  from,
  to,
  total,
  noun,
  href,
  label: aria,
}: {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  noun: string;
  href: (page: number) => string;
  label: string;
}) {
  if (pageCount <= 1) return null;
  const step = (to: number, children: ReactNode, rel: "prev" | "next") =>
    to < 1 || to > pageCount ? (
      <span aria-disabled="true" className={`${buttonClass("secondary")} pointer-events-none opacity-40`}>
        {children}
      </span>
    ) : (
      <Link href={href(to)} rel={rel} className={buttonClass("secondary")}>
        {children}
      </Link>
    );
  return (
    <nav aria-label={aria} className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
      <span className="tabular-nums text-muted">
        {from}–{to} of {total} {noun}
      </span>
      <div className="flex items-center gap-1">
        {step(page - 1, <><ChevronLeft aria-hidden className="size-4" /> Previous</>, "prev")}
        <span className="px-2 tabular-nums text-muted sm:hidden">
          Page {page} of {pageCount}
        </span>
        <ol className="hidden items-center gap-1 sm:flex">
          {pageWindow(page, pageCount).map((n, i) =>
            n === "gap" ? (
              <li key={`gap${i}`} aria-hidden className="px-1 text-subtle">
                …
              </li>
            ) : (
              <li key={n}>
                <Link
                  href={href(n)}
                  aria-current={n === page ? "page" : undefined}
                  aria-label={`Page ${n}`}
                  className={`inline-grid h-8 min-w-8 place-items-center rounded-md px-2 tabular-nums ${
                    n === page ? "bg-foreground font-medium text-surface" : "text-muted hover:bg-hover hover:text-foreground"
                  }`}
                >
                  {n}
                </Link>
              </li>
            ),
          )}
        </ol>
        {step(page + 1, <>Next <ChevronRight aria-hidden className="size-4" /></>, "next")}
      </div>
    </nav>
  );
}

/** Empty state: icon, a short title, one line on why, and at most one action. */
export function Empty({ children, title, icon: Icon = Inbox, action }: { children?: ReactNode; title?: string; icon?: LucideIcon; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[10px] bg-panel px-6 py-10 text-center">
      <Icon aria-hidden className="size-5 text-subtle" strokeWidth={1.5} />
      {title && <div className="text-sm font-medium">{title}</div>}
      {children && <div className="max-w-md text-[13px] text-muted">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function A({ href, children, className = "", scroll }: { href: string; children: ReactNode; className?: string; scroll?: boolean }) {
  return (
    <Link href={href} scroll={scroll} className={`hover:text-accent-fg hover:underline hover:underline-offset-2 ${className}`}>
      {children}
    </Link>
  );
}

export function Ext({ href, children }: { href: string; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="break-all hover:text-accent-fg hover:underline hover:underline-offset-2">
      {children ?? shortUrl(href)}
    </a>
  );
}

/**
 * A model as people read it: the assistant's logo, the friendly name, and the raw ID in a
 * tooltip. Raw IDs in mono appear only on the Models page.
 */
export function ModelLabel({ model, className = "" }: { model: string; className?: string }) {
  const provider = providerOf(model);
  return (
    <span title={model} className={`inline-flex min-w-0 items-center gap-1.5 align-middle ${className}`}>
      <ProviderLogo model={model} size={16} />
      <span className="truncate">{modelName(model)}</span>
      {provider && <span className="sr-only"> ({providerName(provider)})</span>}
    </span>
  );
}

/**
 * A page named the way people read it: its title (or last path segment), the host in muted
 * text, on one line with an ellipsis, the full URL in a tooltip. Opens the page in a new tab
 * unless `href` points somewhere in the app.
 */
export function PageRef({
  url,
  title,
  type,
  href,
  className = "",
}: {
  url: string;
  title?: string | null;
  type?: string | null;
  href?: string;
  className?: string;
}) {
  const name = pageName(url, title);
  const host = hostOf(url);
  const inner = (
    <>
      <SiteLogo site={url} name={host} size={14} className="self-center" />
      <span className="truncate font-medium text-foreground">{name}</span>
      {name !== host && <span className="shrink-0 text-muted">{host}</span>}
    </>
  );
  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle ${className}`}>
      {href ? (
        <Link href={href} title={url} className="inline-flex min-w-0 items-baseline gap-1.5 hover:underline hover:underline-offset-2">
          {inner}
        </Link>
      ) : (
        <a
          href={url}
          title={url}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex min-w-0 items-baseline gap-1.5 hover:underline hover:underline-offset-2"
        >
          {inner}
        </a>
      )}
      {type && <span className="shrink-0 rounded-md bg-hover px-1.5 text-xs font-normal text-muted">{label(type)}</span>}
    </span>
  );
}

/** Identifiers (model IDs, URLs, costs) in mono, a notch smaller. */
export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[12.5px] ${className}`}>{children}</span>;
}

export type Highlight = HighlightRange;

/**
 * Render text with highlighted ranges. Overlaps are resolved by resolveHighlights: ranges
 * marked `focus` win, otherwise the first in text order; covered ranges keep a link anchor.
 */
export function Highlighted({ text, ranges }: { text: string; ranges: Highlight[] }) {
  const parts: ReactNode[] = [];
  let pos = 0;
  resolveHighlights(ranges).forEach((r, i) => {
    if (r.start > pos) parts.push(text.slice(pos, r.start));
    for (const id of r.coveredIds) parts.push(<span key={`a-${id}`} id={id} aria-hidden />);
    parts.push(
      <mark key={i} id={r.id} title={r.title} className={`rounded px-0.5 ${r.className}`}>
        {text.slice(r.start, r.end)}
      </mark>,
    );
    pos = r.end;
  });
  if (pos < text.length) parts.push(text.slice(pos));
  return <>{parts}</>;
}

export const STANCE_MARK: Record<string, string> = {
  supports: "bg-ok-bg text-inherit",
  contradicts: "bg-bad-bg text-inherit",
  related: "bg-info-bg text-inherit",
};

/** Link that opens the page scrolled to the quote (text fragment). */
export function textFragmentUrl(url: string, quote: string): string {
  const q = quote.replace(/\s+/g, " ").trim();
  const words = q.split(" ");
  const frag =
    words.length > 12
      ? `${encodeURIComponent(words.slice(0, 5).join(" "))},${encodeURIComponent(words.slice(-5).join(" "))}`
      : encodeURIComponent(q);
  return `${url.split("#")[0]}#:~:text=${frag.replace(/-/g, "%2D")}`;
}

/**
 * A titled block. `divider` puts a rule above it, for page-level sections, so a page reads as
 * header, rule, section, rule, section. `aside` puts the title and description in a left
 * column (settings-page style) with the content on the right.
 */
export function Section({
  title,
  children,
  actions,
  description,
  divider = false,
  aside = false,
  id,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  description?: ReactNode;
  divider?: boolean;
  aside?: boolean;
  id?: string;
}) {
  const head = (
    <div className={aside ? "space-y-1" : "flex flex-wrap items-end justify-between gap-x-4 gap-y-2"}>
      <div className="min-w-0 space-y-1">
        <h2 className="text-[15px] leading-6 font-semibold">{title}</h2>
        {description && <p className="max-w-2xl text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="text-[13px]">{actions}</div>}
    </div>
  );
  return (
    <section id={id} className={`scroll-mt-8 ${divider ? "border-t border-line pt-8" : ""}`}>
      {aside ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-10">
          {head}
          <div className="min-w-0">{children}</div>
        </div>
      ) : (
        <div className="space-y-4">
          {head}
          {children}
        </div>
      )}
    </section>
  );
}

/** A form in a card: fields in the body, a footer bar with a hint on the left and the submit button on the right. */
export function FormCard({ children, footer, hint, tone = "default" }: { children: ReactNode; footer: ReactNode; hint?: ReactNode; tone?: "default" | "danger" }) {
  return (
    <div className={`overflow-hidden rounded-[10px] border ${tone === "danger" ? "border-bad/40" : "border-line"}`}>
      <div className="space-y-5 p-5">{children}</div>
      <div
        className={`flex flex-col gap-3 border-t px-5 py-3 sm:flex-row sm:items-center sm:justify-between ${
          tone === "danger" ? "border-bad/30 bg-bad-bg/40" : "border-line bg-panel"
        }`}
      >
        <div className="text-xs text-muted">{hint}</div>
        <div className="flex shrink-0 gap-2">{footer}</div>
      </div>
    </div>
  );
}

/** One labelled form field with optional help text under the label. */
export function Field({ label: name, help, children, htmlFor }: { label: string; help?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium">
        {name}
      </label>
      {help && <p className="-mt-1 text-xs text-muted">{help}</p>}
      {children}
    </div>
  );
}
