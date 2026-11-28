import { describe, expect, it } from "vitest";
import { normalizeUrl, selectPages, type PageCandidate } from "@/pipeline/retrieve";

const page = (pageId: string, score: number, kind: "brand" | "third" | "extra" | "boosted"): PageCandidate => ({
  pageId,
  score,
  isBrand: kind !== "third",
  isExtra: kind === "extra",
  boosted: kind === "boosted",
});
const brand = (n: number, score = 1) => Array.from({ length: n }, (_, i) => page(`brand${i + 1}`, score - i * 0.01, "brand"));
const third = (n: number, score = 5) => Array.from({ length: n }, (_, i) => page(`third${i + 1}`, score - i * 0.01, "third"));
const ids = (list: PageCandidate[]) => list.map((p) => p.pageId);

describe("selectPages", () => {
  const table: Array<{ name: string; candidates: PageCandidate[]; max?: number; reserve?: number; expect: (picked: string[]) => void }> = [
    {
      name: "an extra evidence URL with a weak match is still included, and first",
      candidates: [...third(12), ...brand(8), page("blog", 0.001, "extra")],
      expect: (picked) => {
        expect(picked).toHaveLength(10);
        expect(picked[0]).toBe("blog");
      },
    },
    {
      name: "brand pages win over higher-scoring third-party pages when the slots are full",
      candidates: [...third(12, 9), ...brand(8, 1)],
      expect: (picked) => {
        expect(picked.filter((p) => p.startsWith("brand"))).toHaveLength(6);
        expect(picked.filter((p) => p.startsWith("third"))).toEqual(["third1", "third2", "third3", "third4"]);
      },
    },
    {
      name: "with no brand pages, third-party pages fill every slot",
      candidates: third(14),
      expect: (picked) => expect(picked).toEqual(ids(third(10))),
    },
    {
      name: "with fewer brand pages than the reserve, the rest go to the best third-party pages",
      candidates: [...third(12, 9), ...brand(2, 1)],
      expect: (picked) => {
        expect(picked.filter((p) => p.startsWith("brand"))).toEqual(["brand1", "brand2"]);
        expect(picked).toHaveLength(10);
      },
    },
    {
      name: "boosted pages come after extra URLs and before other brand pages",
      candidates: [...brand(8, 5), page("pricing", 0.1, "boosted"), page("blog", 0.05, "extra")],
      expect: (picked) => expect(picked.slice(0, 3)).toEqual(["blog", "pricing", "brand1"]),
    },
    {
      name: "the cap and the reserve can be changed",
      candidates: [...third(5, 9), ...brand(5, 1)],
      max: 4,
      reserve: 1,
      expect: (picked) => expect(picked).toEqual(["brand1", "third1", "third2", "third3"]),
    },
  ];
  it.each(table)("$name", ({ candidates, max, reserve, expect: check }) => check(ids(selectPages(candidates, max, reserve))));

  it("never returns a page twice", () => {
    const picked = ids(selectPages([page("x", 1, "extra"), ...brand(3)]));
    expect(new Set(picked).size).toBe(picked.length);
  });
});

describe("normalizeUrl", () => {
  it.each([
    ["https://www.netlify.com/blog/introducing-netlify-free-plan/", "netlify.com/blog/introducing-netlify-free-plan"],
    ["https://Netlify.com/blog/introducing-netlify-free-plan", "netlify.com/blog/introducing-netlify-free-plan"],
    ["netlify.com/pricing/", "netlify.com/pricing"],
  ])("%s → %s", (u, expected) => expect(normalizeUrl(u)).toBe(expected));
});

describe("selectPages on a re-check: previous evidence pages are never pushed out", () => {
  const p = (pageId: string, score: number, f: Partial<PageCandidate> = {}): PageCandidate => ({
    pageId,
    score,
    boosted: false,
    isBrand: true,
    isExtra: false,
    ...f,
  });
  // Five discovered pages plus many strong matches, as in the Netlify re-check pass.
  const discovered = (prefix: string) => Array.from({ length: 5 }, (_, i) => p(`${prefix}${i + 1}`, 8 - i, { isDiscovered: true }));
  const strong = Array.from({ length: 8 }, (_, i) => p(`strong${i + 1}`, 9 - i * 0.1));

  const table: Array<{ name: string; candidates: PageCandidate[]; expectIn: string[]; expectOrder?: string[] }> = [
    {
      name: '"previous bandwidth rate was 10 credits per GB": the changelog that carried the past-tense support stays in',
      candidates: [p("changelog-2026-04-14", 0.01, { isPrevious: true }), ...discovered("docs-billing-"), ...strong],
      expectIn: ["changelog-2026-04-14"],
      expectOrder: ["changelog-2026-04-14", "docs-billing-1"],
    },
    {
      name: '"every deploy is immutable and kept": the pricing page with the deploy-retention row stays in',
      candidates: [p("pricing", 0.2, { isPrevious: true, boosted: true }), ...discovered("docs-deploy-"), ...strong],
      expectIn: ["pricing", "docs-deploy-1", "docs-deploy-5"],
      expectOrder: ["pricing", "docs-deploy-1"],
    },
    {
      name: "order is previous → extra URL → discovered → the rest",
      candidates: [p("disc", 5, { isDiscovered: true }), p("extra", 0.1, { isExtra: true }), p("prev", 0.1, { isPrevious: true }), ...strong],
      expectIn: ["prev", "extra", "disc"],
      expectOrder: ["prev", "extra", "disc", "strong1"],
    },
    {
      name: "discovered pages only get the slots left after previous and extra pages",
      candidates: [
        ...Array.from({ length: 7 }, (_, i) => p(`prev${i}`, 0.1, { isPrevious: true })),
        p("extra", 0.1, { isExtra: true }),
        ...discovered("d"),
      ],
      expectIn: ["prev0", "prev6", "extra", "d1", "d2"],
    },
  ];
  it.each(table)("$name", ({ candidates, expectIn, expectOrder }) => {
    const picked = selectPages(candidates).map((c) => c.pageId);
    expect(picked).toHaveLength(Math.min(10, candidates.length));
    for (const id of expectIn) expect(picked).toContain(id);
    if (expectOrder) expect(picked.slice(0, expectOrder.length)).toEqual(expectOrder);
  });

  it("without previous pages, behaviour is unchanged", () => {
    const picked = selectPages([...discovered("d"), ...strong]).map((c) => c.pageId);
    expect(picked.slice(0, 5)).toEqual(["d1", "d2", "d3", "d4", "d5"]);
  });
});
