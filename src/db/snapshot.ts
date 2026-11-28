import { createHash } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { excerptPage } from "@/lib/excerpt-page";
import { chunkText } from "@/lib/text/chunks";

/**
 * A whole-database snapshot as JSON, for the demo data a fresh clone starts with
 * (demo/snapshot.json.gz, loaded by `npm run db:seed`, written by `npm run demo:export`).
 *
 * Rows go through Postgres's own JSON conversion (to_jsonb out, json_populate_recordset in),
 * so every column type, enums and timestamps included, round-trips without per-table code.
 * Tables are written parents first so foreign keys hold while loading.
 */

/** Every table, parents before children. A table missing from both lists fails the export. */
export const SNAPSHOT_TABLES = [
  "projects",
  "prompts",
  "run_batches",
  "runs",
  "run_mentions",
  "propositions",
  "claims",
  "claim_mentions",
  "user_marks",
  "pages",
  "page_chunks",
  "checks",
  "evidence_quotes",
  "source_verdicts",
  "page_flags",
  "llm_calls",
  "site_icons",
] as const;

/** Run progress is transient: a restored database shouldn't show a job as running. */
const SKIPPED_TABLES = ["jobs"];

export type Snapshot = {
  version: 1;
  exportedAt: string;
  /** The last migration applied when the snapshot was taken. */
  migration: string | null;
  /**
   * "excerpts": page text was cut to the passages quotes point at (the default for the
   * public demo: the repo shouldn't carry full copies of other sites' pages); page_chunks
   * are then rebuilt on import. "full": everything as stored.
   */
  pageText?: "excerpts" | "full";
  tables: Record<string, Array<Record<string, unknown>>>;
};

async function columns(sql: Sql | TransactionSql, table: string): Promise<{ all: string[]; generated: string[] }> {
  const rows = await sql<{ column_name: string; is_generated: string }[]>`
    select column_name, is_generated from information_schema.columns
    where table_schema = 'public' and table_name = ${table} order by ordinal_position`;
  return {
    all: rows.map((r) => r.column_name),
    generated: rows.filter((r) => r.is_generated === "ALWAYS").map((r) => r.column_name),
  };
}

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

export async function exportSnapshot(sql: Sql, migration: string | null, opts: { excerpts?: boolean } = { excerpts: true }): Promise<Snapshot> {
  const present = (
    await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`
  ).map((r) => r.table_name);
  const unknown = present.filter((t) => !(SNAPSHOT_TABLES as readonly string[]).includes(t) && !SKIPPED_TABLES.includes(t));
  if (unknown.length) throw new Error(`Add these tables to SNAPSHOT_TABLES (or SKIPPED_TABLES): ${unknown.join(", ")}`);

  const tables: Snapshot["tables"] = {};
  for (const table of SNAPSHOT_TABLES) {
    const { all, generated } = await columns(sql, table);
    // Generated columns (the full-text index vector) are left out; Postgres rebuilds them on insert.
    const drop = generated.map((c) => ` - '${c.replace(/'/g, "''")}'`).join("");
    const order = all.includes("id") ? "id" : all[0];
    const [row] = await sql.unsafe<{ rows: Array<Record<string, unknown>> | null }[]>(
      `select jsonb_agg(to_jsonb(t)${drop} order by t.${ident(order)}) as rows from ${ident(table)} t`,
    );
    tables[table] = row.rows ?? [];
  }
  if (opts.excerpts) excerptPages(tables);
  return { version: 1, exportedAt: new Date().toISOString(), migration, pageText: opts.excerpts ? "excerpts" : "full", tables };
}

/**
 * Cuts every page's text to the lines its evidence quotes point at, moves the quote offsets
 * with them (so each quote still equals text.slice(start, end)), and drops page_chunks, which
 * point into the old text; importSnapshot rebuilds them. A page no quote points at keeps its
 * title and metadata but no text.
 */
function excerptPages(tables: Snapshot["tables"]) {
  const quotesByPage = new Map<string, Array<Record<string, unknown>>>();
  for (const q of tables.evidence_quotes ?? []) {
    const list = quotesByPage.get(q.page_id as string) ?? [];
    list.push(q);
    quotesByPage.set(q.page_id as string, list);
  }
  for (const page of tables.pages ?? []) {
    const qs = quotesByPage.get(page.id as string) ?? [];
    const r = excerptPage(
      (page.text as string | null) ?? "",
      qs.map((q) => ({ id: q.id as string, start: q.start_offset as number, end: q.end_offset as number })),
    );
    page.text = r.text || null;
    page.text_hash = r.text ? createHash("sha256").update(r.text).digest("hex") : null;
    page.etag = null;
    for (const m of r.quotes) {
      const q = qs.find((x) => x.id === m.id)!;
      q.start_offset = m.start;
      q.end_offset = m.end;
    }
  }
  tables.page_chunks = [];
}

/** Rows per insert; a page's text can be large, so batches stay small. */
const BATCH = 200;

/**
 * Load a snapshot into an empty database, in one transaction. Only columns that both the
 * snapshot and the current schema have are written, so a column added by a later migration
 * takes its default.
 */
export async function importSnapshot(sql: Sql, snap: Snapshot): Promise<Record<string, number>> {
  if (snap.version !== 1) throw new Error(`Unsupported snapshot version ${String(snap.version)}`);
  const counts: Record<string, number> = {};
  await sql.begin(async (tx) => {
    for (const table of SNAPSHOT_TABLES) {
      const rows = snap.tables[table] ?? [];
      counts[table] = rows.length;
      if (!rows.length) continue;
      const { all, generated } = await columns(tx, table);
      const inSnapshot = new Set(rows.flatMap((r) => Object.keys(r)));
      const cols = all.filter((c) => !generated.includes(c) && inSnapshot.has(c)).map(ident).join(", ");
      // Sent as text and cast in SQL: a json-typed parameter would be encoded a second time.
      for (let i = 0; i < rows.length; i += BATCH) {
        await tx.unsafe(`insert into ${ident(table)} (${cols}) select ${cols} from json_populate_recordset(null::${ident(table)}, $1::text::json)`, [
          JSON.stringify(rows.slice(i, i + BATCH)),
        ]);
      }
    }
    // An excerpted snapshot ships no chunks: rebuild them from the (cut) page text.
    if (!(snap.tables.page_chunks ?? []).length) {
      const pages = await tx<{ id: string; text: string | null }[]>`select id, text from pages where text is not null`;
      const chunks = pages.flatMap((p) =>
        chunkText(p.text!).map((c) => ({ page_id: p.id, idx: c.idx, text: c.text, start_offset: c.start, end_offset: c.end })),
      );
      for (let i = 0; i < chunks.length; i += BATCH)
        await tx.unsafe(
          `insert into page_chunks (page_id, idx, text, start_offset, end_offset) select page_id, idx, text, start_offset, end_offset from json_populate_recordset(null::page_chunks, $1::text::json)`,
          [JSON.stringify(chunks.slice(i, i + BATCH))],
        );
      counts.page_chunks = chunks.length;
    }
  });
  return counts;
}
