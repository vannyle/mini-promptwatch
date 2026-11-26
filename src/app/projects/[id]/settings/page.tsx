import { Suspense } from "react";
import { deleteProject, updateProject } from "@/app/actions";
import { AliasEditor, SubmitButton } from "@/components/client";
import { Field, FormCard, PageHeader, Section } from "@/components/ui";
import { loadProject } from "@/lib/project";

const card = "space-y-5 rounded-[10px] border border-line p-5";

async function Settings({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadProject(params);
  const competitors = p.competitors
    .map((c) => [c.name, c.domain ?? "", c.aliases.map((a) => a.text).join(", ")].join(" | ").replace(/( \| )+$/, ""))
    .join("\n");
  return (
    <div className="space-y-8">
      <PageHeader
        site={p.websiteUrl} title="Settings" description="What counts as a mention of the brand, which pages are its own, and where evidence comes from." />

      <form action={updateProject.bind(null, p.id)} className="space-y-8">
        <Section divider aside title="Brand" description="The name and website of the brand this project tracks.">
          <div className={card}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Brand name" htmlFor="name">
                <input id="name" name="name" required defaultValue={p.name} className="input" />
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
            <Field label="Competitors" htmlFor="competitors" help="One per line: Name | domain | other names. Used for share of voice.">
              <textarea id="competitors" name="competitors" rows={5} defaultValue={competitors} className="input font-mono text-[13px]" />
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
          <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
        </div>
      </form>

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
