import "./_env";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";

/**
 * Audit: every stored evidence quote must equal page.text.slice(start, end).
 * Exits with code 1 if any quote does not. Run it in CI and before a demo:
 *   npm run verify-quotes
 */

const rows = await db()
  .select({
    id: schema.evidenceQuotes.id,
    quote: schema.evidenceQuotes.quote,
    start: schema.evidenceQuotes.startOffset,
    end: schema.evidenceQuotes.endOffset,
    method: schema.evidenceQuotes.matchMethod,
    url: schema.pages.url,
    text: schema.pages.text,
  })
  .from(schema.evidenceQuotes)
  .innerJoin(schema.pages, eq(schema.evidenceQuotes.pageId, schema.pages.id));

const bad = rows.filter((r) => (r.text ?? "").slice(r.start, r.end) !== r.quote);
const byMethod = rows.reduce<Record<string, number>>((m, r) => ((m[r.method] = (m[r.method] ?? 0) + 1), m), {});
console.log(`${rows.length} quote(s) checked: ${rows.length - bad.length} verbatim, ${bad.length} not.`);
console.log(`match methods: ${Object.entries(byMethod).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
for (const b of bad.slice(0, 20)) console.log(`  ✗ ${b.id} on ${b.url}: "${b.quote.slice(0, 80)}"`);
process.exit(bad.length ? 1 : 0);
