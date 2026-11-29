import type { Metadata } from "next";
import { Trophy } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Empty, Kpi, KpiStrip, Meter, ModelLabel, PageHeader, pct, Section, Segmented, Sparkline } from "@/components/ui";
import { type BrandRow, change, heatmap, leaderboard, shareByModel } from "@/lib/market";
import { loadMarket } from "@/lib/market-data";
import { loadProject } from "@/lib/project";
import { SiteLogo } from "@/components/brand";
import { modelKey, shownModels } from "@/lib/queries";
import { enabledModels } from "@/pipeline/run-prompts";

export const metadata: Metadata = { title: "Market" };

/** Distinct series colours: the brand gets the accent, competitors a fixed muted palette (same in both themes). */
const PALETTE = ["oklch(0.65 0.12 160)", "oklch(0.7 0.12 70)", "oklch(0.62 0.13 300)", "oklch(0.66 0.11 20)", "oklch(0.68 0.08 220)", "oklch(0.6 0.06 120)", "oklch(0.58 0.02 75)"];

const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);
const posLabel = (p: number | null) => (p === null ? "not mentioned" : p.toFixed(1));

function Pts({ v, invert = false }: { v: number | null; invert?: boolean }) {
  if (v === null) return <span className="text-subtle">–</span>;
  const pts = Math.round(v * 100);
  if (pts === 0) return <span className="text-muted">0</span>;
  const good = pts > 0 !== invert;
  return (
    <span className={good ? "text-ok-fg" : "text-bad-fg"}>
      {pts > 0 ? "↑" : "↓"}
      {Math.abs(pts)}
    </span>
  );
}

