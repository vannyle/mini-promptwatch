# Visual design: from prototype to product

Status: implemented 26 Nov 2026 (tokens, Geist fonts, sidebar shell, page header, restyled pages, Needs attention, claim side panel, collapsed detail, shortcut bar); polish pass 28 Nov 2026 (section 5). Open items are in section 6.
Companion to [UX-RESEARCH.md](UX-RESEARCH.md), which covers structure and workflow. This file covers how it looks.

## 1. Why it reads as a prototype today

| What you see | Why it looks unfinished |
|---|---|
| A plain text header ("Mini Promptwatch") over a centred page | No app shell. Real products have a sidebar or top bar with a workspace/project switcher, so the page feels like a place, not a document. |
| System font, Tailwind default grays | Nothing is chosen. Vercel ships Geist; Linear uses Inter with Inter Display for headings. A deliberate typeface and type scale is the cheapest big upgrade. |
| Every block is a bordered box (tiles, run bar, fix cards, details) | Boxes inside boxes. Geist's guidance is the opposite: avoid cards and nested panels, use spacing and type for structure, colour only for meaning. Linear: "structure should be felt, not seen". |
| UPPERCASE tile labels, 2xl numbers, thick dark bars | Default dashboard-template styling. Product UIs use small sentence-case labels, a clear number style, and thin bars. |
| Saturated Tailwind green and red (emerald-500, red-500) | Too loud next to a neutral UI. Linear moved to warmer, less saturated grays and keeps chrome colour low. |
| No page header pattern | Each page starts differently. Products repeat one header: title, one-line description, primary action on the right. |
| Pills for filters, dashed boxes for empty states, no icons | Prototype defaults. Products use segmented controls, empty states with an icon, a title, one line and one action, and a small set of thin icons. |

## 2. What Vercel and Linear do

**Vercel (Geist)**
- Typeface: Geist Sans for UI, Geist Mono for code, paths, IDs and numbers that are identifiers.
- Named type roles instead of ad-hoc sizes: title, heading-24/20/16, body, label, caption.
- Monochrome by default; colour only for meaning, always paired with a non-colour cue (text or icon).
- Few borders, no ornamental shadows or gradients, no pills for ordinary metadata.
- Tables at full width, numeric columns right-aligned (headers included).
- Dashboard navigation moved from horizontal tabs to a resizable sidebar that can be hidden, with a bottom bar on mobile.
- Light and dark themes follow the system setting.

**Linear (2024 redesign and March 2026 refresh)**
- Navigation recedes, content leads: the sidebar is a few notches dimmer than the work area. "Don't compete for attention you haven't earned."
- Fewer and smaller icons; no coloured icon backgrounds.
- Softer separators; compact tabs with small text.
- Warm, low-saturation grays (not cool blue-gray, not muddy).
- Themes generated in LCH from three inputs: base colour, accent colour and contrast. That keeps every gray step perceptually even and makes dark mode and high contrast nearly free.
- Inter Display for headings, Inter for everything else.
- Consistent header bars: actions always in the same place.

## 2b. Other reference products

| Product | What it does well | What to borrow here |
|---|---|---|
| **Stripe** (dashboard) | Dense, calm tables; 14px UI text; tabular, right-aligned money; monospace for IDs. The 2024 refresh tightened density and softened the palette (secondary write-ups). | Right-aligned numbers, mono for model IDs and costs, 40px rows, drill-downs that keep the list in view. |
| **Sentry** (issue details, new design language) | Strong hierarchy and progressive disclosure: highlights first, detail in drawers. Breadcrumbs moved to a slide-out panel with search and filter. Shipped behind a "Try new UI" toggle. | Claim detail: verdict and highlights first, the full source table and check history in a drawer or collapsed sections. |
| **PostHog** (Nov 2026 web app) | Home leads with "what needs attention today" and pinned metrics; a five-item nav rail grouped by the question each product answers; a command palette. | Overview opens on what changed and what needs attention; nav items named after questions (Answers, Claims, Fixes); ⌘K. |
| **Supabase** (Studio) | Dark-first, near-black surfaces, one green accent, dense 4px grid; design system built on Radix, shadcn/ui and Geist ideas. | One accent colour only; a dark theme that is designed, not inverted. |
| **Attio** (CRM) | Reviewers single out a clean, fast, Notion-like table UI; records open in a side panel; views are saved filters. | Claims and Answers as saved views; open a claim in a side panel without leaving the queue. |

