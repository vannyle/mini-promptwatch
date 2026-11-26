import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/env";
import * as schema from "./schema";

type DB = ReturnType<typeof createDb>;

function createDb(url: string) {
  const client = postgres(url, { max: 10, prepare: false });
  return drizzle(client, { schema });
}

// Reuse one pool across hot reloads in development.
const g = globalThis as unknown as { __mpwDb?: DB };

export function db(): DB {
  if (!g.__mpwDb) g.__mpwDb = createDb(env().DATABASE_URL);
  return g.__mpwDb;
}

export { schema };
