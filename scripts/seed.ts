import "./_env";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { db, schema } from "@/db/client";
import { importSnapshot, type Snapshot } from "@/db/snapshot";
import { env } from "@/env";

/**
 * Seed the demo data. On an empty database this loads demo/snapshot.json.gz: the demo
 * projects with their answers, claims, checked sources and costs, so a fresh clone shows a
 * finished run without any API keys. Without the snapshot (or with --prompts-only) it
 * creates the Neon and RevenueCat projects with prompts only. Safe to run again: a database
 * that already has projects is left alone.
 */

const SNAPSHOT = "demo/snapshot.json.gz";

type Seed = typeof schema.projects.$inferInsert & { prompts: string[] };

const SEEDS: Seed[] = [
  {
    name: "Neon",
    websiteUrl: "https://neon.com",
    brandDomains: ["neon.com", "neon.tech"],
    aliases: [
      { text: "Neon", caseSensitive: true },
      { text: "Neon Postgres", caseSensitive: false },
      { text: "Neon Serverless Postgres", caseSensitive: false },
      { text: "Neon Database", caseSensitive: false },
    ],
    competitors: [
      { name: "Supabase", domain: "supabase.com", aliases: [] },
      { name: "PlanetScale", domain: "planetscale.com", aliases: [] },
      { name: "Amazon Aurora", domain: "aws.amazon.com", aliases: [{ text: "Aurora Serverless", caseSensitive: false }] },
      { name: "CockroachDB", domain: "cockroachlabs.com", aliases: [{ text: "Cockroach Labs", caseSensitive: false }] },
      { name: "Xata", domain: "xata.io", aliases: [] },
      { name: "Prisma Postgres", domain: "prisma.io", aliases: [] },
    ],
    seedUrls: ["https://neon.com/docs/introduction/plans", "https://neon.com/faq"],
    prompts: [
      "What is the best serverless Postgres database for a new startup?",
      "How much does Neon cost? Is there a free plan?",
      "Neon vs Supabase: which should I pick for a Next.js app?",
      "Which Postgres providers support database branching for preview environments?",
      "What are the limits of Neon's free plan?",
      "Is Neon SOC 2 and HIPAA compliant?",
      "What is the cheapest managed Postgres that scales to zero?",
      "Does Neon support read replicas and autoscaling?",
    ],
  },
  {
    name: "RevenueCat",
    websiteUrl: "https://www.revenuecat.com",
    brandDomains: ["revenuecat.com"],
    aliases: [
      { text: "RevenueCat", caseSensitive: false },
      { text: "Revenue Cat", caseSensitive: false },
    ],
    competitors: [
      { name: "Adapty", domain: "adapty.io", aliases: [] },
      { name: "Qonversion", domain: "qonversion.io", aliases: [] },
      { name: "Superwall", domain: "superwall.com", aliases: [] },
      { name: "Glassfy", domain: "glassfy.io", aliases: [] },
      { name: "Purchasely", domain: "purchasely.com", aliases: [] },
    ],
    seedUrls: [],
    prompts: [
      "What is the best tool to manage in-app subscriptions on iOS and Android?",
      "How much does RevenueCat cost?",
      "RevenueCat vs Adapty: which is better for a small app?",
      "Does RevenueCat support web payments with Stripe?",
      "What paywall A/B testing tools work with Flutter?",
    ],
  },
];

const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.projects);
if (n > 0 && existsSync(SNAPSHOT) && !process.argv.includes("--prompts-only")) {
  console.log(`The database already has ${n} project${n === 1 ? "" : "s"}; demo data not loaded. Start from an empty database to load it.`);
  process.exit(0);
}
if (n === 0 && existsSync(SNAPSHOT) && !process.argv.includes("--prompts-only")) {
  const snap = JSON.parse(gunzipSync(readFileSync(SNAPSHOT)).toString("utf8")) as Snapshot;
  const client = postgres(env().DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    const counts = await importSnapshot(client, snap);
    const names = snap.tables.projects.map((p) => p.name).join(", ");
    console.log(`Demo data loaded: ${names} (${counts.runs} answers, ${counts.propositions} claims, ${counts.pages} pages)`);
  } finally {
    await client.end();
  }
  process.exit(0);
}

for (const { prompts, ...project } of SEEDS) {
  const [existing] = await db().select().from(schema.projects).where(eq(schema.projects.name, project.name));
  if (existing) {
    console.log(`${project.name}: already there, skipped`);
    continue;
  }
  const [p] = await db().insert(schema.projects).values(project).returning();
  await db()
    .insert(schema.prompts)
    .values(prompts.map((text) => ({ projectId: p.id, text })));
  console.log(`${project.name}: created with ${prompts.length} prompts`);
}
process.exit(0);
