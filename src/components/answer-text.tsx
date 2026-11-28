import Link from "next/link";
import type { ReactNode } from "react";
import type { Alias } from "@/db/schema";
import { findAliasRanges } from "@/lib/mentions";

/**
 * Model answers come back as Markdown. This renders the common subset (headings, lists, tables,
 * bold, code, links) without a dependency, and highlights brand and competitor names, so the
 * answer reads the way the user saw it. The stored raw text is unchanged (quotes and offsets
 * always refer to it; the full answer view shows it as is).
 */
export type ClaimSpan = { text: string; outcome: string; title: string; href?: string };

const CLAIM_LINE: Record<string, string> = {
  confirmed: "decoration-ok",
  conflicting: "decoration-bad",
  inconclusive: "decoration-warn",
  unchecked: "decoration-line-strong",
};

export function AnswerText({ text, brand, competitors, claims = [] }: { text: string; brand: Alias[]; competitors: Alias[]; claims?: ClaimSpan[] }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  const inline = (s: string, key: string) => <Inline key={key} text={s} brand={brand} competitors={competitors} claims={claims} />;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push(<hr key={`hr${i}`} className="border-line" />);
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(
        <h4 key={i} className="pt-2 text-[14px] font-semibold text-foreground">
          {inline(h[2], `h${i}`)}
        </h4>,
      );
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={`t${i}`} className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-[13px]">
            <thead className="bg-panel text-left text-muted">
              <tr>
                {head?.map((c, j) => (
                  <th key={j} className="px-2.5 py-1.5 font-normal">
                    {inline(c, `th${i}-${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k} className="border-t border-line">
                  {r.map((c, j) => (
                    <td key={j} className="px-2.5 py-1.5 align-top">
                      {inline(c, `td${i}-${k}-${j}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const li = /^\s*([-*•]|\d+[.)])\s+/;
    if (li.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: Array<{ depth: number; text: string }> = [];
      while (i < lines.length && li.test(lines[i])) {
        const indent = /^\s*/.exec(lines[i])![0].length;
        items.push({ depth: indent >= 2 ? 1 : 0, text: lines[i].replace(li, "") });
        i++;
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={`l${i}`} className={`space-y-1 pl-5 ${ordered ? "list-decimal" : "list-disc"} marker:text-subtle`}>
          {items.map((it, k) => (
            <li key={k} className={it.depth ? "ml-4" : ""}>
              {inline(it.text, `li${i}-${k}`)}
            </li>
          ))}
        </List>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i]) && !/^(#{1,6})\s/.test(lines[i]) && !li.test(lines[i]) && !/^\s*\|/.test(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(<p key={`p${i}`}>{inline(para.join(" "), `p${i}`)}</p>);
  }
  return <div className="space-y-3 text-[14px] leading-6">{blocks}</div>;
}

/** **bold**, `code` and [links](url), with brand and competitor names highlighted in plain runs. */
function Inline({ text, brand, competitors, claims }: { text: string; brand: Alias[]; competitors: Alias[]; claims: ClaimSpan[] }) {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:[^)\s]+)\)|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g;
  let pos = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  const plain = (s: string) => out.push(<Spans key={k++} text={s} brand={brand} competitors={competitors} claims={claims} />);
  while ((m = re.exec(text))) {
    if (m.index > pos) plain(text.slice(pos, m.index));
    if (m[1] !== undefined)
      out.push(
        <strong key={k++} className="font-semibold text-foreground">
          <Names text={m[1]} brand={brand} competitors={competitors} />
        </strong>,
      );
    else if (m[5] !== undefined)
      out.push(
        <em key={k++}>
          <Names text={m[5]} brand={brand} competitors={competitors} />
        </em>,
      );
    else if (m[2] !== undefined)
      out.push(
        <code key={k++} className="rounded bg-hover px-1 font-mono text-[12.5px]">
          {m[2]}
        </code>,
      );
    else
      out.push(
        <a key={k++} href={m[4]} target="_blank" rel="noreferrer noopener" className="text-accent-fg hover:underline">
          {m[3]}
        </a>,
      );
    pos = m.index + m[0].length;
  }
  if (pos < text.length) plain(text.slice(pos));
  return <>{out}</>;
}

function Names({ text, brand, competitors }: { text: string; brand: Alias[]; competitors: Alias[] }) {
  const ranges = [
    ...findAliasRanges(text, brand).map(([s, e]) => ({ s, e, brand: true })),
    ...findAliasRanges(text, competitors).map(([s, e]) => ({ s, e, brand: false })),
  ].sort((a, b) => a.s - b.s);
  if (!ranges.length) return <>{text}</>;
  const out: ReactNode[] = [];
  let pos = 0;
  ranges.forEach((r, j) => {
    if (r.s < pos) return;
    if (r.s > pos) out.push(text.slice(pos, r.s));
    out.push(
      <mark
        key={j}
        title={r.brand ? "Your brand" : "Competitor"}
        className={`rounded px-0.5 text-inherit ${r.brand ? "bg-ok-bg font-medium" : "bg-selected"}`}
      >
        {text.slice(r.s, r.e)}
      </mark>,
    );
    pos = r.e;
  });
  if (pos < text.length) out.push(text.slice(pos));
  return <>{out}</>;
}

/** Claim spans first (a model's sentence that became a claim), then names in the remaining text. */
function Spans({ text, brand, competitors, claims }: { text: string; brand: Alias[]; competitors: Alias[]; claims: ClaimSpan[] }) {
  const hits: Array<{ s: number; e: number; c: ClaimSpan }> = [];
  for (const c of claims) {
    const needle = c.text.trim();
    if (needle.length < 8) continue;
    const at = text.indexOf(needle);
    if (at >= 0 && !hits.some((h) => at < h.e && at + needle.length > h.s)) hits.push({ s: at, e: at + needle.length, c });
  }
  if (!hits.length) return <Names text={text} brand={brand} competitors={competitors} />;
  hits.sort((a, b) => a.s - b.s);
  const out: ReactNode[] = [];
  let pos = 0;
  hits.forEach((h, j) => {
    if (h.s > pos) out.push(<Names key={`n${j}`} text={text.slice(pos, h.s)} brand={brand} competitors={competitors} />);
    const body = <Names text={text.slice(h.s, h.e)} brand={brand} competitors={competitors} />;
    const cls = `underline decoration-2 underline-offset-4 ${CLAIM_LINE[h.c.outcome] ?? CLAIM_LINE.unchecked}`;
    out.push(
      h.c.href ? (
        <Link key={`c${j}`} href={h.c.href} title={h.c.title} className={`${cls} hover:bg-hover`}>
          {body}
        </Link>
      ) : (
        <span key={`c${j}`} title={h.c.title} className={cls}>
          {body}
        </span>
      ),
    );
    pos = h.e;
  });
  if (pos < text.length) out.push(<Names key="tail" text={text.slice(pos)} brand={brand} competitors={competitors} />);
  return <>{out}</>;
}
