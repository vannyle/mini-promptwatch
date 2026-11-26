import { describe, expect, it } from "vitest";
import { brandEntity, competitorEntities, detectMentions, findAliasRanges } from "@/lib/mentions";
import { normalizeCitations } from "@/lib/citations";

const neon = brandEntity({
  name: "Neon",
  aliases: [
    { text: "Neon", caseSensitive: true },
    { text: "Neon Postgres", caseSensitive: false },
  ],
  brandDomains: ["neon.com", "neon.tech"],
});

describe("mentions", () => {
  it("matches the case-sensitive bare word, not the everyday word", () => {
    const text = "Neon is great. The neon lights were bright.";
    const ranges = findAliasRanges(text, neon.aliases);
    expect(ranges).toEqual([[0, 4]]);
  });

  it("matches domains and multi-word aliases case-insensitively", () => {
    const text = "See NEON.TECH or neon postgres docs.";
    expect(findAliasRanges(text, neon.aliases).map(([s, e]) => text.slice(s, e))).toEqual(["NEON.TECH", "neon postgres"]);
  });

  it("respects word boundaries", () => {
    expect(findAliasRanges("Neonatal care. NeonDB. Neon's plan.", neon.aliases)).toEqual([[23, 27]]);
    expect(findAliasRanges("visit neon.community today", neon.aliases)).toEqual([]);
  });

  it("counts overlapping aliases once", () => {
    const r = detectMentions("Neon Postgres is fast. Neon scales.", [neon]);
    expect(r).toEqual([{ entity: "Neon", isBrand: true, count: 2, firstOffset: 0 }]);
  });

  it("finds competitors with the same matcher", () => {
    const comps = competitorEntities([{ name: "Supabase", domain: "supabase.com", aliases: [] }]);
    const r = detectMentions("Compared to supabase, Neon branches faster.", [neon, ...comps]);
    expect(r.map((m) => m.entity)).toEqual(["Neon", "Supabase"]);
  });

  it("works across Unicode normalization", () => {
    expect(detectMentions("Ｎｅｏｎ offers branching.", [neon])[0]?.count).toBe(1);
  });
});

describe("normalizeCitations", () => {
  it("strips utm parameters, removes duplicates and keeps titles", () => {
    const c = normalizeCitations(
      [
        { url: "https://neon.com/pricing?utm_source=chatgpt.com", title: "Pricing" },
        { url: "https://neon.com/pricing#free" },
      ],
      "More at https://neon.com/docs/introduction. And (https://supabase.com/pricing).",
    );
    expect(c).toEqual([
      { url: "https://neon.com/pricing", title: "Pricing" },
      { url: "https://neon.com/docs/introduction" },
      { url: "https://supabase.com/pricing" },
    ]);
  });
});
