import { describe, expect, it } from "vitest";
import { resolveHighlights, type HighlightRange } from "@/lib/text/highlights";

// The Netlify blog sentence: quoted by three claims with different labels.
const S = { start: 100, end: 220 };
const red = (id: string, extra: Partial<HighlightRange> = {}): HighlightRange => ({ ...S, id, className: "bad", ...extra });
const green = (id: string, extra: Partial<HighlightRange> = {}): HighlightRange => ({ ...S, id, className: "ok", ...extra });

describe("resolveHighlights", () => {
  const table: Array<{ name: string; ranges: HighlightRange[]; kept: Array<[string, string, string[]]> }> = [
    {
      name: "without a focus claim, the first quote in text order wins (as before)",
      ranges: [red("q-functions"), green("q-build-minutes"), green("q-100gb")],
      kept: [["q-functions", "bad", ["q-build-minutes", "q-100gb"]]],
    },
    {
      name: "opened from a claim, that claim's quote and colour win the overlap",
      ranges: [red("q-functions"), green("q-build-minutes", { focus: true }), green("q-100gb")],
      kept: [["q-build-minutes", "ok", ["q-functions", "q-100gb"]]],
    },
    {
      name: "a focus quote that only partly overlaps still wins; non-overlapping quotes stay",
      ranges: [
        { start: 0, end: 50, id: "q-a", className: "info" },
        { start: 40, end: 120, id: "q-b", className: "bad" },
        { start: 90, end: 150, id: "q-c", className: "ok", focus: true },
        { start: 160, end: 170, id: "q-d", className: "bad" },
      ],
      kept: [
        ["q-a", "info", []],
        ["q-c", "ok", ["q-b"]],
        ["q-d", "bad", []],
      ],
    },
    {
      name: "empty ranges are ignored",
      ranges: [{ start: 5, end: 5, id: "q-empty", className: "bad" }, green("q-x")],
      kept: [["q-x", "ok", []]],
    },
  ];
  it.each(table)("$name", ({ ranges, kept }) =>
    expect(resolveHighlights(ranges).map((r) => [r.id, r.className, r.coveredIds])).toEqual(kept));

  it("returns kept ranges in text order and never overlapping", () => {
    const out = resolveHighlights([
      { start: 50, end: 60, className: "a", focus: true },
      { start: 0, end: 55, className: "b" },
      { start: 70, end: 80, className: "c" },
    ]);
    expect(out.map((r) => [r.start, r.end])).toEqual([
      [50, 60],
      [70, 80],
    ]);
  });
});
