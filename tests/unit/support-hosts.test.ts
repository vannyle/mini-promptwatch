import { describe, expect, it } from "vitest";
import { isHostOf, tierFor } from "@/lib/authority";
import { hostTypeFor, pageTypeFor } from "@/lib/crawl/page-type";
import { supportOrigins } from "@/lib/crawl/select-pages";

describe("supportOrigins (docs and help hosts tried during discovery)", () => {
  it.each([
    ["https://www.netlify.com", [], ["https://docs.netlify.com", "https://help.netlify.com", "https://support.netlify.com"]],
    ["https://neon.com", ["neon.com", "neon.tech"], [
      "https://docs.neon.com",
      "https://help.neon.com",
      "https://support.neon.com",
      "https://docs.neon.tech",
      "https://help.neon.tech",
      "https://support.neon.tech",
    ]],
    // The website is itself the docs host: don't try it again, and don't try docs.docs.…
    ["https://docs.acme.dev", ["docs.acme.dev", "acme.dev"], ["https://docs.acme.dev".replace("docs.", "help."), "https://support.acme.dev"]],
    ["https://resend.com", ["https://www.resend.com/", "resend.com"], ["https://docs.resend.com", "https://help.resend.com", "https://support.resend.com"]],
  ])("%s %j", (site, domains, expected) => expect(supportOrigins(site, domains)).toEqual(expected));

  it.each([
    ["http://127.0.0.1:4321", ["127.0.0.1"]],
    ["http://localhost:3000", ["localhost"]],
    ["http://intranet", []],
  ])("tries no subdomains for %s", (site, domains) => expect(supportOrigins(site, domains)).toEqual([]));
});

describe("brand-host matching", () => {
  it.each([
    ["https://docs.netlify.com/manage/billing/how-credits-work/", ["netlify.com"], true],
    ["https://www.netlify.com/pricing", ["netlify.com"], true],
    ["https://help.neon.tech/x", ["neon.com", "neon.tech"], true],
    ["https://notnetlify.com/pricing", ["netlify.com"], false],
    ["https://netlify.com.evil.io/pricing", ["netlify.com"], false],
    ["https://docs.vercel.com/pricing", ["netlify.com"], false],
  ])("%s on %j → %s", (url, domains, expected) => expect(isHostOf(url, domains)).toBe(expected));
});

describe("page type and tier on docs and help hosts", () => {
  it.each([
    ["https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/", "docs", 1],
    ["https://docs.netlify.com/", "docs", 1],
    ["https://docs.netlify.com/pricing", "pricing", 1], // path rules still win
    ["https://help.netlify.com/hc/articles/123", "faq", 2],
    ["https://support.neon.tech/kb/limits", "faq", 2],
    ["https://www.netlify.com/", "product", 2], // the main homepage is unchanged
    ["https://www.netlify.com/blog/introducing-netlify-free-plan", "blog", 3],
  ])("%s → %s (tier %i)", (url, type, tier) => {
    const t = pageTypeFor(url);
    expect(t).toBe(type);
    expect(tierFor(t, true)).toBe(tier);
  });

  it("only known prefixes count as docs or help hosts", () => {
    expect(hostTypeFor("docs.netlify.com")).toBe("docs");
    expect(hostTypeFor("developer.apple.com")).toBe("docs");
    expect(hostTypeFor("app.netlify.com")).toBeNull();
    expect(hostTypeFor("documentary.com")).toBeNull();
  });
});
