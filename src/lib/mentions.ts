import { normalizeWithMap } from "./text/normalize";
import type { Alias, Competitor } from "@/db/schema";

/**
 * Deterministic brand and competitor matching.
 *
 * - Matches at word boundaries, after Unicode normalization.
 * - Bare-word aliases can be case-sensitive ("Neon" matches, "neon lights" doesn't).
 * - Domains are always case-insensitive. Each alias has its own flag.
 */

export type Entity = { name: string; isBrand: boolean; aliases: Alias[] };
export type MentionResult = { entity: string; isBrand: boolean; count: number; firstOffset: number };

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** All [start, end) ranges in `text` (original offsets) where any alias matches. */
export function findAliasRanges(text: string, aliases: Alias[]): Array<[number, number]> {
  const norm = normalizeWithMap(text);
  const lower = normalizeWithMap(text, { lowercase: true });
  const ranges: Array<[number, number]> = [];
  for (const a of aliases) {
    const t = a.text.trim();
    if (!t) continue;
    const isDomain = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(t);
    const cs = a.caseSensitive && !isDomain;
    const hay = cs ? norm : lower;
    const needle = normalizeWithMap(t, { lowercase: !cs }).text;
    // Word boundary: no letter, digit or underscore right before or after. For domains,
    // also no "." or "-" right after, so "neon.com" doesn't match "neon.community".
    const after = isDomain ? "(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])" : "(?![\\p{L}\\p{N}_])";
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(needle).replace(/ /g, "\\s+")}${after}`, "gu");
    for (const m of hay.text.matchAll(re)) {
      const s = m.index!;
      const e = s + m[0].length;
      ranges.push([hay.starts[s], hay.ends[e - 1]]);
    }
  }
  // Merge overlaps so "Neon Postgres" and "Neon" at the same spot count once.
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] < last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

export function brandEntity(project: { name: string; aliases: Alias[]; brandDomains: string[] }): Entity {
  const aliases: Alias[] = [...project.aliases];
  for (const d of project.brandDomains) aliases.push({ text: d, caseSensitive: false });
  if (!aliases.some((a) => a.text.toLowerCase() === project.name.toLowerCase())) {
    aliases.push({ text: project.name, caseSensitive: true });
  }
  return { name: project.name, isBrand: true, aliases };
}

export function competitorEntities(competitors: Competitor[]): Entity[] {
  return competitors.map((c) => {
    const aliases: Alias[] = [...(c.aliases ?? [])];
    if (!aliases.some((a) => a.text.toLowerCase() === c.name.toLowerCase())) {
      aliases.push({ text: c.name, caseSensitive: false });
    }
    if (c.domain) aliases.push({ text: c.domain, caseSensitive: false });
    return { name: c.name, isBrand: false, aliases };
  });
}

export function detectMentions(text: string, entities: Entity[]): MentionResult[] {
  const out: MentionResult[] = [];
  for (const e of entities) {
    const ranges = findAliasRanges(text, e.aliases);
    if (ranges.length) out.push({ entity: e.name, isBrand: e.isBrand, count: ranges.length, firstOffset: ranges[0][0] });
  }
  return out;
}
