import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { env } from "@/env";
import { callStructured } from "@/lib/llm/call";
import { cosine, embeddingsEnabled, embedText } from "@/lib/llm/embed";
import { GROUP_SYSTEM, groupPrompt } from "@/lib/llm/prompts/group";
import { groupSchema } from "@/lib/llm/schemas";
import { noProgress, type Progress } from "./jobs";

/**
 * Incremental grouping, so proposition and claim IDs stay stable across re-runs.
 *
 * For each claim mention not yet grouped:
 * 1. Take the 8 nearest propositions (embedding cosine if configured, else pg_trgm).
 * 2. The model decides: same, opposite, or new.
 * 3. same → the claim with polarity "affirms"; opposite → "denies"; new → a new
 *    proposition written as a neutral affirmative statement.
 */

export const CANDIDATES = 8;

type Candidate = { id: string; statement: string; attribute: string; value: string | null };

async function candidates(projectId: string, text: string, embedding: number[] | null): Promise<Candidate[]> {
  if (embedding) {
    const props = await db()
      .select({
        id: schema.propositions.id,
        statement: schema.propositions.statement,
        attribute: schema.propositions.attribute,
        value: schema.propositions.value,
        embedding: schema.propositions.embedding,
      })
      .from(schema.propositions)
      .where(eq(schema.propositions.projectId, projectId));
    return props
      .map((p) => ({ ...p, sim: p.embedding ? cosine(embedding, p.embedding) : 0 }))
      .sort((a, b) => b.sim - a.sim)
      .slice(0, CANDIDATES);
  }
  const rows = await db().execute<Candidate & { sim: number }>(sql`
    select id, statement, attribute, value,
           greatest(similarity(statement, ${text}), similarity(attribute, ${text})) as sim
    from propositions
    where project_id = ${projectId}
    order by sim desc
    limit ${CANDIDATES}`);
  return [...rows];
}

export async function groupClaims(
  projectId: string,
  opts: { progress?: Progress } = {},
): Promise<{ grouped: number; newPropositions: number; failed: number }> {
  const progress = opts.progress ?? noProgress;
  const pending = await db()
    .select({ m: schema.claimMentions })
    .from(schema.claimMentions)
    .innerJoin(schema.runs, eq(schema.claimMentions.runId, schema.runs.id))
    .where(and(eq(schema.runs.projectId, projectId), isNull(schema.claimMentions.claimId)))
    .orderBy(schema.claimMentions.createdAt);

  await progress.setTotal(pending.length);
  let grouped = 0;
  let created = 0;
  let failed = 0;
  const useEmbeddings = embeddingsEnabled();

  // Sequential on purpose: each new proposition must be a candidate for the next claim.
  for (const { m } of pending) {
    try {
      const query = `${m.statement} ${m.attribute}`;
      const emb = useEmbeddings ? await embedText(query, { purpose: "embed", projectId, refType: "claim_mention", refId: m.id }) : null;
      const cands = await candidates(projectId, query, emb);
      const labelled = cands.map((c, i) => ({ ...c, label: `C${i + 1}` }));
      const { output } = await callStructured({
        modelRef: env().GROUP_MODEL,
        schema: groupSchema,
        system: GROUP_SYSTEM,
        prompt: groupPrompt(m, labelled),
        ctx: { purpose: "group", projectId, refType: "claim_mention", refId: m.id },
        maxOutputTokens: 1000,
      });

      let propositionId: string;
      let polarity: "affirms" | "denies";
      const chosen = labelled.find((c) => c.label === output.candidate?.trim());
      if ((output.decision === "same" || output.decision === "opposite") && chosen) {
        propositionId = chosen.id;
        polarity = output.decision === "same" ? "affirms" : "denies";
      } else {
        const statement = output.new_statement?.trim() || m.statement;
        polarity = output.new_statement ? (output.new_polarity ?? "affirms") : m.polarity;
        const [p] = await db()
          .insert(schema.propositions)
          .values({ projectId, statement, topic: m.topic, attribute: m.attribute, value: m.value, embedding: emb })
          .returning();
        propositionId = p.id;
        created++;
        // The proposition's own embedding is of the affirmative statement, not the claim.
        if (useEmbeddings && statement !== m.statement) {
          const pe = await embedText(`${statement} ${m.attribute}`, { purpose: "embed", projectId, refType: "proposition", refId: p.id });
          if (pe) await db().update(schema.propositions).set({ embedding: pe }).where(eq(schema.propositions.id, p.id));
        }
      }

      const [claim] = await db()
        .insert(schema.claims)
        .values({ propositionId, polarity, canonicalText: m.statement })
        .onConflictDoUpdate({
          target: [schema.claims.propositionId, schema.claims.polarity],
          set: { propositionId: sql`excluded.proposition_id` }, // no-op update to get the row back
        })
        .returning();
      await db().update(schema.claimMentions).set({ claimId: claim.id }).where(eq(schema.claimMentions.id, m.id));
      grouped++;
    } catch (e) {
      console.error("grouping failed for claim mention", m.id, e);
      failed++;
    } finally {
      await progress.tick();
    }
  }
  return { grouped, newPropositions: created, failed };
}
