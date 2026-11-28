import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { NewProjectForm } from "@/components/project-form";
import { PageHeader } from "@/components/ui";
import { env, parseModelRef, providerConfigured } from "@/env";
import { modelName } from "@/lib/run-errors";

export const metadata: Metadata = { title: "New project" };

/** Focused creation form on its own narrow page. */
async function NewProject() {
  await connection();
  // E2E_FAKE_AUTOFILL=1 answers with a fixed suggestion and needs no key (smoke test).
  const canAutofill = providerConfigured(parseModelRef(env().EXTRACT_MODEL).provider) || process.env.E2E_FAKE_AUTOFILL === "1";
  return (
      <div className="max-w-xl space-y-8">
        <PageHeader
          back={{ href: "/", label: "Projects" }}
          title="New project"
          description="Start with the website: Fill with AI proposes the rest, or fill it in by hand. You can change all of this later in Settings."
        />
        <NewProjectForm canAutofill={canAutofill} modelName={modelName(env().EXTRACT_MODEL)} />
      </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="min-h-dvh" />}>
      <NewProject />
    </Suspense>
  );
}
