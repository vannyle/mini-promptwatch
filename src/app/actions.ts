"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db/client";
import type { Alias, Competitor } from "@/db/schema";
import { parseModelRef } from "@/env";
import { tierFor } from "@/lib/authority";
import { PAGE_TYPES, type PageType } from "@/lib/crawl/page-type";
import { setMark } from "@/lib/queries";
import { addManualPage } from "@/pipeline/crawl-pages";
import { redetectProjectMentions } from "@/pipeline/detect-mentions";
import { startStep, type StepName } from "@/pipeline/orchestrate";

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
  };
}

export async function createProject(fd: FormData) {
  const values = await readProjectForm(fd);
  const [p] = await db().insert(schema.projects).values(values).returning();
  redirect(`/projects/${p.id}/prompts`);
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
  redirect("/");
}

const promptText = z.string().trim().min(3).max(2000);

export async function addPrompt(projectId: string, fd: FormData) {
  id.parse(projectId);
  const texts = String(fd.get("text") ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((t) => promptText.parse(t));
  if (texts.length) await db().insert(schema.prompts).values(texts.map((text) => ({ projectId, text })));
  refresh();
}

export async function updatePrompt(promptId: string, fd: FormData) {
  id.parse(promptId);
  const text = promptText.parse(fd.get("text"));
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
  const promptId = fd?.get("promptId");
  const model = fd?.get("model");
  const propositionId = fd?.get("propositionId");
  await startStep(projectId, step, {
    promptIds: promptId ? [id.parse(promptId)] : undefined,
    models: model ? [parseModelRef(z.string().regex(/^(openai|anthropic|google|perplexity):[\w.\-]+$/).parse(model))] : undefined,
    propositionIds: propositionId ? [id.parse(propositionId)] : undefined,
    force: fd?.get("force") === "1",
  });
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
