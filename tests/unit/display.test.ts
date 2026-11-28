import { describe, expect, it } from "vitest";
import { hostOf, pageName, plainExcerpt, plural, providerName, providerOf, verdictSentence } from "@/lib/display";

describe("pageName", () => {
  it.each([
    ["https://www.netlify.com/pricing/pro-vs-free", "Pro vs Free Plan Comparison | Netlify", "Pro vs Free Plan Comparison"],
    ["https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans", null, "Credit based pricing plans"],
    ["https://www.netlify.com/blog/introducing-netlify-free-plan/", "Introducing Netlify’s Free plan", "Introducing Netlify’s Free plan"],
    ["https://www.netlify.com/", null, "netlify.com"],
    ["https://docs.netlify.com/x/credit-based-pricing-plans", "Credit-based pricing plans | Netlify Docs", "Credit-based pricing plans"],
    ["https://neon.com/pricing", "Pricing – Neon", "Pricing"],
    ["not a url", null, "not a url"],
  ])("%s (%s) → %s", (url, title, expected) => expect(pageName(url, title)).toBe(expected));
});

describe("plainExcerpt", () => {
  it.each([
    ["| **Build Minutes** | 300 minutes / month |", "Build Minutes · 300 minutes / month"],
    ["includes **300 build minutes** per month", "includes 300 build minutes per month"],
    ["**Build Minutes:** **300 minutes** per month.", "Build Minutes: 300 minutes per month."],
    ["## Pricing\nThe *Pro* plan", "Pricing The Pro plan"],
    ["A plain sentence.", "A plain sentence."],
  ])("%s", (raw, expected) => expect(plainExcerpt(raw)).toBe(expected));
});

describe("small display helpers", () => {
  it("pluralises", () => {
    expect(plural(1, "claim")).toBe("1 claim");
    expect(plural(3, "claim")).toBe("3 claims");
    expect(plural(2, "citation")).toBe("2 citations");
  });
  it("names hosts and providers", () => {
    expect(hostOf("https://www.netlify.com/pricing")).toBe("netlify.com");
    expect(providerOf("anthropic:claude-sonnet-5-5")).toBe("anthropic");
    expect(providerName("openai")).toBe("OpenAI");
  });
});

describe("verdictSentence", () => {
  const s = (isBrand: boolean, pageType: string, verdict: string) => ({ isBrand, pageType, verdict });
  it.each([
    [[s(true, "docs", "contradicts"), s(true, "pricing", "contradicts"), s(true, "pricing", "contradicts"), s(true, "blog", "supports")], "3 brand pages contradict it; a blog post supports it."],
    [[s(true, "pricing", "supports")], "A pricing page supports it."],
    [[s(true, "docs", "supports"), s(true, "faq", "supports"), s(true, "blog", "contradicts")], "2 brand pages support it; a blog post contradicts it."],
    [[s(false, "other", "supports"), s(true, "pricing", "nothing_relevant")], "A third-party page supports it."],
    [[s(true, "pricing", "nothing_relevant")], "No page read for this claim says it is true or false."],
    [[s(true, "faq", "contradicts")], "An FAQ page contradicts it."],
  ] as const)("%#", (sources, expected) => expect(verdictSentence([...sources])).toBe(expected));
});
