import { ArrowRight } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { createProject } from "@/app/actions";
import { AliasEditor, SubmitButton } from "@/components/client";
import { AppShell } from "@/components/shell";
import { Field, PageHeader } from "@/components/ui";

/** Focused creation form (reference app keeps project creation on its own narrow page). */
async function NewProject() {
  await connection();
  return (
    <AppShell>
      <div className="max-w-xl space-y-8">
        <PageHeader
          back={{ href: "/", label: "Projects" }}
          title="New project"
          description="Tell us which brand to track and who it competes with. You can change all of this later in the project's settings."
        />
        <form action={createProject} className="space-y-6 border-t border-line pt-8">
          <Field label="Brand name" htmlFor="name" help="The brand as people write it.">
            <input id="name" name="name" required className="input" placeholder="Neon" />
          </Field>
          <Field label="Website" htmlFor="websiteUrl" help="Its main website. The brand's own pages are the evidence.">
            <input id="websiteUrl" name="websiteUrl" type="url" required className="input" placeholder="https://neon.com" />
          </Field>
          <Field
            label="Brand domains (optional)"
            htmlFor="brandDomains"
            help="Pages on these hosts count as the brand's own site. Defaults to the website's host."
          >
            <input id="brandDomains" name="brandDomains" className="input" placeholder="neon.com, neon.tech" />
          </Field>
          <Field label="Aliases" help="Other names the models might use for the brand.">
            <AliasEditor name="aliases" initial={[]} />
          </Field>
          <Field label="Competitors (optional)" htmlFor="competitors" help="One per line: Name | domain | other names. Used for share of voice.">
            <textarea
              id="competitors"
              name="competitors"
              rows={3}
              className="input font-mono text-[13px]"
              placeholder={"Supabase | supabase.com\nPlanetScale | planetscale.com"}
            />
          </Field>
          <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
            <span className="text-xs text-muted">Next you&apos;ll add prompts, then press Run all.</span>
            <SubmitButton pendingText="Creating…">
              Create project <ArrowRight aria-hidden className="size-3.5" />
            </SubmitButton>
          </div>
        </form>
      </div>
    </AppShell>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="min-h-dvh" />}>
      <NewProject />
    </Suspense>
  );
}
