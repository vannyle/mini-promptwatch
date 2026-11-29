"use server";

import { and, eq } from "drizzle-orm";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db/client";
import type { Alias, Competitor } from "@/db/schema";
import { parseModelRef } from "@/env";
import { tierFor } from "@/lib/authority";
import { PAGE_TYPES, type PageType } from "@/lib/crawl/page-type";
import { needsUpdateList, setMark } from "@/lib/queries";
import { addManualPage } from "@/pipeline/crawl-pages";
import { redetectProjectMentions } from "@/pipeline/detect-mentions";
import { startPageRecheck, startStep, type StepName } from "@/pipeline/orchestrate";
import { researchPrompts } from "@/pipeline/suggest-prompts";
import { autofillFromWebsite } from "@/pipeline/autofill-project";
import type { Change } from "@/lib/project-autofill";
import { PROMPT_GROUPS, type PromptGroup } from "@/lib/prompt-suggestions";

/**
 * Server actions. This demo has no accounts, so there is nothing to authorize; every
 * input is still validated with Zod because actions are reachable by direct POST.
 */

const id = z.string().uuid();

const aliasSchema = z.array(z.object({ text: z.string().trim().min(1).max(100), caseSensitive: z.boolean() })).max(50);

/** "Name | domain | alias1, alias2" per line. */
export async function parseCompetitors(text: string): Promise<Competitor[]> {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, domain, aliases] = line.split("|").map((s) => s?.trim() ?? "");
      return {
        name,
        ...(domain ? { domain: domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "") } : {}),
        aliases: (aliases ?? "")
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean)
          .map((a) => ({ text: a, caseSensitive: false })),
      };
    })
    .filter((c) => c.name);
}

