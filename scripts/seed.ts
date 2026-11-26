import "./_env";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";

/**
 * Seed the demo projects (Neon and RevenueCat) with prompts. Safe to run again: a
 * project that already exists (by name) is left alone.
 */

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