async function Market({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await loadProject(params);
  const sp = await searchParams;
  const base = `/projects/${p.id}/market`;
  const lostOnly = sp.view === "lost";
  const current = await shownModels(p.id, enabledModels().map((m) => modelKey(m.provider, m.model)));
  const extra = typeof sp.models === "string" ? sp.models.split(",").filter(Boolean) : [];
  const models = [...current, ...extra.filter((m) => !current.includes(m))];
  const data = await loadMarket(p, models);
  const { brand, competitors, now, before } = data;

  const header = (description: React.ReactNode) => (
    <PageHeader site={p.websiteUrl} title="Market" description={description} />
  );
  if (!competitors.length)
    return (
      <div className="space-y-6">
        {header("Where your brand stands against its competitors in the models' answers.")}
        <Empty title="No competitors yet" icon={Trophy} action={<Link href={`/projects/${p.id}/settings`} className="text-accent-fg hover:underline">Add competitors in Settings</Link>}>
          The market view compares {brand} with the competitors you track.
        </Empty>
      </div>
    );
  if (!now.length)
    return (
      <div className="space-y-6">
        {header("Where your brand stands against its competitors in the models' answers.")}
        <Empty title="No answers yet" icon={Trophy}>
          Run the prompts first; the leaderboard is built from the answers.
        </Empty>
      </div>
    );

  const rows = leaderboard(now, brand, competitors);
  const prev = before.length ? leaderboard(before, brand, competitors) : null;
  const prevOf = (name: string) => prev?.find((r) => r.name === name) ?? null;
  const me = rows.find((r) => r.isBrand)!;
  const top = rows.find((r) => !r.isBrand && r.answers > 0);
  const colour = new Map<string, string>();
  let ci = 0;
  for (const r of rows) colour.set(r.name, r.isBrand ? "var(--accent)" : PALETTE[ci++ % PALETTE.length]);
  // Each brand's website, for its logo: the project's site, or the competitor's domain.
  const siteOf = (name: string, isBrand: boolean) => (isBrand ? p.websiteUrl : (p.competitors.find((c) => c.name === name)?.domain ?? null));

  const heat = heatmap(now, brand, competitors);
  const lost = heat.filter((h) => h.lost);
  const promptText = new Map(data.prompts.map((pr) => [pr.id, pr.text]));
  const shownHeat = (lostOnly ? lost : heat).sort((a, b) => Number(b.lost) - Number(a.lost));
  const byModel = shareByModel(now, brand, competitors);
  const named = rows.filter((r) => r.answers > 0);
  const maxPos = Math.max(2, ...named.map((r) => r.avgPosition ?? 1));

  return (
    <div className="space-y-8">
      {header(
        <>
          {brand} is <strong className="font-medium text-foreground">#{me.rank} of {rows.length}</strong> tracked brands · {pct(me.shareOfVoice)} share of voice ·{" "}
          {me.avgPosition === null ? "not named in any answer" : me.avgPosition < 1.5 ? "usually named first" : `named ${ordinal(Math.round(me.avgPosition))} on average`} ·{" "}
          {now.length} answers from {models.length} model{models.length === 1 ? "" : "s"}
        </>,
      )}

      <KpiStrip>
        <Kpi title="Rank" value={`#${me.rank}`} sub={`of ${rows.length} brands · by visibility`} />
        <Kpi title="Share of voice" value={pct(me.shareOfVoice)} sub={prev ? <>since previous run: <Pts v={change(me.shareOfVoice, prevOf(brand)?.shareOfVoice ?? null)} /> pts</> : "of all tracked brand mentions"} />
        <Kpi title="Visibility" value={pct(me.visibility)} sub={`${me.answers} of ${now.length} answers name ${brand}`} />
        <Kpi title="Average position" value={posLabel(me.avgPosition)} sub={top ? `top competitor: ${top.name} (${pct(top.shareOfVoice)})` : "no competitor named"} />
      </KpiStrip>

      <Section divider title="Leaderboard" description="Every tracked brand, ranked by visibility, then share of voice. Brands the models never named stay in the list.">
        <div className="table-card">
          <table className="table">
            <thead>
              <tr>
                <th className="w-12 text-right">#</th>
                <th>Brand</th>
                <th className="w-1/4">Visibility</th>
                <th className="text-right" title="Answers naming the brand ÷ answers naming any tracked brand, summed over brands">
                  Share of voice
                </th>
                <th className="text-right" title="Mean rank among the tracked brands an answer names, by first appearance. 1 = named first; lower is better.">
                  Avg position
                </th>
                <th className="text-right">Answers</th>
                <th className="text-right" title="Change in visibility and share of voice since the previous run, in percentage points">
                  Change (vis · SoV)
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const pr = prevOf(r.name);
                return (
                  <tr key={r.name} className={r.isBrand ? "[&>td]:bg-accent-soft/60" : ""}>
                    <td className="text-right tabular-nums text-muted">{r.rank}</td>
                    <td>
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden className="size-2.5 rounded-full" style={{ background: colour.get(r.name) }} />
                        <SiteLogo site={siteOf(r.name, r.isBrand)} name={r.name} size={18} />
                        <span className={r.isBrand ? "font-semibold" : ""}>{r.name}</span>
                        {r.isBrand && <span className="rounded bg-accent-soft px-1.5 text-[11px] text-accent-fg">you</span>}
                      </span>
                    </td>
                    <td>
                      <span className="flex items-center gap-2.5">
                        <span className="w-24 shrink-0">
                          <Meter value={r.visibility} label={`${r.name} visibility`} highlight={r.isBrand} />
                        </span>
                        <span className="tabular-nums">{pct(r.visibility)}</span>
                      </span>
                    </td>
                    <td className="text-right">{r.answers ? pct(r.shareOfVoice) : "–"}</td>
                    <td className={`text-right ${r.avgPosition === null ? "text-subtle" : ""}`}>{posLabel(r.avgPosition)}</td>
                    <td className="text-right text-muted">{r.answers}</td>
                    <td className="text-right whitespace-nowrap">
                      {pr ? (
                        <>
                          <Pts v={change(r.visibility, pr.visibility)} /> <span className="text-subtle">·</span> <Pts v={change(r.shareOfVoice, pr.shareOfVoice)} />
                        </>
                      ) : (
                        <span className="text-subtle">–</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        divider
        title="Prompts"
        description={`Which brands each prompt's answers name, and how early. A prompt is lost when a competitor is named and ${brand} is not: those are the ones to work on.`}
        actions={
          <Segmented
            label="Prompt filter"
            items={[
              { href: base + (extra.length ? `?models=${extra.join(",")}` : ""), label: "All prompts", count: heat.length, active: !lostOnly },
              { href: `${base}?view=lost${extra.length ? `&models=${extra.join(",")}` : ""}`, label: "Content to create", count: lost.length, active: lostOnly },
            ]}
          />
        }
      >
        {shownHeat.length === 0 ? (
          <Empty title="No lost prompts">{brand} is named in every prompt where a competitor is.</Empty>
        ) : (
          <div className="table-card">
            <table className="table">
              <thead>
                <tr>
                  <th className="sticky-col sticky left-0 z-10 min-w-56">Prompt</th>
                  {rows.map((r) => (
                    <th key={r.name} className={`text-center ${r.isBrand ? "text-foreground" : ""}`}>
                      <span className="inline-flex items-center gap-1.5">
                        <SiteLogo site={siteOf(r.name, r.isBrand)} name={r.name} size={16} />
                        {r.name}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownHeat.map((h) => (
                  <tr key={h.promptId}>
                    <td className="sticky-col sticky left-0 z-10 max-w-[22rem] !whitespace-normal">
                      <Link href={`/projects/${p.id}/prompts?prompt=${h.promptId}`} className="hover:text-accent-fg">
                        {promptText.get(h.promptId)}
                      </Link>
                      {h.lost && (
                        <div className="mt-0.5 text-xs text-bad-fg">
                          <span className="mr-1 rounded bg-bad-bg px-1 font-medium">Content to create</span>a competitor is named, {brand} is not
                        </div>
                      )}
                    </td>
                    {rows.map((r) => {
                      const c = h.cells[r.name];
                      const share = c.named / c.answers;
                      return (
                        <td key={r.name} className="text-center" title={`${r.name}: named in ${c.named} of ${c.answers} answers${c.position ? `, best position ${c.position}` : ""}`}>
                          {c.named ? (
                            <span
                              className={`inline-grid h-7 min-w-10 place-items-center rounded-md px-1.5 text-xs font-medium tabular-nums ${r.isBrand ? "text-accent-fg" : "text-foreground"}`}
                              style={{ background: `color-mix(in oklch, ${colour.get(r.name)} ${Math.round(12 + share * 28)}%, transparent)` }}
                            >
                              {ordinal(c.position!)}
                            </span>
                          ) : (
                            <span className="text-subtle">–</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted">Cell = best position across the prompt&apos;s answers; the stronger the colour, the more models name the brand. Hover for counts.</p>
      </Section>

      <div className="grid grid-cols-1 gap-8 border-t border-line pt-8 lg:grid-cols-2">
        <Section title="Positioning" description="Right = mentioned more often. Higher = named earlier. Leaders sit top right.">
          {named.length === 0 ? (
            <Empty>No brand was named yet.</Empty>
          ) : (
            <PositionChart rows={named} colour={colour} maxPos={maxPos} />
          )}
          {rows.some((r) => r.answers === 0) && (
            <p className="text-xs text-muted">Not named in any answer: {rows.filter((r) => r.answers === 0).map((r) => r.name).join(", ")}.</p>
          )}
        </Section>

        <Section title="Share of voice by model" description="How each model splits its mentions between the tracked brands.">
          <div className="space-y-3">
            {byModel.map(({ model, rows: mr }) => {
              const total = mr.reduce((s, r) => s + r.answers, 0);
              return (
                <div key={model} className="space-y-1">
                  <div className="flex items-baseline justify-between text-[13px]">
                    <ModelLabel model={model} />
                    <span className="text-xs text-muted">{total ? `${brand} ${pct(mr.find((r) => r.isBrand)?.shareOfVoice)}` : "no brands named"}</span>
                  </div>
                  <div className="flex h-3 w-full gap-px overflow-hidden rounded-full bg-track" role="img" aria-label={mr.filter((r) => r.answers).map((r) => `${r.name} ${pct(r.shareOfVoice)}`).join(", ")}>
                    {mr
                      .filter((r) => r.answers > 0)
                      .map((r) => (
                        <span key={r.name} title={`${r.name}: ${pct(r.shareOfVoice)}`} style={{ width: `${(r.answers / total) * 100}%`, background: colour.get(r.name) }} />
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {named.map((r) => (
              <li key={r.name} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2 rounded-full" style={{ background: colour.get(r.name) }} />
                {r.name}
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section divider title="Trend" description="Visibility per brand over the runs (latest answer per prompt and model in each run).">
        {data.trend.length < 2 ? (
          <Empty>Trends appear after the second run. This project has {data.trend.length} run so far.</Empty>
        ) : (
          <div className="table-card">
            <table className="table">
              <thead>
                <tr>
                  <th>Brand</th>
                  <th>Visibility over the last {data.trend.length} runs</th>
                  <th className="text-right">First → latest</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const series = data.trend.map((t) => t.rows.find((x) => x.name === r.name)?.visibility ?? 0);
                  return (
                    <tr key={r.name}>
                      <td className={r.isBrand ? "font-semibold" : ""}>{r.name}</td>
                      <td>
                        <Sparkline values={series} label={`${r.name} visibility trend`} />
                      </td>
                      <td className="text-right tabular-nums">
                        {pct(series[0])} → {pct(series[series.length - 1])}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <p className="border-t border-line pt-4 text-xs text-muted">
        <strong className="font-medium">Definitions.</strong> Answers are the latest successful run per prompt and model, current models only. Visibility = answers naming the brand ÷ all answers.
        Share of voice = answers naming the brand ÷ answers naming each tracked brand, summed over brands (one answer counts once per brand). Average position = in answers that name the brand, its rank
        among the tracked brands named, by first appearance (1 = named first; lower is better). Untracked brands are ignored; add them as competitors in Settings to include them.
      </p>
    </div>
  );
}

/** Scatter: x = visibility (0–100%), y = average position (1 at the top). */
function PositionChart({ rows, colour, maxPos }: { rows: BrandRow[]; colour: Map<string, string>; maxPos: number }) {
  const W = 480;
  const H = 260;
  const pad = { l: 36, r: 16, t: 16, b: 32 };
  const x = (v: number) => pad.l + v * (W - pad.l - pad.r);
  const y = (p: number) => pad.t + ((p - 1) / (maxPos - 1)) * (H - pad.t - pad.b);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={rows.map((r) => `${r.name}: visibility ${pct(r.visibility)}, average position ${r.avgPosition?.toFixed(1)}`).join("; ")}>
      <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} fill="none" stroke="var(--gray-6)" />
      <line x1={x(0.5)} x2={x(0.5)} y1={pad.t} y2={H - pad.b} stroke="var(--gray-5)" strokeDasharray="3 3" />
      <line x1={pad.l} x2={W - pad.r} y1={y((1 + maxPos) / 2)} y2={y((1 + maxPos) / 2)} stroke="var(--gray-5)" strokeDasharray="3 3" />
      {[0, 0.5, 1].map((v) => (
        <text key={v} x={x(v)} y={H - pad.b + 16} textAnchor="middle" className="fill-[var(--gray-11)] text-[10px]">
          {Math.round(v * 100)}%
        </text>
      ))}
      <text x={pad.l - 8} y={y(1) + 4} textAnchor="end" className="fill-[var(--gray-11)] text-[10px]">
        1st
      </text>
      <text x={pad.l - 8} y={y(maxPos) + 4} textAnchor="end" className="fill-[var(--gray-11)] text-[10px]">
        {maxPos.toFixed(1)}
      </text>
      {/* Brands on the same spot share one label; labels flip left near the right edge. */}
      {[...Map.groupBy(rows, (r) => `${r.visibility ?? 0}|${r.avgPosition ?? maxPos}`).values()].map((group) => {
        const r0 = group[0];
        const cx = x(r0.visibility ?? 0);
        const cy = y(r0.avgPosition ?? maxPos);
        const left = cx > W * 0.7;
        const hasBrand = group.some((r) => r.isBrand);
        return (
          <g key={group.map((r) => r.name).join("|")}>
            {group.map((r, i) => (
              <circle key={r.name} cx={cx + i * 4} cy={cy} r={r.isBrand ? 7 : 5.5} fill={colour.get(r.name)} stroke="var(--gray-1)" strokeWidth="2" />
            ))}
            <text
              x={left ? cx - 12 : cx + 12 + (group.length - 1) * 4}
              y={cy + 4}
              textAnchor={left ? "end" : "start"}
              className={`text-[11px] ${hasBrand ? "fill-[var(--gray-12)] font-semibold" : "fill-[var(--gray-11)]"}`}
            >
              {group.map((r) => r.name).join(", ")}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export default function Page(props: PageProps<"/projects/[id]/market">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <Market params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