Common to all of them: a sidebar or rail for navigation, one accent colour, 13–14px UI text, tables as the main surface, detail in a panel or drawer, and a command palette.

## 2c. Dashboard patterns used

Common patterns from shadcn-style SaaS dashboards (neutral OKLCH tokens, Lucide icons), and what we did with each:

| Pattern | Here |
|---|---|
| Projects directory: eyebrow, large title, one line of description, **New project** on the right, a search box, then one card per project (icon tile, name, domain with a globe icon, a footer row above a divider). | Projects page built this way, with a short "How it works" strip below a divider. The search box appears from four projects. |
| Project creation on its own focused, narrow page: label, input, description; a footer above a rule with a hint on the left and **Create project →** on the right. | `/projects/new`, with **Fill with AI** next to the website field. |
| Page header: back link, then a website line (globe + host), title, one description line, actions on the right. | `PageHeader` takes `back`, `site` and `eyebrow`; every project page shows the site line, and detail pages use the back link. |
| Quiet section dividers; dashboard tiles with 10px corners and a hairline border. | `Section divider` puts a rule above page-level sections; the KPI strip and lists keep their hairline cards. |
| Sidebar: a back row, then grouped navigation with small group labels; Settings and utilities in the footer. | Project sidebar: "All projects", then **Visibility** (Overview, Answers, Market) and **Fact-check** (Claims, Needs update, Sources); Settings and the theme switch at the bottom. |
| Theme menu: Light / Dark / System, saved per browser, applied before paint. | Theme switch in the sidebar footer (and in the phone menu); a pre-paint script applies the saved choice. |
| Tables: muted header surface with normal-weight muted labels, hover tint, the table inside the card's rounded border. | `.table` header uses the panel tint; tables sit in `.table-card`. |
| Settings lists: one row per capability with a status dot, title, description and state. | The **Models** page uses that row for answer and fact-check models. |

Not taken: a 4px control radius (we keep 6px, closer to Vercel/Linear), Inter (we keep Geist), sticky table headers and table pagination (lists here are short).

## 3. Spec for this app

### 3.1 Shell
- **Left sidebar, 232px**, one step darker than the page (`--surface-sidebar`), no border, just the tone change.
  - Top: project switcher (name + site favicon/initial, opens a list of projects, "New project").
  - Nav, in workflow order, 16px icons (lucide, 1.5 stroke): Overview, Answers, Claims, Needs update (with count), Sources.
  - Bottom: Settings, and the run status ("Running · extracting 12/40") so progress is visible on every page.
- **Main area**: max-width 1200px, 32px side padding (16px on phones).
- **Page header**, the same on every page: title (heading-20), one-line description (muted), primary action on the right (for example "Run all" on Overview, "Add prompts" on Answers).
- **Mobile**: sidebar becomes a top bar with the project switcher and a menu; no sideways scrolling.

### 3.2 Type
- Load **Geist Sans** and **Geist Mono** with `next/font` (the `geist` package), no layout shift.
- Scale (px / line-height / weight):
  - page title 20 / 28 / 600, letter-spacing -0.01em
  - section heading 14 / 20 / 600
  - body and table cells 14 / 20 / 400
  - UI label, table header, caption 12 / 16 / 500, sentence case, muted
  - metric 28 / 32 / 600, tabular numbers
