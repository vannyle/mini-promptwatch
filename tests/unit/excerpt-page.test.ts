import { describe, expect, it } from "vitest";
import { excerptPage, GAP } from "@/lib/excerpt-page";

const TEXT = ["Intro line about the company.", "Free includes 300 credits per month.", "Unrelated marketing copy.", "Pro costs $20 per month.", "Footer links."].join("\n");
const q = (id: string, s: string) => ({ id, start: TEXT.indexOf(s), end: TEXT.indexOf(s) + s.length });

describe("excerptPage", () => {
  it("keeps only the lines with quotes, remaps offsets and marks the gaps", () => {
    const quotes = [q("a", "300 credits per month"), q("b", "$20 per month")];
    const r = excerptPage(TEXT, quotes);
    expect(r.text).toBe(`[…]\nFree includes 300 credits per month.${GAP}Pro costs $20 per month.\n[…]`);
    for (const x of r.quotes) {
      const orig = quotes.find((o) => o.id === x.id)!;
      expect(r.text.slice(x.start, x.end)).toBe(TEXT.slice(orig.start, orig.end));
    }
  });
  it("merges overlapping quotes on the same line", () => {
    const r = excerptPage(TEXT, [q("a", "Free includes"), q("b", "300 credits")]);
    expect(r.text).toBe("[…]\nFree includes 300 credits per month.\n[…]");
    expect(r.quotes.map((x) => r.text.slice(x.start, x.end))).toEqual(["Free includes", "300 credits"]);
  });
  it("keeps a quote that spans lines, and needs no gap marker at the edges", () => {
    const s = "Intro line about the company.\nFree includes";
    const r = excerptPage(TEXT, [{ id: "a", start: 0, end: s.length }]);
    expect(r.text.startsWith("Intro line")).toBe(true);
    expect(r.text.slice(r.quotes[0].start, r.quotes[0].end)).toBe(s);
  });
  it("returns no text for a page without quotes", () => expect(excerptPage(TEXT, [])).toEqual({ text: "", quotes: [] }));
});
