import { describe, expect, it } from "vitest";
import { changesFor, cleanAutofill, fewCompetitorsNote, hostOf, isProductName, projectAutofillSchema, sameDomain, settingsVersion, sourceFor } from "@/lib/project-autofill";

// A fake model output (no model is called in tests).
const fake = {
  name: "Resend",
  category: "transactional email API",
  brandDomains: ["resend.com", "https://www.resend.com/docs"],
  aliases: [
    { text: "Resend", caseSensitive: true },
    { text: "resend.dev", caseSensitive: false },
  ],
  competitors: [
    { name: "SendGrid", domain: "https://sendgrid.com", aliases: ["Twilio SendGrid"] },
    { name: "Postmark", domain: "www.postmarkapp.com", aliases: [] },
    { name: "Resend", domain: "resend.com", aliases: [] },
    { name: "Resend Docs", domain: "docs.resend.com", aliases: [] },
    { name: "sendgrid", domain: null, aliases: [] },
    { name: "Mailgun", domain: null, aliases: [] },
  ],
};
const pages = [
  { url: "https://resend.com/", text: "The email API for developers." },
  { url: "https://resend.com/compare/sendgrid", text: "Resend vs SendGrid: a modern alternative." },
];

describe("projectAutofillSchema", () => {
  it("accepts a valid model output", () => expect(projectAutofillSchema.safeParse(fake).success).toBe(true));
  it("rejects a missing name", () => expect(projectAutofillSchema.safeParse({ ...fake, name: "" }).success).toBe(false));
  it("rejects aliases without the case flag", () =>
    expect(projectAutofillSchema.safeParse({ ...fake, aliases: [{ text: "x" }] }).success).toBe(false));
});

describe("hostOf", () => {
  it.each([
    ["https://www.Resend.com/pricing", "resend.com"],
    ["resend.com", "resend.com"],
    ["www.example.co.uk/a", "example.co.uk"],
    ["", ""],
  ])("%s → %s", (v, expected) => expect(hostOf(v)).toBe(expected));
});

describe("cleanAutofill", () => {
  const r = cleanAutofill(projectAutofillSchema.parse(fake), "https://resend.com", pages);
  it("normalises brand domains and always includes the site's host", () => expect(r.brandDomains).toEqual(["resend.com"]));
  it("drops the brand itself, its subdomains and duplicate competitors", () =>
    expect(r.competitors.map((c) => [c.name, c.domain])).toEqual([
      ["SendGrid", "sendgrid.com"],
      ["Postmark", "postmarkapp.com"],
      ["Mailgun", ""],
    ]));
  it("labels where each competitor came from", () => {
    expect(r.competitors[0]).toMatchObject({ source: "named on resend.com/compare/sendgrid", named: true });
    expect(r.competitors[1]).toMatchObject({ source: "from the model's knowledge, please check", named: false });
  });
  it("keeps the name as a case-sensitive alias for common words and other aliases", () =>
    expect(r.aliases).toEqual([
      { text: "Resend", caseSensitive: true },
      { text: "resend.dev", caseSensitive: false },
    ]));
});

describe("sourceFor", () => {
  it("matches whole words only", () => {
    expect(sourceFor(["Post"], [{ url: "https://a.com", text: "Postmark is great" }]).named).toBe(false);
    expect(sourceFor(["Postmark"], [{ url: "https://a.com", text: "vs Postmark." }]).named).toBe(true);
  });
});

