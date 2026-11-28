import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { htmlToText } from "@/lib/crawl/html-to-text";
import { extractDates } from "@/lib/crawl/dates";
import { pageTypeFor } from "@/lib/crawl/page-type";
import { isAllowed, parseRobots } from "@/lib/crawl/robots";
import { collectSitemapUrls, parseSitemap } from "@/lib/crawl/sitemap";
import { canonicalUrl, selectClaimDriven, selectFixedSet } from "@/lib/crawl/select-pages";
import { tierFor, isHostOf } from "@/lib/authority";

const html = readFileSync(new URL("../fixtures/html/neon-pricing.html", import.meta.url), "utf8");

describe("htmlToText", () => {
  const { title, text } = htmlToText(html);

  it("keeps the title", () => {
    expect(title).toBe("Neon Pricing");
  });

  it("drops nav, footer, cookie banners, scripts, styles and hidden content", () => {
    expect(text).not.toMatch(/Docs|cookies|console|color:red|hidden text|© Neon/);
  });

  it("puts block elements on their own lines and collapses whitespace", () => {
    const lines = text.split("\n");
    expect(lines).toContain("Pricing");
    expect(lines).toContain("Start free. Upgrade when you need more.");
    expect(lines).toContain("0.5 GB storage per project");
  });

  it("turns each table row into one line joined by |", () => {
    const lines = text.split("\n");
    expect(lines).toContain("Plan | Storage | Price");
    expect(lines).toContain("Launch | 10 GB | $5 / month");
  });

  it("keeps the page when the frame carries a cookie or consent class", () => {
    const page = (body: string) => `<html><head><title>Pricing</title></head>${body}</html>`;
    expect(htmlToText(page('<body class="has-cookie-consent"><main><h1>Pricing</h1><p>The Pro plan costs $20 per month.</p></main></body>')).text).toContain(
      "The Pro plan costs $20 per month.",
    );
    expect(htmlToText(page('<body><div id="consent-root"><main><h1>Pricing</h1><p>Pro is $20.</p></main></div><div class="cookie-banner">We use cookies</div></body>')).text).toBe(
      "Pricing\nPro is $20.",
    );
  });

  it("keeps the app root that a modal marked aria-hidden", () => {
    const text = htmlToText('<html><body><div id="app" aria-hidden="true"><h1>Pricing</h1><p>Pro is $20.</p></div><div role="dialog">Accept cookies?</div></body></html>').text;
    expect(text).toContain("Pro is $20.");
  });

  it("keeps hidden tab panels, such as annual prices", () => {
    const text = htmlToText(
      '<html><body><main><div role="tabpanel">Monthly: $20 per month</div><div role="tabpanel" hidden>Annual: $16 per month, billed yearly</div><p hidden>Old banner</p></main></body></html>',
    ).text;
    expect(text).toContain("Annual: $16 per month, billed yearly");
    expect(text).not.toContain("Old banner");
  });
});

describe("extractDates", () => {
  it("prefers article meta over JSON-LD, <time>, headers and sitemap", () => {
    const d = extractDates(html, { lastModifiedHeader: "Wed, 01 Jan 2025 00:00:00 GMT" });
    expect(d.source).toBe("meta");
    expect(d.modifiedAt?.toISOString()).toBe("2026-09-15T10:00:00.000Z");
    expect(d.publishedAt?.toISOString().slice(0, 10)).toBe("2025-01-10");
  });

  it("falls back to JSON-LD, then <time>, then the header, then the sitemap", () => {
    expect(extractDates(`<script type="application/ld+json">{"dateModified":"2026-03-02"}</script>`).source).toBe(
      "json-ld",
    );
    expect(extractDates(`<time datetime="2026-02-01">x</time>`).source).toBe("time");
    expect(extractDates("<p>x</p>", { lastModifiedHeader: "Wed, 01 Jan 2025 00:00:00 GMT" }).source).toBe("header");
    expect(extractDates("<p>x</p>", { sitemapLastmod: new Date("2024-05-05") }).source).toBe("sitemap");
    expect(extractDates("<p>x</p>").effective).toBeNull();
  });
});

