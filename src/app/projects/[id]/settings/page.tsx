import type { Metadata } from "next";
import { Suspense } from "react";
import { deleteProject, updateProject } from "@/app/actions";
import { AliasEditor, CompetitorEditor, SubmitButton } from "@/components/client";
import { EvidencePages } from "@/components/evidence-pages";
import { SuggestChanges } from "@/components/project-form";
import { settingsVersion } from "@/lib/project-autofill";
import { Field, FormCard, PageHeader, Section } from "@/components/ui";
import { env, parseModelRef, providerConfigured } from "@/env";
import { modelName } from "@/lib/run-errors";
import { loadProject } from "@/lib/project";

export const metadata: Metadata = { title: "Settings" };

const card = "space-y-5 rounded-[10px] border border-line p-5";

async function Settings({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadProject(params);
  return (
    <div className="space-y-8">
      <PageHeader
        site={p.websiteUrl} title="Settings" description="What counts as a mention of the brand, which pages are its own, and where evidence comes from." />

      <SuggestChanges
        projectId={p.id}
        website={p.websiteUrl}
        current={{ name: p.name, category: p.category, aliases: p.aliases.map((x) => x.text), competitors: p.competitors.map((c) => ({ name: c.name, domain: c.domain ?? null })) }}
        canAutofill={providerConfigured(parseModelRef(env().EXTRACT_MODEL).provider) || process.env.E2E_FAKE_AUTOFILL === "1"}
        modelName={modelName(env().EXTRACT_MODEL)}
      />

      {/* Keyed by the saved values: the editors keep their own state, so when the data changes
          elsewhere (Suggest with AI → Apply) the form remounts and shows what is saved. Without
          it the old rows stay on screen and Save would write them back over the applied changes. */}
      <form key={settingsVersion(p)} action={updateProject.bind(null, p.id)} className="space-y-8">
        <Section divider aside title="Brand" description="The name and website of the brand this project tracks.">
          <div className={card}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Brand name" htmlFor="name">
                <input id="name" name="name" required maxLength={100} defaultValue={p.name} className="input" />
              </Field>
              <Field label="Website" htmlFor="websiteUrl">
                <input id="websiteUrl" name="websiteUrl" type="url" required defaultValue={p.websiteUrl} className="input" />
              </Field>
            </div>
            <Field label="Brand domains" htmlFor="brandDomains" help="Pages on these hosts count as the brand's own site.">
              <input id="brandDomains" name="brandDomains" defaultValue={p.brandDomains.join(", ")} className="input" />
            </Field>
          </div>
        </Section>

        <Section divider aside title="Mentions" description="How answers are scanned for the brand and its competitors. Saving re-scans every existing answer.">
          <div className={card}>
            <Field label="Aliases" help="Other names the models might use for the brand.">
              <AliasEditor name="aliases" initial={p.aliases} />
            </Field>
            <Field label="Competitors" help="They make the Market page and share of voice.">
              <CompetitorEditor
                name="competitors"
                initial={p.competitors.map((c) => ({ name: c.name, domain: c.domain ?? "", aliases: c.aliases.map((x) => x.text).join(", ") }))}
              />
            </Field>
            <Field label="Category" htmlFor="category" help="The market in a few words; used for suggested discovery prompts.">
              <input id="category" name="category" maxLength={80} defaultValue={p.category ?? ""} className="input" />
            </Field>
          </div>
        </Section>

        <Section divider aside title="Evidence" description="Pages that are always fetched, in addition to what the crawler finds through the sitemap.">
          <div className={card}>
            <Field label="Extra evidence URLs" htmlFor="seedUrls" help="One per line.">
              <textarea id="seedUrls" name="seedUrls" rows={3} defaultValue={p.seedUrls.join("\n")} className="input font-mono text-[13px]" />
            </Field>
          </div>
        </Section>

        <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t border-line bg-surface/90 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
          <span className="text-xs text-muted">Changes apply to the next run. Mentions in existing answers are recomputed on save.</span>
          <SubmitButton pendingText="Saving…" doneToast="Settings saved. Mentions were recomputed.">
            Save changes
          </SubmitButton>
        </div>
      </form>

      <Section divider aside id="evidence-pages" title="Evidence pages" description="Every page the fact check has read: the brand's own site, plus pages the models cited.">
        <EvidencePages projectId={p.id} />
      </Section>

      <Section divider aside title="Danger zone" description="Deleting a project removes all its prompts, runs, claims and pages. This cannot be undone.">
        <form action={deleteProject.bind(null, p.id)}>
          <FormCard
            tone="danger"
            hint={`Deletes ${p.name} permanently.`}
            footer={
              <SubmitButton variant="danger" confirm={`Delete ${p.name} and all its runs, claims and pages?`}>
                Delete project
              </SubmitButton>
            }
          >
            <p className="text-[13px]">
              Delete <strong>{p.name}</strong> and everything collected for it.
            </p>
          </FormCard>
        </form>
      </Section>
    </div>
  );
}

export default function Page({ params }: PageProps<"/projects/[id]/settings">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <Settings params={params} />
    </Suspense>
  );
}
