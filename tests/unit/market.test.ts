import { describe, expect, it } from "vitest";
import { change, heatmap, leaderboard, positionsIn, shareByModel, type Answer } from "@/lib/market";

const a = (promptId: string, model: string, named: Array<[string, number]>, brand = "Neon"): Answer => ({
  promptId,
  model,
  mentions: named.map(([entity, firstOffset]) => ({ entity, isBrand: entity === brand, firstOffset })),
});

describe("positionsIn", () => {
  it("ranks tracked brands by first appearance and ignores untracked ones", () => {
    const p = positionsIn(a("p", "m", [["Supabase", 40], ["Other", 5], ["Neon", 100]]), new Set(["Neon", "Supabase"]));
    expect([...p]).toEqual([
      ["Supabase", 1],
      ["Neon", 2],
    ]);
  });
});

describe("leaderboard", () => {
  const answers = [
    a("p1", "m1", [["Neon", 0], ["Supabase", 50]]),
    a("p1", "m2", [["Supabase", 0], ["Neon", 10]]),
    a("p2", "m1", [["Neon", 3]]),
    a("p2", "m2", []),
  ];
  const rows = leaderboard(answers, "Neon", ["Supabase", "Xata"]);

  it("computes visibility, share of voice and average position", () => {
    const neon = rows.find((r) => r.name === "Neon")!;
    expect(neon).toMatchObject({ answers: 3, visibility: 0.75, shareOfVoice: 0.6, avgPosition: 4 / 3, rank: 1, isBrand: true });
    const supa = rows.find((r) => r.name === "Supabase")!;
    expect(supa).toMatchObject({ answers: 2, visibility: 0.5, shareOfVoice: 0.4, avgPosition: 1.5, rank: 2 });
  });

  it("keeps brands that were never named, last, with no position", () => {
    expect(rows[2]).toMatchObject({ name: "Xata", answers: 0, visibility: 0, shareOfVoice: 0, avgPosition: null, rank: 3 });
  });

  it("returns nulls when there are no answers", () => {
    expect(leaderboard([], "Neon", ["Supabase"])[0]).toMatchObject({ visibility: null, shareOfVoice: null, avgPosition: null });
  });
});

describe("shareByModel", () => {
  it("splits the leaderboard per model", () => {
    const out = shareByModel([a("p", "m1", [["Neon", 0]]), a("p", "m2", [["Supabase", 0]])], "Neon", ["Supabase"]);
    expect(out.map((x) => [x.model, x.rows[0].name])).toEqual([
      ["m1", "Neon"],
      ["m2", "Supabase"],
    ]);
  });
});

describe("heatmap", () => {
  it("marks prompts where a competitor is named and the brand is not as lost", () => {
    const rows = heatmap([a("p1", "m1", [["Supabase", 0]]), a("p2", "m1", [["Neon", 0]]), a("p3", "m1", [])], "Neon", ["Supabase"]);
    expect(rows.map((r) => [r.promptId, r.lost])).toEqual([
      ["p1", true],
      ["p2", false],
      ["p3", false],
    ]);
    expect(rows[0].cells.Supabase).toEqual({ position: 1, answers: 1, named: 1 });
  });
});

describe("change", () => {
  it.each([
    [0.5, 0.25, 0.25],
    [null, 0.2, null],
    [0.2, null, null],
  ])("%s vs %s → %s", (now, before, expected) => {
    expect(change(now, before)).toBe(expected);
  });
});
