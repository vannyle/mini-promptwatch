import { describe, expect, it } from "vitest";
import { pageOf, pageWindow, paginate } from "@/lib/paginate";

describe("paginate", () => {
  const items = Array.from({ length: 142 }, (_, i) => i + 1);

  it("cuts 30 rows per page and says which ones are shown", () => {
    const p = paginate(items, 2, 30);
    expect([p.page, p.pageCount, p.from, p.to, p.items.length, p.items[0]]).toEqual([2, 5, 31, 60, 30, 31]);
  });

  it("keeps the last page short", () => {
    const p = paginate(items, 5, 30);
    expect([p.from, p.to, p.items.length]).toEqual([121, 142, 22]);
  });

  it("clamps a page that no longer exists, e.g. after marking the last claims on it", () => {
    expect(paginate(items, 9, 30).page).toBe(5);
    expect(paginate(items, 0, 30).page).toBe(1);
    expect(paginate(items, Number.NaN, 30).page).toBe(1);
  });

  it("has one empty page for an empty list", () => {
    expect(paginate([], 3, 30)).toMatchObject({ page: 1, pageCount: 1, from: 0, to: 0, items: [] });
  });
});

describe("pageWindow", () => {
  it("lists every page when there are few", () => {
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps the ends and the pages around the current one", () => {
    expect(pageWindow(6, 12)).toEqual([1, "gap", 5, 6, 7, "gap", 12]);
    expect(pageWindow(1, 12)).toEqual([1, 2, 3, 4, "gap", 12]);
    expect(pageWindow(12, 12)).toEqual([1, "gap", 9, 10, 11, 12]);
  });

  it("never hides a single page behind a gap", () => {
    expect(pageWindow(4, 12)).toEqual([1, 2, 3, 4, 5, "gap", 12]);
  });
});

describe("pageOf", () => {
  it("finds the page that holds an item, for links that open a claim without a page", () => {
    expect([pageOf(0, 30), pageOf(29, 30), pageOf(30, 30), pageOf(100, 30)]).toEqual([1, 1, 2, 4]);
  });

  it("falls back when the item isn't in the list", () => {
    expect(pageOf(-1, 30, 3)).toBe(3);
  });
});
