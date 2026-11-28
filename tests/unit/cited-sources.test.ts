import { describe, expect, it } from "vitest";
import { citedSites, sideOf } from "@/lib/cited-sources";

const base = {
  brandDomains: ["netlify.com"],
  competitors: [{ name: "Vercel", domain: "vercel.com" }],
};

describe("citedSites", () => {
  it("groups citations by site, counts answers once per page, and labels the site", () => {
    const r = citedSites({
      ...base,
      answers: [
        {
          runId: "a1",
          model: "anthropic:x",
          citations: [
            { url: "https://www.netlify.com/pricing?utm_source=openai" },
            { url: "https://netlify.com/pricing" },
            { url: "https://docs.netlify.com/build" },
            { url: "https://vercel.com/pricing" },
          ],
        },
        { runId: "a2", model: "openai:y", citations: [{ url: "https://blog.example.com/netlify-review", title: "Netlify review" }, { url: "https://netlify.com/pricing" }] },
        { runId: "a3", model: "google:z", citations: [] },
      ],
      pages: [],
      facts: [],
    });
    expect(r.sites.map((s) => [s.host, s.kind, s.answers, s.citations])).toEqual([
      ["netlify.com", "brand", 2, 2],
      ["blog.example.com", "other", 1, 1],
      ["docs.netlify.com", "brand", 1, 1],
      ["vercel.com", "competitor", 1, 1],
    ]);
    expect(r.sites[0].byModel).toEqual({ "anthropic:x": 1, "openai:y": 1 });
    expect(r.sites[3].competitor).toBe("Vercel");
    expect(r.totals).toMatchObject({ answers: 3, withCitations: 2, citations: 5, brand: 3, competitor: 1, other: 1, otherSites: 1 });
  });

  it("finds cited third-party pages that state what the brand's site contradicts", () => {
    const r = citedSites({
      ...base,
      answers: [{ runId: "a1", model: "m", citations: [{ url: "https://blog.example.com/review/" }, { url: "https://netlify.com/pricing" }] }],
      pages: [
        { id: "p1", url: "https://blog.example.com/review", finalUrl: null, title: "Review", fetched: true },
        { id: "p2", url: "https://netlify.com/pricing", finalUrl: null, title: "Pricing", fetched: true },
      ],
      facts: [
        { pageId: "p1", propositionId: "f1", statement: "The free plan includes 300 build minutes", verdict: "supports", truth: false },
        { pageId: "p1", propositionId: "f2", statement: "Pro costs $19 per member", verdict: "supports", truth: true },
        { pageId: "p1", propositionId: "f3", statement: "There is a free plan", verdict: "contradicts", truth: true },
        // The brand's own pages are compared on Needs update, not here.
        { pageId: "p2", propositionId: "f1", statement: "The free plan includes 300 build minutes", verdict: "supports", truth: false },
      ],
    });
    const blog = r.sites.find((s) => s.host === "blog.example.com")!;
    expect(blog.pages[0]).toMatchObject({ pageId: "p1", title: "Review", agrees: 1 });
    expect(blog.pages[0].disagrees).toEqual([
      { propositionId: "f1", statement: "The free plan includes 300 build minutes", says: "states" },
      { propositionId: "f3", statement: "There is a free plan", says: "denies" },
    ]);
    expect(blog.disagrees).toBe(2);
    expect(r.sites.find((s) => s.host === "netlify.com")!.disagrees).toBe(0);
  });

  it("sides: supporting a true fact or denying a false one agrees", () => {
    expect(sideOf({ verdict: "supports", truth: true })).toBe("agrees");
    expect(sideOf({ verdict: "contradicts", truth: false })).toBe("agrees");
    expect(sideOf({ verdict: "supports", truth: false })).toBe("disagrees");
    expect(sideOf({ verdict: "contradicts", truth: true })).toBe("disagrees");
  });
});
