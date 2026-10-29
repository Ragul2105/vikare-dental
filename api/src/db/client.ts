import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = ReturnType<typeof createDb>["db"];

// One short-lived connection per request. That suits Workers (no pool survives
// between requests) and Neon's pooled connection string. `prepare: false` keeps
// it compatible with PgBouncer-style poolers.
export function createDb(url: string) {
  const client = postgres(url, {
    max: 1,
    prepare: false,
    fetch_types: false,
    idle_timeout: 5,
    connect_timeout: 10,
    onnotice: () => {},
  });
  const db = drizzle(client, { schema });
  return { db, close: () => client.end({ timeout: 2 }) };
}

export { schema };
