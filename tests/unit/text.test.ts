import { describe, expect, it } from "vitest";
import { normalize, normalizeWithMap, toOriginalRange } from "@/lib/text/normalize";
import { splitSentences } from "@/lib/text/sentences";
import { chunkText } from "@/lib/text/chunks";
import { numberTokens, similarity, verifyQuote } from "@/lib/text/verify-quote";

describe("normalize", () => {
  it("straightens quotes, unifies dashes, turns nbsp into space and collapses whitespace", () => {
    expect(normalize("Neon’s  “free” plan — 0.5 GB")).toBe(
      `Neon's "free" plan - 0.5 GB`,
    );
  });

  it("applies NFKC (full-width digits, ligatures)", () => {
    expect(normalize("１９ ﬁle")).toBe("19 file");
  });

  it("maps normalized ranges back to the original text", () => {
    const original = "Plans:  the “Launch” plan costs $19.";
    const n = normalizeWithMap(original);
    const needle = `"Launch" plan`;
    const at = n.text.indexOf(needle);
    const [s, e] = toOriginalRange(n, at, at + needle.length);
    expect(original.slice(s, e)).toBe("“Launch” plan");
  });

  it("round-trips offsets for every character", () => {
    const original = "  A–B\t\tC”  ";
    const n = normalizeWithMap(original);
    expect(n.text).toBe(`A-B C"`);
    for (let i = 0; i < n.text.length; i++) {
      const [s, e] = toOriginalRange(n, i, i + 1);
      expect(normalize(original.slice(s, e))).toBe(n.text[i] === " " ? "" : n.text[i]);
    }
  });
});

describe("splitSentences", () => {
  it("splits on line breaks and sentence ends, with correct offsets", () => {
    const text = "Neon is serverless Postgres. It scales to zero.\nFree | $0 | 0.5 GB";
    const s = splitSentences(text);
    expect(s.map((x) => x.text)).toEqual([
      "Neon is serverless Postgres.",
      "It scales to zero.",
      "Free | $0 | 0.5 GB",
    ]);
    for (const x of s) expect(text.slice(x.start, x.end)).toBe(x.text);
  });

  it("does not split after common abbreviations or decimals", () => {
    const text = "Branches start at approx. 1 second, e.g. for previews. Storage is 0.5 GB.";
    expect(splitSentences(text).map((x) => x.text)).toEqual([
      "Branches start at approx. 1 second, e.g. for previews.",
      "Storage is 0.5 GB.",
    ]);
  });
});

describe("chunkText", () => {
  it("groups sentences with one sentence of overlap", () => {
    const text = Array.from({ length: 9 }, (_, i) => `Sentence ${i + 1} is here.`).join(" ");
    const chunks = chunkText(text, 5, 1);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].text.startsWith("Sentence 1")).toBe(true);
    expect(chunks[0].text.endsWith("Sentence 5 is here.")).toBe(true);
    expect(chunks[1].text.startsWith("Sentence 5")).toBe(true);
    expect(chunks[1].text.endsWith("Sentence 9 is here.")).toBe(true);
    for (const c of chunks) expect(text.slice(c.start, c.end)).toBe(c.text);
  });

  it("returns nothing for empty text", () => {
    expect(chunkText("")).toEqual([]);
  });
});

describe("verifyQuote", () => {
  const page =
    "Pricing\nThe Launch plan costs $19 per month.\nIt includes 10 GB of storage and 300 compute hours.\nNeon’s Free plan has 0.5 GB of storage.";
  const sentences = splitSentences(page);

  it("accepts an exact substring", () => {
    const r = verifyQuote(page, "The Launch plan costs $19 per month.");
    expect(r).toMatchObject({ ok: true, method: "exact" });
    if (r.ok) expect(page.slice(r.start, r.end)).toBe(r.quote);
  });

  it("accepts a normalized match and stores the original substring", () => {
    const r = verifyQuote(page, "Neon's Free plan has 0.5 GB of storage.");
    expect(r).toMatchObject({ ok: true, method: "normalized" });
    if (r.ok) {
      expect(r.quote).toBe("Neon’s Free plan has 0.5 GB of storage.");
      expect(page.slice(r.start, r.end)).toBe(r.quote);
    }
  });

  it("repairs differences in case, punctuation and spacing only", () => {
    const r = verifyQuote(page, "the launch plan costs $19 per month", { candidates: sentences });
    expect(r).toMatchObject({ ok: true, method: "repaired" });
    if (r.ok) expect(r.quote).toBe("The Launch plan costs $19 per month.");
  });

  it("never repairs a changed word, however small", () => {
    expect(verifyQuote(page, "The Launch plan cost $19 per month.", { candidates: sentences })).toEqual({ ok: false, reason: "not_found" });
    const p2 = "Read replicas are available on the Scale plan and are not available on the Free plan for any project.";
    const now = "Read replicas are available on the Scale plan and are now available on the Free plan for any project.";
    expect(verifyQuote(p2, now, { candidates: splitSentences(p2) })).toEqual({ ok: false, reason: "not_found" });
  });

  it("never repairs a different number or currency", () => {
    expect(verifyQuote(page, "The Launch plan costs $29 per month.", { candidates: sentences })).toMatchObject({ ok: false });
    expect(verifyQuote(page, "The Launch plan costs €19 per month.", { candidates: sentences })).toEqual({ ok: false, reason: "number_mismatch" });
  });

  it("rejects ellipses and stitched quotes", () => {
    expect(verifyQuote(page, "The Launch plan ... 300 compute hours.")).toEqual({
      ok: false,
      reason: "ellipsis",
    });
    expect(
      verifyQuote(page, "The Launch plan costs $19 per month and includes 0.5 GB of storage.", {
        candidates: sentences,
      }),
    ).toMatchObject({ ok: false });
  });

  it("rejects quotes that are not on the page", () => {
    expect(verifyQuote(page, "Neon offers a lifetime deal for $99.", { candidates: sentences })).toEqual({
      ok: false,
      reason: "not_found",
    });
  });
});

describe("numberTokens and similarity", () => {
  it("keeps currency and units with the number", () => {
    expect(numberTokens("$19/month, 0.5 GB, 1,000 users")).toEqual(["$19", "0.5gb", "1000users"]);
  });
  it("scores identical strings as 1", () => {
    expect(similarity("abc", "abc")).toBe(1);
    expect(similarity("abc", "")).toBe(0);
  });
});