describe("pageTypeFor and tierFor", () => {
  const cases: Array<[string, string, number | null]> = [
    ["https://neon.com/", "product", 2],
    ["https://neon.com/pricing", "pricing", 1],
    ["https://neon.com/docs/introduction/plans", "docs", 1],
    ["https://neon.com/terms-of-service", "legal", 1],
    ["https://neon.com/privacy-policy", "legal", 1],
    ["https://neon.com/dpa", "legal", 1],
    ["https://neon.com/faq", "faq", 2],
    ["https://neon.com/blog/new-free-plan", "blog", 3],
    ["https://neon.com/changelog", "changelog", 3],
    ["https://neon.com/en/pricing", "pricing", 1],
    ["https://neon.com/branching", "other", 2],
    // Comparison pages in the docs are marketing (tier 2); plan comparisons under /pricing stay pricing.
    ["https://neon.com/guides/neon-vs-supabase-free-plan", "product", 2],
    ["https://docs.acme.com/compare/acme-vs-other", "product", 2],
    ["https://acme.com/docs/heroku-alternatives", "product", 2],
    ["https://www.netlify.com/pricing/pro-vs-free", "pricing", 1],
    ["https://neon.com/guides/branching-workflows", "docs", 1],
    ["https://neon.com/docs/reference/canvas", "docs", 1],
    ["https://docs.netlify.com/deploy/compare-preview-options/", "docs", 1],
    // Pricing under a product section; "legal" only as a whole segment.
    ["https://acme.com/enterprise/pricing", "pricing", 1],
    ["https://acme.com/legal-ai", "other", 2],
    ["https://acme.com/legal/terms", "legal", 1],
  ];
  it.each(cases)("%s → %s (tier %s)", (url, type, tier) => {
    expect(pageTypeFor(url)).toBe(type);
    expect(tierFor(type as never, true)).toBe(tier);
  });
  it("third-party pages have no tier", () => {
    expect(tierFor("pricing", false)).toBeNull();
  });
  it("matches brand hosts including subdomains", () => {
    expect(isHostOf("https://www.neon.com/pricing", ["neon.com"])).toBe(true);
    expect(isHostOf("https://console.neon.tech/", ["neon.com", "neon.tech"])).toBe(true);
    expect(isHostOf("https://notneon.com/", ["neon.com"])).toBe(false);
  });
});

describe("robots", () => {
  const robots = parseRobots(
    [
      "User-agent: Googlebot",
      "Disallow: /",
      "",
      "User-agent: *",
      "Disallow: /api/",
      "Disallow: /*.json$",
      "Allow: /api/public",
      "Sitemap: https://neon.com/sitemap.xml",
    ].join("\n"),
    "MiniPromptwatch/0.1",
  );
  it("uses the * group and reads sitemaps", () => {
    expect(robots.sitemaps).toEqual(["https://neon.com/sitemap.xml"]);
    expect(isAllowed(robots, "https://neon.com/pricing")).toBe(true);
    expect(isAllowed(robots, "https://neon.com/api/x")).toBe(false);
    expect(isAllowed(robots, "https://neon.com/api/public/x")).toBe(true);
    expect(isAllowed(robots, "https://neon.com/data.json")).toBe(false);
  });
});

describe("sitemaps", () => {
  const index = `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://neon.com/sitemap-blog.xml</loc></sitemap><sitemap><loc>https://neon.com/sitemap-pages.xml</loc></sitemap></sitemapindex>`;
  const pages = `<?xml version="1.0"?><urlset><url><loc>https://neon.com/pricing</loc><lastmod>2026-09-01</lastmod></url><url><loc>https://neon.com/docs/introduction/plans</loc></url><url><loc>https://neon.com/careers</loc></url><url><loc>https://neon.com/docs/guides/branching-intro</loc></url></urlset>`;
  const blog = `<?xml version="1.0"?><urlset><url><loc>https://neon.com/blog/free-plan-update</loc></url></urlset>`;

  it("parses url sets and indexes", () => {
    expect(parseSitemap(index).kind).toBe("index");
    const p = parseSitemap(pages);
    expect(p.entries[0]).toMatchObject({ url: "https://neon.com/pricing" });
    expect(p.entries[0].lastmod?.toISOString().slice(0, 10)).toBe("2026-09-01");
  });

  it("follows indexes", async () => {
    const files: Record<string, string> = {
      "https://neon.com/sitemap.xml": index,
      "https://neon.com/sitemap-pages.xml": pages,
      "https://neon.com/sitemap-blog.xml": blog,
    };
    const urls = await collectSitemapUrls(["https://neon.com/sitemap.xml"], async (u) => files[u] ?? null);
    expect(urls.map((u) => u.url)).toContain("https://neon.com/blog/free-plan-update");
    expect(urls).toHaveLength(5);
  });

  it("picks the fixed set and claim-driven pages", () => {
    const entries = parseSitemap(pages).entries;
    const fixed = selectFixedSet("https://neon.com", entries, 20);
    expect(fixed).toContain("https://neon.com/");
    expect(fixed).toContain("https://neon.com/pricing");
    expect(fixed).toContain("https://neon.com/docs/introduction/plans");
    expect(fixed).not.toContain("https://neon.com/careers");
    const extra = selectClaimDriven(entries, ["Database branching speed"], new Set(fixed), 10, ["neon"]);
    expect(extra).toEqual(["https://neon.com/docs/guides/branching-intro"]);
  });

  it("canonicalizes URLs", () => {
    expect(canonicalUrl("https://neon.com/pricing/?utm_source=x&a=1#top")).toBe("https://neon.com/pricing?a=1");
  });
});
