import { describe, expect, it } from "vitest";
import {
  cleanSuggestions,
  coverageHint,
  namesBrand,
  preselect,
  suggestionsSchema,
  templatePrompts,
  withoutExisting,
  type Suggestion,
} from "@/lib/prompt-suggestions";

describe("templatePrompts", () => {
  const t = templatePrompts({ brand: "Resend", competitors: ["SendGrid", "Postmark", "Mailgun"], category: "transactional email API" });

  it("covers every group", () => {
    expect(new Set(t.map((x) => x.group))).toEqual(new Set(["discovery", "comparison", "alternatives", "pricing", "features"]));
  });
  it("never names the brand in discovery prompts", () => {
    expect(t.filter((x) => x.group === "discovery").every((x) => !namesBrand(x.text, "Resend"))).toBe(true);
  });
  it("uses the category and competitors", () => {
    expect(t.some((x) => x.text.includes("transactional email API"))).toBe(true);
    expect(t.some((x) => x.text === "Resend vs SendGrid: which should I choose?")).toBe(true);
    expect(t.some((x) => x.text === "What are the best alternatives to SendGrid?")).toBe(true);
  });
  it("pre-ticks about eight", () => {
    expect(t.filter((x) => x.selected).length).toBeGreaterThanOrEqual(6);
    expect(t.filter((x) => x.selected).length).toBeLessThanOrEqual(9);
  });
  it("works without competitors or a category", () => {
    const bare = templatePrompts({ brand: "Acme", competitors: [], category: null });
    expect(bare.some((x) => x.group === "comparison")).toBe(false);
    expect(bare[0].text).toBe("What is the best tool for a startup?");
  });
});

describe("namesBrand", () => {
  it.each([
    ["How much does Resend cost?", true],
    ["resend pricing", true],
    ["What are the best email APIs?", false],
    ["Should I resend the email?", true], // a word match; aliases handle real brand detection
    ["Resending is easy", false],
  ])("%s → %s", (text, expected) => {
    expect(namesBrand(text, "Resend")).toBe(expected);
  });
});

describe("suggestionsSchema and cleanSuggestions", () => {
  const fake = {
    category: "transactional email API",
    prompts: [
      { text: "What is the best email API for developers?", group: "discovery", intent: "Shortlist", reason: "Top of funnel." },
      { text: "Is Resend the best email API?", group: "discovery", intent: "Shortlist", reason: "Names the brand, must be dropped." },
      { text: "How much does Resend cost?", group: "pricing", intent: "Price", reason: "Pricing claims." },
      { text: "how much does resend cost", group: "pricing", intent: "Price", reason: "Duplicate of an existing prompt." },
      { text: "Resend vs Postmark for transactional email?", group: "comparison", intent: "Decide", reason: "Head to head." },
    ],
  };

  it("accepts a valid model output and rejects an unknown group", () => {
    expect(suggestionsSchema.safeParse(fake).success).toBe(true);
    expect(suggestionsSchema.safeParse({ ...fake, prompts: [{ ...fake.prompts[0], group: "seo" }] }).success).toBe(false);
  });

  it("drops discovery prompts that name the brand and duplicates of existing prompts", () => {
    const out = cleanSuggestions(suggestionsSchema.parse(fake), "Resend", ["How much does Resend cost?"]);
    expect(out.map((x) => x.text)).toEqual(["What is the best email API for developers?", "Resend vs Postmark for transactional email?"]);
    expect(out.every((x) => x.selected)).toBe(true);
  });

  it("drops discovery prompts that name a competitor, an alias or a brand-specific feature", () => {
    const neon = suggestionsSchema.parse({
      category: "serverless Postgres",
      brandTerms: ["database branching", "Launch plan", "Neon Auth"],
      prompts: [
        { text: "Which serverless Postgres is best for a startup?", group: "discovery", intent: "Shortlist", reason: "Generic need." },
        { text: "Which Postgres host has the best database branching?", group: "discovery", intent: "Shortlist", reason: "Feature-specific: must be dropped." },
        { text: "Is the Launch plan enough for a side project?", group: "discovery", intent: "Price", reason: "Plan name: must be dropped." },
        { text: "Is Supabase good for a small SaaS?", group: "discovery", intent: "Shortlist", reason: "Names a competitor: must be dropped." },
        { text: "Is Neon Database reliable?", group: "discovery", intent: "Shortlist", reason: "Names an alias: must be dropped." },
        { text: "How much is the Neon Launch plan?", group: "pricing", intent: "Price", reason: "Brand terms are fine outside discovery." },
      ],
    });
    const out = cleanSuggestions(neon, "Neon", [], { aliases: ["Neon Database"], competitors: ["Supabase"] });
    expect(out.map((x) => x.text)).toEqual(["Which serverless Postgres is best for a startup?", "How much is the Neon Launch plan?"]);
  });

  it("treats a missing brandTerms list as empty", () => expect(suggestionsSchema.parse(fake).brandTerms).toEqual([]));
});

describe("preselect", () => {
  it("spreads picks across groups", () => {
    const list: Suggestion[] = [
      ...Array.from({ length: 5 }, (_, i) => ({ text: `d${i}`, group: "discovery" as const, intent: "", reason: "", selected: false })),
      { text: "p", group: "pricing", intent: "", reason: "", selected: false },
    ];
    const out = preselect(list, 3);
    expect(out.filter((x) => x.selected).map((x) => x.text)).toEqual(["d0", "d1", "p"]);
  });
});

describe("withoutExisting", () => {
  it("removes templates already added, ignoring case and punctuation", () => {
    const t = templatePrompts({ brand: "Acme", competitors: [], category: "CRM" });
    expect(withoutExisting(t, ["what is the best CRM for a startup"]).some((x) => x.text.startsWith("What is the best CRM"))).toBe(false);
  });
});

describe("coverageHint", () => {
  it.each([
    [[], null],
    [[{ text: "How much does Resend cost?", group: "pricing" }], "Every prompt names Resend"],
    [[{ text: "Best email API?", group: "discovery" }], "No prompt asks about Resend itself"],
    [[{ text: "Best email API?", group: null }, { text: "Resend pricing?", group: null }], "Only 2 prompts"],
    [
      [
        { text: "Best email API?", group: "discovery" },
        { text: "Resend pricing?", group: "pricing" },
        { text: "Resend vs SendGrid?", group: "comparison" },
        { text: "Alternatives to SendGrid?", group: "alternatives" },
        { text: "Resend limits?", group: "features" },
      ],
      null,
    ],
  ] as const)("%j", (prompts, expected) => {
    const hint = coverageHint(prompts as never, "Resend");
    if (expected === null) expect(hint).toBeNull();
    else expect(hint).toContain(expected);
  });
});
