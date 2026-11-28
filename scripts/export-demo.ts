import "./_env";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import postgres from "postgres";
import { exportSnapshot } from "@/db/snapshot";
import { env } from "@/env";

/**
 * Write the current database to demo/snapshot.json.gz, the demo data a fresh clone loads
 * with `npm run db:seed`. Keys live in .env, never in the database, so none are exported.
 */

const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: Array<{ tag: string }> };
const sql = postgres(env().DATABASE_URL, { max: 1, onnotice: () => {} });
try {
  const snap = await exportSnapshot(sql, journal.entries.at(-1)?.tag ?? null);
  const json = JSON.stringify(snap);
  mkdirSync("demo", { recursive: true });
  const gz = gzipSync(json, { level: 9 });
  writeFileSync("demo/snapshot.json.gz", gz);
  for (const [t, rows] of Object.entries(snap.tables)) if (rows.length) console.log(`${t.padEnd(16)} ${rows.length}`);
  console.log(`demo/snapshot.json.gz: ${(gz.length / 1024 / 1024).toFixed(1)} MB (${(json.length / 1024 / 1024).toFixed(1)} MB uncompressed)`);
} finally {
  await sql.end();
}