function lines(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const projectForm = z.object({
  name: z.string().trim().min(1).max(100),
  websiteUrl: z.string().trim().url(),
  brandDomains: z.string().default(""),
  aliases: z.string().default("[]"),
  competitors: z.string().default(""),
  seedUrls: z.string().default(""),
  category: z.string().trim().max(80).default(""),
});

async function readProjectForm(fd: FormData) {
  const f = projectForm.parse(Object.fromEntries(fd));
  const aliases: Alias[] = aliasSchema.parse(JSON.parse(f.aliases || "[]"));
  const host = new URL(f.websiteUrl).hostname.replace(/^www\./, "");
  const domains = lines(f.brandDomains).map((d) => d.replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase());
  return {
    name: f.name,
    websiteUrl: f.websiteUrl.replace(/\/+$/, ""),
    brandDomains: domains.length ? domains : [host],
    aliases,
    competitors: await parseCompetitors(f.competitors),
    seedUrls: lines(f.seedUrls).filter((u) => z.string().url().safeParse(u).success),
    category: f.category || null,
  };
}

export async function createProject(fd: FormData) {
  const values = await readProjectForm(fd);
  const [p] = await db().insert(schema.projects).values(values).returning();
  // The sidebar lives in the root layout; make it pick up the new project.
  revalidatePath("/", "layout");
  redirect(`/projects/${p.id}/prompts?suggest=1`);
}

export async function updateProject(projectId: string, fd: FormData) {
  id.parse(projectId);
  const values = await readProjectForm(fd);
  await db().update(schema.projects).set({ ...values, updatedAt: new Date() }).where(eq(schema.projects.id, projectId));
  // Aliases may have changed: recompute mentions for existing answers.
  await redetectProjectMentions(projectId);
  refresh();
}

export async function deleteProject(projectId: string) {
  id.parse(projectId);
  await db().delete(schema.projects).where(eq(schema.projects.id, projectId));
  revalidatePath("/", "layout");
  redirect("/");
}

const promptText = z.string().trim().min(3).max(2000);

/** What a form action returns when the input is wrong: a message to show next to the field. */
export type FormError = { error: string };

/** Why a prompt was refused, in words; `line` is set when several prompts were pasted at once. */
function promptProblem(text: string, line: number | null): string {
  const which = line === null ? "The prompt" : `Line ${line}`;
  return text.length < 3 ? `${which} is too short: a prompt needs at least 3 characters.` : `${which} is too long: a prompt can have at most 2,000 characters.`;
}

/**
 * Add one prompt per line. Typing mistakes come back as a message for the form instead of an
 * exception, and nothing is saved until every line is valid.
 */
export async function addPrompt(projectId: string, fd: FormData): Promise<FormError | undefined> {
  id.parse(projectId);
  const texts = String(fd.get("text") ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const bad = texts.findIndex((t) => !promptText.safeParse(t).success);
  if (bad >= 0) return { error: promptProblem(texts[bad], texts.length > 1 ? bad + 1 : null) };
  if (texts.length) await db().insert(schema.prompts).values(texts.map((text) => ({ projectId, text })));
  refresh();
}

const suggestionInput = z
  .array(z.object({ text: promptText, group: z.enum(PROMPT_GROUPS).nullable() }))
  .min(1)
  .max(50);

/** Adds the ticked suggestions, with their group. Skips texts the project already has. */
export async function addSuggestedPrompts(projectId: string, items: Array<{ text: string; group: PromptGroup | null }>, category?: string) {
  id.parse(projectId);
  const list = suggestionInput.parse(items);
  const existing = await db().select({ text: schema.prompts.text }).from(schema.prompts).where(eq(schema.prompts.projectId, projectId));
  const have = new Set(existing.map((e) => e.text.trim().toLowerCase()));
  const fresh = list.filter((x) => !have.has(x.text.trim().toLowerCase()));
  if (fresh.length) await db().insert(schema.prompts).values(fresh.map((x) => ({ projectId, text: x.text, group: x.group })));
  const cat = z.string().trim().max(80).optional().parse(category);
  if (cat) await db().update(schema.projects).set({ category: cat }).where(eq(schema.projects.id, projectId));
  refresh();
  return { added: fresh.length };
}

/** One model call that reads the homepage and pricing page and proposes prompts. */
export async function researchPromptSuggestions(projectId: string) {
  id.parse(projectId);
  const [p] = await db().select().from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!p) return { ok: false as const, error: "Project not found." };
  const existing = await db().select({ text: schema.prompts.text }).from(schema.prompts).where(eq(schema.prompts.projectId, projectId));
  try {
    const r = await researchPrompts(p, existing.map((e) => e.text));
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}

export async function updatePrompt(promptId: string, fd: FormData): Promise<FormError | undefined> {
  id.parse(promptId);
  const raw = String(fd.get("text") ?? "").trim();
  const parsed = promptText.safeParse(raw);
  if (!parsed.success) return { error: promptProblem(raw, null) };
  const text = parsed.data;
  await db().update(schema.prompts).set({ text, updatedAt: new Date() }).where(eq(schema.prompts.id, promptId));
  refresh();
}

export async function deletePrompt(promptId: string) {
  id.parse(promptId);
  // Hard delete. Runs keep a copy of the prompt text, so history survives.
  await db().delete(schema.prompts).where(eq(schema.prompts.id, promptId));
  refresh();
}

const steps = ["full", "run", "extract", "group", "crawl", "judge", "judge_all"] as const;

export async function runStep(projectId: string, step: StepName, fd?: FormData) {
  id.parse(projectId);
  z.enum(steps).parse(step);
  // Several promptId fields run several prompts (the Answers page's "Retry failed").
  const promptIds = (fd?.getAll("promptId") ?? []).map((v) => id.parse(v));
  const model = fd?.get("model");
  const propositionId = fd?.get("propositionId");
  await startStep(projectId, step, {
    promptIds: promptIds.length ? promptIds : undefined,
    models: model ? [parseModelRef(z.string().regex(/^(openai|anthropic|google|perplexity):[\w.\-]+$/).parse(model))] : undefined,
    propositionIds: propositionId ? [id.parse(propositionId)] : undefined,
    force: fd?.get("force") === "1",
  });
  refresh();
}

/** "Re-check page" on Needs update: fetch the page again and re-check the facts it was flagged for. */
export async function recheckPage(projectId: string, pageId: string) {
  id.parse(projectId);
  id.parse(pageId);
  const propositionIds = [...new Set((await needsUpdateList(projectId)).filter((f) => f.pageId === pageId).map((f) => f.propositionId))];
  if (propositionIds.length) await startPageRecheck(projectId, pageId, propositionIds);
  refresh();
}

export async function markClaim(claimId: string, mark: "accurate" | "inaccurate" | null) {
  id.parse(claimId);
  z.enum(["accurate", "inaccurate"]).nullable().parse(mark);
  await setMark(claimId, mark);
  refresh();
}

export async function setPageType(pageId: string, fd: FormData) {
  id.parse(pageId);
  const pageType = z.enum(PAGE_TYPES as [PageType, ...PageType[]]).parse(fd.get("pageType"));
  const [page] = await db().select().from(schema.pages).where(eq(schema.pages.id, pageId));
  if (!page) return;
  await db()
    .update(schema.pages)
    .set({ pageType, tier: tierFor(pageType, page.isBrand) })
    .where(eq(schema.pages.id, pageId));
  refresh();
}

export async function addPage(projectId: string, fd: FormData) {
  id.parse(projectId);
  const url = z.string().trim().url().parse(fd.get("url"));
  await addManualPage(projectId, url);
  refresh();
}

export async function removePage(projectId: string, pageId: string) {
  id.parse(projectId);
  id.parse(pageId);
  await db().delete(schema.pages).where(and(eq(schema.pages.id, pageId), eq(schema.pages.projectId, projectId)));
  refresh();
}

/** "Fill with AI": reads the website and proposes the project fields. Nothing is saved. */
export async function autofillProject(websiteUrl: string, projectId?: string) {
  const url = z.string().trim().url().safeParse(websiteUrl);
  if (!url.success) return { ok: false as const, error: "Enter the website's full address first, e.g. https://example.com" };
  try {
    // In Settings, the project's competitors are passed on so the model suggests others and
    // the clean-up skips any that share a domain with one already listed.
    let existing: Array<{ name: string; domain?: string | null }> = [];
    if (projectId) {
      const [p] = await db().select({ competitors: schema.projects.competitors }).from(schema.projects).where(eq(schema.projects.id, id.parse(projectId)));
      existing = p?.competitors.map((c) => ({ name: c.name, domain: c.domain ?? null })) ?? [];
    }
    return { ok: true as const, ...(await autofillFromWebsite(url.data, existing)) };
  } catch (e) {
    return { ok: false as const, error: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}

/** The ticked suggestions as the client sends them; checked whole before anything is applied. */
const changeInput = z
  .array(
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("competitor"),
        competitor: z.object({
          name: z.string().trim().min(1).max(80),
          domain: z.string().trim().max(100).nullish(),
          aliases: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
        }),
      }),
      z.object({ kind: z.literal("alias"), alias: aliasSchema.element }),
      z.object({ kind: z.literal("category"), value: z.string().trim().min(1).max(80) }),
      z.object({ kind: z.literal("name"), value: z.string().trim().min(1).max(100) }),
    ]),
  )
  .max(100);

