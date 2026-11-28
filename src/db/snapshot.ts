import type { Sql, TransactionSql } from "postgres";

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

export async function exportSnapshot(sql: Sql, migration: string | null): Promise<Snapshot> {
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
  return { version: 1, exportedAt: new Date().toISOString(), migration, tables };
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
  });
  return counts;
}