- Mono for URLs, model IDs (`anthropic:claude-sonnet-5-5`), costs and offsets.

### 3.3 Colour tokens (OKLCH, light and dark)
- **Neutrals**: 12-step warm gray (`--gray-1` … `--gray-12`), hue about 80, very low chroma. Roles:
  - 1 page, 2 sidebar and subtle fills, 3 hover, 4 pressed/selected
  - 6 borders (used sparingly), 7 strong borders and focus ring
  - 9–10 icons and muted text, 11 secondary text, 12 primary text
- **Accent**: one blue for links, focus and the selected nav item. Nothing else.
- **Semantic**, softened (lower chroma than Tailwind 500s): confirmed green, conflicting red, inconclusive amber, neutral for "not checked". Each has a `-bg` (badge fill), `-fg` (text) and `-solid` (bars and dots).
- Dark mode: the same tokens, regenerated, not a separate palette.

### 3.4 Surfaces and shape
- Structure from spacing and dividers, not boxes. Only three things get a container: the KPI strip, dialogs and menus.
- Radius: 6px for controls and badges, 10px for containers.
- Borders 1px at `--gray-6`. Shadows only on floating layers (menus, dialogs, toasts).
- Spacing on a 4px grid: 8 inside a group, 16–24 between groups, 40 between sections.

### 3.5 Components
- **KPI strip**: one container split by vertical dividers. Each metric shows its label, number, delta and sparkline. Replaces the three separate tiles.
- **Buttons**: 32px high (28px small). Primary is a solid fill in `--gray-12` with `--gray-1` text; secondary has a 1px border; ghost has no border. A shortcut can sit inside the button as a `kbd`.
- **Segmented control** for view filters (Needs review / Confirmed / …), with counts.
- **Status badge**: a dot plus a label on a soft fill. No outlined pills.
- **Tables**:
  - 40px rows, 12px muted headers, sticky header, row hover in `--gray-3`.
  - Numbers right-aligned in mono or tabular figures; the selected row gets an accent bar on the left.
  - Row actions appear on hover or focus (always shown on touch screens).
- **Bars**: 6px high, track `--gray-4`, fill `--gray-9`. The brand's own row is filled with the accent, so it stands out against competitors.
- **Empty state**: a 20px icon, a title, one line of text and one action, centred in the space. No dashed border.
- **Loading**: skeleton rows shaped like the table, plus a specific label ("Loading claims…").
- **Side panel**: opening a claim from the queue slides a panel in from the right (Attio, Sentry), so the list stays in view; the full page stays available by URL.
- **"Needs attention" first on Overview** (PostHog): a short list above the metrics of what changed since the last run (new conflicting claims, new pages to fix, mention-rate drop).
- **Command menu (⌘K)**: jump to a project, page, claim or action. Both Vercel and Linear treat it as primary navigation. Optional, but it signals a "real product".

