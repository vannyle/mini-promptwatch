import { describe, expect, it } from "vitest";
import { claimTerms, DISCOVERY_PAGES_PER_CLAIM, DISCOVERY_PAGES_PER_PASS, matchPages, scorePage, selectWeak } from "@/lib/claim-discovery";

const BRAND = ["netlify"];

// A slice of Netlify's real sitemaps (www and docs), including the pages that settle the
// three claims the spot check found unsettled or wrong.
const SITEMAP = [
  "https://www.netlify.com/pricing",
  "https://www.netlify.com/blog/how-to-rate-limit-ai-features-and-avoid-surprise-costs/",
  "https://www.netlify.com/platform/ai-gateway/",
  "https://www.netlify.com/changelog/gpt-5-1-ai-gateway/",
  "https://www.netlify.com/blog/edge-functions-explained/",
  "https://www.netlify.com/blog/deploy-nextjs-13/",
  "https://www.netlify.com/about/",
  "https://docs.netlify.com/build/ai-gateway/overview/",
  "https://docs.netlify.com/build/ai-gateway/examples/",
  "https://docs.netlify.com/build/edge-functions/overview/",
  "https://docs.netlify.com/build/edge-functions/api/",
  "https://docs.netlify.com/build/edge-functions/limits/",
  "https://docs.netlify.com/build/functions/overview/",
  "https://docs.netlify.com/deploy/deploy-types/production-deploy/",
  "https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/",
  "https://docs.netlify.com/manage/security/secure-access-to-sites/identity/overview/",
].map((url) => ({ url }));

describe("claimTerms", () => {
  it.each([
    ["Netlify AI Gateway includes built-in rate limits", ["ai-gateway", "rate-limit"], ["gateway", "rate", "limit"], []],
    ["Under Netlify's credit-based model, each production deploy costs 15 credits", ["production-deploy"], ["credit-based", "production", "deploy", "credit"], ["15 credits"]],
    ["Netlify Edge Functions are based on Deno", ["edge-functions"], ["edge", "function", "deno"], []],
  ])("%s", (statement, phrases, words, quantities) => {
    const t = claimTerms(statement, BRAND);
    expect(t.phrases).toEqual(expect.arrayContaining(phrases));
    expect(t.words).toEqual(expect.arrayContaining(words));
    expect(t.quantities).toEqual(quantities);
  });

  it("never uses the brand's own name as a term", () => {
    const t = claimTerms("Netlify Edge Functions are based on Deno", BRAND);
    expect([...t.phrases, ...t.words].some((x) => x.includes("netlify"))).toBe(false);
  });

  it("drops filler words", () => expect(claimTerms("Netlify offers a free plan per month", BRAND).words).toEqual([]));
});

describe("matchPages (spot-check fixtures)", () => {
  const top = (statement: string, n = 3) => matchPages(claimTerms(statement, BRAND), SITEMAP, n).map((p) => p.url);

  it("AI Gateway rate limits → the AI Gateway docs, before blog posts", () => {
    const urls = top("Netlify AI Gateway includes built-in rate limits");
    expect(urls[0]).toBe("https://docs.netlify.com/build/ai-gateway/overview/");
    expect(urls).toContain("https://docs.netlify.com/build/ai-gateway/examples/");
  });

  it("15 credits per production deploy → the production deploy and credits docs", () => {
    const urls = top("Under Netlify's credit-based model, each production deploy costs 15 credits");
    expect(urls).toContain("https://docs.netlify.com/deploy/deploy-types/production-deploy/");
    expect(urls).toContain("https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/");
  });

  it("Edge Functions on Deno → the Edge Functions docs, overview among them", () => {
    const urls = top("Netlify Edge Functions are based on Deno", 4);
    expect(urls.every((u) => u.includes("edge-functions"))).toBe(true);
    expect(urls).toContain("https://docs.netlify.com/build/edge-functions/overview/");
  });

  it("matches titles of pages already stored", () => {
    const t = claimTerms("Netlify Edge Functions are based on Deno", BRAND);
    expect(scorePage(t, { url: "https://docs.netlify.com/x/y", title: "Edge Functions overview | Netlify Docs" })).toBeGreaterThan(0);
  });

  it("skips excluded URLs and unrelated pages", () => {
    const t = claimTerms("Netlify Edge Functions are based on Deno", BRAND);
    const urls = matchPages(t, SITEMAP, 10, new Set(["https://docs.netlify.com/build/edge-functions/overview/"])).map((p) => p.url);
    expect(urls).not.toContain("https://docs.netlify.com/build/edge-functions/overview/");
    expect(urls).not.toContain("https://www.netlify.com/about/");
  });

  it("caps are small and easy to find", () => {
    expect(DISCOVERY_PAGES_PER_CLAIM).toBe(5);
    expect(DISCOVERY_PAGES_PER_PASS).toBe(40);
  });
});

describe("selectWeak", () => {
  const weak = [
    { id: "a", why: "leans confirmed" },
    { id: "b", why: "leans conflicting" },
    { id: "c", why: "inconclusive" },
    { id: "d", why: "confirmed, one deciding page" },
    { id: "e", why: "conflicting, one deciding page" },
  ];
  it.each([
    ["all", ["a", "b", "c", "d", "e"]],
    ["inconclusive", ["a", "b", "c"]],
    ["inconclusive-and-single-conflicting", ["a", "b", "c", "e"]],
  ] as const)("%s", (scope, ids) => expect(selectWeak(weak, scope).map((w) => w.id)).toEqual(ids));
});
