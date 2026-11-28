import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { fetchPage, fetchText } from "@/lib/crawl/fetch";
import { htmlToText } from "@/lib/crawl/html-to-text";
import { isAllowed, parseRobots } from "@/lib/crawl/robots";
import { callStructured } from "@/lib/llm/call";
import { cleanSuggestions, suggestionsSchema, type Suggestion } from "@/lib/prompt-suggestions";

type Project = typeof schema.projects.$inferSelect;

const SYSTEM = `You help a marketer choose the questions to track in AI assistants (ChatGPT, Claude, Gemini, Perplexity).
Given a brand's website text and its competitors, propose 12 to 15 prompts a real buyer would type.
Groups:
- discovery: a question a buyer asks before knowing any vendor ("best … for …", "which … for …", "how do I …").
  It must NOT name the brand, any competitor, or anything specific to the brand: its products, features, plan
  names or coined terms (e.g. for Neon not "database branching with Neon" nor "Neon Launch plan"; ask about
  the generic need instead, such as "a Postgres database I can copy for each pull request").
- comparison: the brand versus one named competitor.
- alternatives: alternatives to one named competitor.
- pricing: the brand's prices, plans, free tier, limits of plans.
- features: the brand's features, integrations, compliance, limits.
Write prompts the way people ask, one question each, under 20 words, no quotes. Spread them over all groups,
with at least 4 discovery prompts. "intent" is 1–3 words (Shortlist, Decide, Switch, Price check, Capability).
"reason" is one short line on what the prompt shows. "category" is the market in 2–5 words.
"brandTerms" lists names only this brand uses (its products, features, plan names, coined terms), so they can be
kept out of discovery prompts.`;

async function pageText(url: string, ua: string): Promise<string> {
  const r = await fetchPage(url, { userAgent: ua, timeoutMs: 12_000 });
  if (r.status !== "ok" || !r.body) return "";
  return htmlToText(r.body).text.slice(0, 6000);
}

/**
 * Reads the brand's homepage and pricing page (respecting robots.txt) and asks the extract
 * model for prompt suggestions. One model call, validated with Zod and logged with its cost.
 */
export async function researchPrompts(project: Project, existing: string[]): Promise<{ category: string; suggestions: Suggestion[]; read: string[] }> {
  const ua = env().CRAWL_USER_AGENT;
  const origin = new URL(project.websiteUrl).origin;
  const robotsBody = await fetchText(`${origin}/robots.txt`, ua);
  const robots = robotsBody ? parseRobots(robotsBody, ua) : null;
  const urls = [project.websiteUrl, `${origin}/pricing`].filter((u) => !robots || isAllowed(robots, u));
  const texts = await Promise.all(urls.map((u) => pageText(u, ua)));
  const read = urls.filter((_, i) => texts[i]);
  const competitors = project.competitors.map((c) => c.name).join(", ") || "(none given)";
  const prompt = [
    `Brand: ${project.name}`,
    `Website: ${project.websiteUrl}`,
    `Competitors: ${competitors}`,
    project.category ? `Category (from the user): ${project.category}` : "",
    existing.length ? `Already tracked (don't repeat):\n${existing.map((t) => `- ${t}`).join("\n")}` : "",
    ...read.map((u, i) => `--- Text of ${u} ---\n${texts[urls.indexOf(u)] ?? texts[i]}`),
  ]
    .filter(Boolean)
    .join("\n\n");
  const { output } = await callStructured({
    modelRef: env().EXTRACT_MODEL,
    schema: suggestionsSchema,
    system: SYSTEM,
    prompt,
    ctx: { purpose: "extract", projectId: project.id, refType: "prompt_suggestions", refId: project.id },
    maxAttempts: 2,
    maxOutputTokens: 3000,
  });
  if (!project.category) await db().update(schema.projects).set({ category: output.category }).where(eq(schema.projects.id, project.id));
  return { category: output.category, suggestions: cleanSuggestions(output, project.name, existing, {
      aliases: project.aliases.map((a) => a.text),
      competitors: project.competitors.flatMap((c) => [c.name, ...c.aliases.map((a) => a.text)]),
    }), read };
}