describe("changesFor", () => {
  const r = cleanAutofill(projectAutofillSchema.parse(fake), "https://resend.com", pages);
  it("ticks additions and lists replacements unticked", () => {
    const out = changesFor({ name: "Resend Inc", category: "email", aliases: ["resend.dev"], competitors: [{ name: "Postmark" }] }, r);
    expect(out.map((x) => [x.change.kind, x.ticked])).toEqual([
      ["competitor", true],
      ["competitor", true],
      ["alias", true],
      ["category", false],
      ["name", false],
    ]);
  });
  it("fills an empty category, ticked", () => {
    const out = changesFor({ name: "Resend", category: null, aliases: [], competitors: [] }, r);
    expect(out.find((x) => x.change.kind === "category")).toMatchObject({ ticked: true, change: { replaces: null } });
  });
  it("skips a competitor whose domain is already listed under another name", () => {
    const out = changesFor({ name: "Resend", category: "x", aliases: [], competitors: [{ name: "Twilio", domain: "sendgrid.com" }] }, r);
    expect(out.filter((x) => x.change.kind === "competitor").map((x) => (x.change.kind === "competitor" ? x.change.competitor.name : ""))).toEqual([
      "Postmark",
      "Mailgun",
    ]);
  });
});

describe("tighter competitors and aliases", () => {
  // The Neon case: the model proposed RDS on aws.amazon.com while Amazon Aurora (same domain) was listed.
  const neon = {
    name: "Neon",
    category: "serverless Postgres",
    brandDomains: ["neon.com"],
    aliases: [
      { text: "Neon", caseSensitive: true },
      { text: "Neon Console", caseSensitive: false },
      { text: "Neon Database", caseSensitive: false },
    ],
    competitors: [
      { name: "RDS", domain: "aws.amazon.com", aliases: [] },
      { name: "Amazon DynamoDB", domain: "amazon.com", aliases: [] },
      { name: "Turso", domain: "turso.tech", aliases: [] },
      { name: "Turso DB", domain: "https://www.turso.tech", aliases: [] },
    ],
  };
  const r = cleanAutofill(projectAutofillSchema.parse(neon), "https://neon.com", [], [{ name: "Amazon Aurora", domain: "aws.amazon.com" }]);
  it("skips competitors on a domain already listed, or already kept", () => expect(r.competitors.map((c) => c.name)).toEqual(["Turso"]));
  it("drops product names posing as aliases", () => expect(r.aliases.map((a) => a.text)).toEqual(["Neon", "Neon Database"]));
  it.each([
    ["Neon Console", "Neon", true],
    ["Acme CLI", "Acme", true],
    ["Stripe Dashboard", "Stripe", true],
    ["Neon Database", "Neon", false],
    ["Neon Tech", "Neon", false],
    ["Console", "Neon", false],
  ])("isProductName(%s, %s) → %s", (a, b, expected) => expect(isProductName(a, b)).toBe(expected));
  it("treats subdomains as the same domain", () => {
    expect(sameDomain("aws.amazon.com", "https://amazon.com")).toBe(true);
    expect(sameDomain("mailgun.com", "mailchimp.com")).toBe(false);
  });
  it("asks for more competitors by hand below three", () => {
    expect(fewCompetitorsNote(2)).toBe("Only 2 found; add more by hand.");
    expect(fewCompetitorsNote(0)).toBe("No competitors found; add them by hand.");
    expect(fewCompetitorsNote(3)).toBeNull();
  });
});

describe("settingsVersion", () => {
  // The Settings form is keyed by this; if it didn't change after Apply, the editors would keep
  // showing the old competitors (the bug seen after "Suggest with AI").
  const base = { name: "Resend", websiteUrl: "https://resend.com", category: null, brandDomains: ["resend.com"], aliases: [], competitors: [{ name: "SendGrid", domain: "sendgrid.com", aliases: [] }] };
  it("changes when a competitor is added", () =>
    expect(settingsVersion({ ...base, competitors: [...base.competitors, { name: "Postmark", domain: "postmarkapp.com", aliases: [] }] })).not.toBe(settingsVersion(base)));
  it("changes when the category or an alias changes", () => {
    expect(settingsVersion({ ...base, category: "email API" })).not.toBe(settingsVersion(base));
    expect(settingsVersion({ ...base, aliases: [{ text: "Resend", caseSensitive: true }] })).not.toBe(settingsVersion(base));
  });
  it("stays the same when nothing changed", () => expect(settingsVersion({ ...base })).toBe(settingsVersion(base)));
});