/** Settings: applies the ticked AI suggestions. Only adds, unless a replacement was ticked. */
export async function applyProjectChanges(projectId: string, input: Change[]) {
  id.parse(projectId);
  const changes = changeInput.parse(input);
  const [p] = await db().select().from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!p) return;
  const competitors = [...p.competitors];
  const aliases = [...p.aliases];
  let { name, category } = p;
  for (const c of changes) {
    if (c.kind === "competitor" && !competitors.some((x) => x.name.toLowerCase() === c.competitor.name.toLowerCase()))
      competitors.push({
        name: c.competitor.name,
        ...(c.competitor.domain ? { domain: c.competitor.domain } : {}),
        aliases: c.competitor.aliases.slice(0, 4).map((a) => ({ text: a, caseSensitive: false })),
      });
    if (c.kind === "alias" && !aliases.some((x) => x.text.toLowerCase() === c.alias.text.toLowerCase())) aliases.push(c.alias);
    if (c.kind === "category") category = c.value;
    if (c.kind === "name") name = c.value;
  }
  await db().update(schema.projects).set({ name, category, competitors, aliases, updatedAt: new Date() }).where(eq(schema.projects.id, projectId));
  await redetectProjectMentions(projectId);
  revalidatePath("/", "layout");
  refresh();
}
