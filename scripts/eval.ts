import "./_env";
import { readFileSync, existsSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { claimsWithOutcomes } from "@/lib/queries";

/**
 * Compare the pipeline's outcomes with a hand-labelled gold set.
 *   npm run eval -- [tests/fixtures/gold/neon.json]
 *
 * Reports:
 * - outcome agreement with the labels (and deciding-page agreement where labelled),
 * - quote rejection and repair rates from the stored checks,
 * - how many extracted claims were labelled atomic and checkable, if
 *   tests/fixtures/gold/<project>-claims.json exists ({claimId: {atomic, checkable}}).
 * Run the pipeline with real keys first (npm run pipeline -- Neon all).
 */

type Gold = {
  project: string;
  claims: Array<{ statement: string; expected: "confirmed" | "conflicting" | "inconclusive" | null; deciding_url?: string | null }>;
};

const file = process.argv[2] ?? "tests/fixtures/gold/neon.json";
const gold = JSON.parse(readFileSync(file, "utf8")) as Gold;
const [project] = await db().select().from(schema.projects).where(eq(schema.projects.name, gold.project));
if (!project) {
  console.error(`project ${gold.project} not found`);
  process.exit(1);
}
const claims = await claimsWithOutcomes(project.id);

const labelled = gold.claims.filter((g) => g.expected);
let matched = 0;
let agree = 0;
let decidingAgree = 0;
let decidingLabelled = 0;
const confusion: Record<string, Record<string, number>> = {};
const misses: string[] = [];
for (const g of labelled) {
  // Best match by trigram similarity on the claim text or the proposition statement.
  const [best] = await db().execute<{ id: string; sim: number }>(sql`
    select c.id, greatest(similarity(c.canonical_text, ${g.statement}), similarity(p.statement, ${g.statement})) as sim
    from claims c join propositions p on p.id = c.proposition_id
    where p.project_id = ${project.id}
    order by sim desc limit 1`);
  const c = best && best.sim >= 0.45 ? claims.find((x) => x.claimId === best.id) : undefined;
  if (!c) {
    misses.push(g.statement);
    continue;
  }
  matched++;
  const got = c.outcome ?? "inconclusive";
  (confusion[g.expected!] ??= {})[got] = ((confusion[g.expected!] ??= {})[got] ?? 0) + 1;
  if (got === g.expected) agree++;
  if (g.deciding_url && c.checkId) {
    decidingLabelled++;
    const [chk] = await db()
      .select({ url: schema.pages.url })
      .from(schema.checks)
      .leftJoin(schema.pages, eq(schema.checks.decidingPageId, schema.pages.id))
      .where(eq(schema.checks.id, c.checkId));
    if (chk?.url && new URL(chk.url).pathname.replace(/\/$/, "") === new URL(g.deciding_url).pathname.replace(/\/$/, "")) decidingAgree++;
  }
}

const [q] = await db().execute<{ proposed: number; rejected: number }>(sql`
  select coalesce(sum(quotes_proposed),0)::int as proposed, coalesce(sum(quotes_rejected),0)::int as rejected
  from checks k join propositions p on p.id = k.proposition_id where p.project_id = ${project.id}`);
const methods = await db().execute<{ method: string; n: number }>(sql`
  select q.match_method as method, count(*)::int as n
  from evidence_quotes q join checks k on k.id = q.check_id join propositions p on p.id = k.proposition_id
  where p.project_id = ${project.id} group by 1`);
const stored = [...methods].reduce((s, m) => s + m.n, 0);
const repaired = [...methods].find((m) => m.method === "repaired")?.n ?? 0;

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(0)}%` : "—");
console.log(`# Eval: ${gold.project}\n`);
console.log(`Gold claims labelled: ${labelled.length} (of ${gold.claims.length}); found in the pipeline: ${matched}`);
console.log(`Outcome agreement: ${agree}/${matched} (${pct(agree, matched)})`);
if (decidingLabelled) console.log(`Deciding page agreement: ${decidingAgree}/${decidingLabelled} (${pct(decidingAgree, decidingLabelled)})`);
console.log(`\nConfusion (rows = label, columns = pipeline):`);
for (const [exp, row] of Object.entries(confusion)) console.log(`  ${exp.padEnd(13)} ${Object.entries(row).map(([k, v]) => `${k} ${v}`).join(", ")}`);
console.log(`\nQuotes: ${q.proposed} proposed, ${q.rejected} rejected (${pct(q.rejected, q.proposed)}); ${stored} stored, ${repaired} repaired (${pct(repaired, stored)})`);

const labelsFile = file.replace(/\.json$/, "-claims.json");
if (existsSync(labelsFile)) {
  const labels = JSON.parse(readFileSync(labelsFile, "utf8")) as Record<string, { atomic: boolean; checkable: boolean }>;
  const vals = Object.values(labels);
  const ok = vals.filter((v) => v.atomic && v.checkable).length;
  console.log(`Extracted claims labelled atomic and checkable: ${ok}/${vals.length} (${pct(ok, vals.length)})`);
} else {
  console.log(`\nTo measure extraction quality, label claims in ${labelsFile} as {"<claimId>": {"atomic": true, "checkable": true}}.`);
  console.log(`Sample to label:`);
  for (const c of claims.slice(0, 15)) console.log(`  ${c.claimId}  ${c.canonicalText}`);
}
if (misses.length) console.log(`\nNot found in the pipeline (no model made this claim, or it was worded differently):\n${misses.map((m) => `  - ${m}`).join("\n")}`);
process.exit(0);
