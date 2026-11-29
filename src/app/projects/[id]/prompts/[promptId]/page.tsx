import type { Metadata } from "next";
import { ProviderLogo } from "@/components/brand";
import { Columns2, FileText } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AnswerBody, AnswerProperties, AnswerSections, loadPromptDetail, ModelTabs, RerunButton } from "@/components/prompt-detail";
import { buttonClass } from "@/components/button-class";
import { Badge, PageHeader } from "@/components/ui";
import { isUuid, loadProject } from "@/lib/project";
import { failureReason, modelName } from "@/lib/run-errors";

export const metadata: Metadata = { title: "Answer" };

/**
 * A prompt as a full page (Linear issue layout): the answer in a readable column and its
 * properties in a right rail. With two or more models, "Side by side" shows every answer in columns.
 */
async function PromptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; promptId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = await loadProject(params);
  const { promptId } = await params;
  if (!isUuid(promptId)) notFound();
  const sp = await searchParams;
  const selected = typeof sp.model === "string" ? sp.model : undefined;
  const side = sp.view === "side";
  const d = await loadPromptDetail(p, promptId, selected);
  if (!d) notFound();
  const base = `/projects/${p.id}/prompts/${promptId}`;
  const answered = d.models.filter((m) => d.latest.get(m));
  const qs = (q: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ model: d.model, view: side ? "side" : undefined, ...q })) if (v) u.set(k, v);
    const s = u.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: `/projects/${p.id}/prompts?prompt=${promptId}`, label: "Answers" }}
        site={p.websiteUrl}
        title={d.prompt.text}
        description={`Asked to ${answered.length} model${answered.length === 1 ? "" : "s"}`}
        actions={
          <>
            {answered.length >= 2 && (
              <div role="group" aria-label="Layout" className="inline-flex gap-0.5 rounded-md bg-hover p-0.5">
                <Link href={qs({ view: undefined })} aria-pressed={!side} className={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-[13px] ${!side ? "bg-surface shadow-raised" : "text-muted"}`}>
                  <FileText aria-hidden className="size-3.5" /> One answer
                </Link>
                <Link href={qs({ view: "side" })} aria-pressed={side} className={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-[13px] ${side ? "bg-surface shadow-raised" : "text-muted"}`}>
                  <Columns2 aria-hidden className="size-3.5" /> Side by side
                </Link>
              </div>
            )}
            <RerunButton projectId={p.id} promptId={promptId} model={side ? undefined : d.model} size="md" />
          </>
        }
      />

      {side ? (
        <div className="grid grid-cols-1 gap-6 border-t border-line pt-6 md:grid-cols-2 xl:grid-cols-3">
          {await Promise.all(
            answered.map(async (m) => {
              const dm = (await loadPromptDetail(p, promptId, m))!;
              const r = dm.run;
              return (
                <section key={m} className="min-w-0 space-y-4 rounded-[10px] border border-line p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={qs({ view: undefined, model: m })} className="inline-flex items-center gap-2 text-sm font-semibold hover:text-accent-fg">
                      <ProviderLogo model={m} size={18} />
                      {modelName(m)}
                    </Link>
                    {r?.status === "error" ? (
                      <Badge kind="error">{failureReason(r.error)}</Badge>
                    ) : dm.mentions.some((x) => x.isBrand) ? (
                      <Badge kind="ok">Mentioned</Badge>
                    ) : (
                      <Badge kind="pending" dot={false}>
                        Not mentioned
                      </Badge>
                    )}
                  </div>
                  <AnswerBody d={dm} project={p} />
                </section>
              );
            }),
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-10 border-t border-line pt-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-6">
            <ModelTabs d={d} nav={{ modelHref: (m) => qs({ model: m }) }} />
            <article className="mx-auto max-w-[720px]">
              {d.run ? <AnswerBody d={d} project={p} /> : <p className="text-[13px] text-muted">This model hasn&apos;t answered this prompt yet.</p>}
            </article>
            <div className="mx-auto max-w-[720px]">
              <AnswerSections d={d} projectId={p.id} />
            </div>
          </div>
          <aside aria-label="Properties" className="space-y-4 lg:sticky lg:top-6 lg:self-start">
            <div className="rounded-[10px] border border-line p-4">
              <div className="mb-3 text-xs font-medium text-muted">{d.model ? modelName(d.model) : "Answer"}</div>
              <AnswerProperties d={d} columns={1} />
            </div>
            <Link href={`/projects/${p.id}/prompts?prompt=${promptId}`} className={`${buttonClass("ghost", "sm")} w-full`}>
              Back to the list
            </Link>
          </aside>
        </div>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/projects/[id]/prompts/[promptId]">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="skeleton h-40 w-full" />}>
      <PromptPage params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