### 3.6 Motion
- 120–150ms ease-out on hover, press and the selected row. No motion on data (numbers don't count up).

## 4. Build order

1. Tokens (gray scale, accent, semantic, radius, spacing) and fonts in `globals.css` and `layout.tsx`.
2. App shell: sidebar with project switcher, page header component, mobile top bar.
3. Base components in `ui.tsx`: Button, Badge, SegmentedControl, KPI strip, Empty, table styles.
4. Restyle the pages onto them: Overview, Answers, Claims, claim detail, Needs update, Sources, Settings, run view.
5. Dark mode pass and a phone-width pass.
6. Optional: ⌘K command menu.

New dependencies: `geist` (fonts) and `lucide-react` (icons). Both are small, and both are what the reference products or their open-source kits use.

## 5. Polish pass (28 Nov 2026)

What changed after a page-by-page audit (13 pages in light, dark and at 390px), and why.

| Before | After | Why |
|---|---|---|
| Raw model IDs (`anthropic:claude-sonnet-5-5`) in tables, chips and alerts | `ModelLabel`: a small provider tile, the friendly name, the raw ID in a tooltip. Mono IDs stay only on the Models page | People read names; IDs are configuration |
| Long URLs wrapping mid-word (`docs.netlify.com/manage/accounts-and-billing/…`) | `PageRef`: the page title (or its last path segment), the host in muted text, the type chip, one line with an ellipsis, the full URL on hover | Recognition over recall; rows keep one height |
| Claim verdict as a paragraph of URLs | Outcome badge, one sentence built in code ("3 brand pages contradict it; a blog post supports it"), then the key pages with their stance, deciding page first. A rule's own reason is kept when it applies | Lead with the answer, then the evidence |
| Model excerpts with markdown (`\| **Build Minutes** \|`) | Plain text for display; stored quotes are untouched, since they are verified against the page | Noise removal without touching the audit trail |
| The stance on every source and every quote | Once per source; a quote repeats it only when it differs or is past | Differences stand out |
| Accurate/Inaccurate buttons with key hints on every row | A compact ✓/✕ control with tooltips and `aria-pressed`; key hints only in the shortcut bar; full buttons on the claim page | A calmer list |
| Wide tables scrolling sideways on phones | Answers become one card per prompt; Claims fold the status into the claim; secondary columns hide below 640px | No sideways scrolling anywhere at 390px |
| No global search | ⌘K / Ctrl+K command menu: the current project's pages, its claims, other projects, Run a full check, New project, theme. A modal `<dialog>` with a combobox and listbox (↑/↓, Home/End, Enter, Esc), focus returned on close; a Search… button with the shortcut in the sidebar | The fastest way around for keyboard users, and a pattern every reference product has |
| Silent actions | One toast pattern in a polite live region after marking a claim, saving settings, applying suggestions, starting a run or re-check, and changing the theme | Feedback that screen readers hear too |
| Things appeared without motion | 150–180ms ease-out for the menu, side panels and toasts; transitions off under `prefers-reduced-motion` | Continuity without delay |
| "claim(s) · citation(s)" | Proper plurals | Detail that reads as finished |

## 6. Open items

1. **"Needs attention" is a snapshot**, not a strict diff since the last run: claims have no per-run timestamps yet, so "new since last run" needs a small schema change.
2. **Answer view in a side panel** from the Answers grid works on wide screens; on phones it opens full screen.
3. **Favicons** for projects and pages instead of initials (needs a fetch and a cache; skipped to keep the app offline-friendly).
4. **Optimistic marks**: marking a claim waits for the server round trip (about 100ms locally); an optimistic update would make it instant.

## Sources
- Vercel Geist: https://vercel.com/geist, https://vercel.com/geist/font, https://vercel.com/design.md
- Vercel dashboard navigation: https://vercel.com/changelog/new-dashboard-navigation-available, https://vercel.com/changelog/dashboard-navigation-redesign-rollout
- Linear, "A calmer interface for a product in motion" (12 Mar 2026): https://linear.app/blog/behind-the-latest-design-refresh
- Linear, "How we redesigned the Linear UI (part II)": https://linear.app/blog/how-we-redesigned-the-linear-ui
- Linear UI refresh changelog: https://linear.app/changelog/2026-03-12-ui-refresh
- Sentry: https://blog.sentry.io/sentry-has-a-bold-new-look, https://sentry.io/changelog/new-issue-details-ui-now-available/
- PostHog: https://posthog.com/blog/accidentally-launched-new-ui, https://posthog.com/blog/redesigned-nav-menu
- Supabase design system: https://supabase.com/design-system
- Attio reviews: https://www.g2.com/products/attio/reviews, https://www.techradar.com/pro/software-services/attio-crm-review
- Stripe (secondary write-ups, not official): https://skill-wiki.github.io/atom/frontend-design/feedback-stripe-redesign-2024, https://www.saasframe.io/examples/stripe-payments-dashboard
