import { desc, eq, sql } from "drizzle-orm";
import { Suspense } from "react";
import { db, schema } from "@/db/client";
import { addPrompt, deletePrompt, runStep, updatePrompt } from "@/app/actions";
import { buttonClass } from "@/components/button-class";
import { PromptRow, SubmitButton } from "@/components/client";
import { History, MessageSquareText, RotateCw } from "lucide-react";
import Link from "next/link";
import { Badge, Empty, pct, PageHeader } from "@/components/ui";
import { loadProject } from "@/lib/project";
import { modelKey } from "@/lib/queries";
import { enabledModels } from "@/pipeline/run-prompts";

/**
 * Answers: one grid of prompt × model with the latest answer in each cell. Prompts are
 * edited in place in the first column, so setting up and reading results are one page.
 */
async function Answers({ params }: { params: Promise<{ id: string }> }) {
  const p = await loadProject(params);
  const prompts = await db().select().from(schema.prompts).where(eq(schema.prompts.projectId, p.id)).orderBy(schema.prompts.createdAt);
  // Latest run per prompt × model.
  const latest = await db()
    .selectDistinctOn([schema.runs.promptId, schema.runs.provider, schema.runs.model], {
      id: schema.runs.id,
      promptId: schema.runs.promptId,
      provider: schema.runs.provider,
      model: schema.runs.model,
      status: schema.runs.status,
      error: schema.runs.error,
      brand: sql<boolean>`exists (select 1 from run_mentions m where m.run_id = runs.id and m.is_brand)`,
    })
    .from(schema.runs)
    .where(eq(schema.runs.projectId, p.id))
    .orderBy(schema.runs.promptId, schema.runs.provider, schema.runs.model, desc(schema.runs.createdAt));
  const models = [...new Set([...enabledModels().map((m) => modelKey(m.provider, m.model)), ...latest.map((r) => modelKey(r.provider, r.model))])];
  const cell = (promptId: string, m: string) => latest.find((r) => r.promptId === promptId && modelKey(r.provider, r.model) === m);
  const ok = latest.filter((r) => r.status === "ok" && prompts.some((pr) => pr.id === r.promptId));
  const mentioned = ok.filter((r) => r.brand).length;
  const base = `/projects/${p.id}`;

  return (
    <div className="space-y-6">
      <PageHeader
        site={p.websiteUrl}
        title="Answers"
        description={
          <>
            {prompts.length} prompt{prompts.length === 1 ? "" : "s"} × {models.length} model{models.length === 1 ? "" : "s"}
            {ok.length > 0 && (
              <>
                {" "}
                · {p.name} is mentioned in {mentioned} of {ok.length} latest answers ({pct(mentioned / ok.length)})
              </>
            )}
          </>
        }
        actions={
          <Link href={`${base}/runs`} className={buttonClass("secondary")}>
            <History aria-hidden className="size-3.5" /> Batch history
          </Link>
        }
      />
      <section className="space-y-4">
        {prompts.length === 0 ? (
          <Empty title="No prompts yet" icon={MessageSquareText}>Add the questions a buyer would ask an AI assistant, one per line, then press Run all on the overview.</Empty>
        ) : (
          <div className="table-card">
            <table className="table">
              <thead>
                <tr>
                  <th>Prompt</th>
                  {models.map((m) => (
                    <th key={m} className="text-center font-mono font-normal" title={m}>
                      {m.split(":")[1] ?? m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {prompts.map((pr) => (
                  <tr key={pr.id}>
                    <td className="min-w-72">
                      <PromptRow
                        text={pr.text}
                        updateAction={updatePrompt.bind(null, pr.id)}
                        deleteAction={deletePrompt.bind(null, pr.id)}
                        extra={
                          <form action={runStep.bind(null, p.id, "run")}>
                            <input type="hidden" name="promptId" value={pr.id} />
                            <SubmitButton variant="ghost" size="sm" pendingText="Starting…">
                              Run
                            </SubmitButton>
                          </form>
                        }
                      />
                    </td>
                    {models.map((m) => {
                      const c = cell(pr.id, m);
                      return (
                        <td key={m} className="group/cell text-center align-middle">
                          <div className="flex items-center justify-center gap-1">
                            {!c ? (
                              <span className="text-muted" title="Not run yet">
                                ·<span className="sr-only">not run yet</span>
                              </span>
                            ) : c.status === "error" ? (
                              <Link href={`${base}/runs/${c.id}`} title={c.error ?? ""}>
                                <Badge kind="error">Error</Badge>
                              </Link>
                            ) : c.status === "pending" ? (
                              <span className="text-muted">running…</span>
                            ) : (
                              <Link href={`${base}/runs/${c.id}`} className="hover:opacity-80">
                                {c.brand ? (
                                  <Badge kind="ok">Mentioned</Badge>
                                ) : (
                                  <Badge kind="pending" dot={false}>
                                    Not mentioned
                                  </Badge>
                                )}
                              </Link>
                            )}
                            <form action={runStep.bind(null, p.id, "run")}>
                              <input type="hidden" name="promptId" value={pr.id} />
                              <input type="hidden" name="model" value={m} />
                              <button type="submit" title={`Run this prompt on ${m}`} aria-label={`Run this prompt on ${m}`} className="grid size-6 place-items-center rounded-md text-subtle opacity-0 group-hover/cell:opacity-100 hover:bg-hover hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100">
                                <RotateCw aria-hidden className="size-3.5" />
                              </button>
                            </form>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">Latest answer per prompt and model. Click a cell to read the answer; the ↻ button on hover re-runs just that cell.</p>
          </div>
        )}
        <form action={addPrompt.bind(null, p.id)} className="flex flex-col gap-2 sm:flex-row">
          <textarea name="text" rows={2} required className="input flex-1" placeholder="Add prompts, one per line" />
          <div>
            <SubmitButton pendingText="Adding…">Add</SubmitButton>
          </div>
        </form>
      </section>
    </div>
  );
}

export default function Page({ params }: PageProps<"/projects/[id]/prompts">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <Answers params={params} />
    </Suspense>
  );
}
