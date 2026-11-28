/**
 * Market position: where the brand stands against its competitors in the models' answers.
 * Pure functions over stored mentions, so the definitions are testable and shown on the page.
 *
 * An "answer" is one successful run (latest per prompt × model, current models only).
 * Tracked brands are the project's brand plus its competitors; untracked names are ignored.
 *
 * - Visibility: answers that name the brand ÷ all answers.
 * - Share of voice: answers that name the brand ÷ (sum over tracked brands of answers naming
 *   that brand). One answer counts once per brand, however often it repeats the name.
 * - Average position: in each answer that names the brand, its rank among the tracked brands
 *   it names, by first appearance (1 = named first). Mean over those answers; lower is better.
 */

export type Mention = { entity: string; isBrand: boolean; firstOffset: number };
export type Answer = { promptId: string; model: string; mentions: Mention[] };
export type BrandRow = {
  name: string;
  isBrand: boolean;
  answers: number;
  visibility: number | null;
  shareOfVoice: number | null;
  avgPosition: number | null;
  rank: number;
};

/** Rank (1-based) of each tracked brand named in one answer, by first appearance. */
export function positionsIn(answer: Answer, tracked: Set<string>): Map<string, number> {
  const named = answer.mentions.filter((m) => tracked.has(m.entity)).sort((a, b) => a.firstOffset - b.firstOffset);
  const out = new Map<string, number>();
  named.forEach((m) => {
    if (!out.has(m.entity)) out.set(m.entity, out.size + 1);
  });
  return out;
}

/** The leaderboard: every tracked brand, including ones never named, ranked by visibility then share of voice. */
export function leaderboard(answers: Answer[], brand: string, competitors: string[]): BrandRow[] {
  const names = [brand, ...competitors.filter((c) => c !== brand)];
  const tracked = new Set(names);
  const named = new Map<string, number>(names.map((n) => [n, 0]));
  const posSum = new Map<string, number>(names.map((n) => [n, 0]));
  for (const a of answers) {
    for (const [name, pos] of positionsIn(a, tracked)) {
      named.set(name, named.get(name)! + 1);
      posSum.set(name, posSum.get(name)! + pos);
    }
  }
  const totalNamed = [...named.values()].reduce((s, n) => s + n, 0);
  const rows = names.map((name) => {
    const n = named.get(name)!;
    return {
      name,
      isBrand: name === brand,
      answers: n,
      visibility: answers.length ? n / answers.length : null,
      shareOfVoice: totalNamed ? n / totalNamed : null,
      avgPosition: n ? posSum.get(name)! / n : null,
      rank: 0,
    };
  });
  rows.sort(
    (a, b) =>
      (b.visibility ?? -1) - (a.visibility ?? -1) ||
      (b.shareOfVoice ?? -1) - (a.shareOfVoice ?? -1) ||
      (a.avgPosition ?? 99) - (b.avgPosition ?? 99) ||
      Number(b.isBrand) - Number(a.isBrand),
  );
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

/** Share of voice per model: the leaderboard computed over each model's answers. */
export function shareByModel(answers: Answer[], brand: string, competitors: string[]): Array<{ model: string; rows: BrandRow[] }> {
  const models = [...new Set(answers.map((a) => a.model))];
  return models.map((model) => ({ model, rows: leaderboard(answers.filter((a) => a.model === model), brand, competitors) }));
}

export type HeatCell = { position: number | null; answers: number; named: number };

/**
 * Prompt × brand: across the prompt's answers (one per model), how many name the brand and its
 * best position. A prompt is "lost" when a competitor is named in it and the brand never is.
 */
export function heatmap(answers: Answer[], brand: string, competitors: string[]) {
  const names = [brand, ...competitors.filter((c) => c !== brand)];
  const tracked = new Set(names);
  const byPrompt = new Map<string, Answer[]>();
  for (const a of answers) byPrompt.set(a.promptId, [...(byPrompt.get(a.promptId) ?? []), a]);
  const rows = [...byPrompt.entries()].map(([promptId, list]) => {
    const cells: Record<string, HeatCell> = Object.fromEntries(names.map((n) => [n, { position: null, answers: list.length, named: 0 }]));
    for (const a of list)
      for (const [name, pos] of positionsIn(a, tracked)) {
        const c = cells[name];
        c.named++;
        c.position = c.position === null ? pos : Math.min(c.position, pos);
      }
    const lost = cells[brand].named === 0 && competitors.some((c) => cells[c]?.named > 0);
    return { promptId, cells, lost };
  });
  return rows;
}

/** Change between two values, or null when either side is missing. */
export function change(now: number | null, before: number | null): number | null {
  return now === null || before === null ? null : now - before;
}
