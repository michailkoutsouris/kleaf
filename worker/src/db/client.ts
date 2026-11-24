import { neon } from "@neondatabase/serverless";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzleWs } from "drizzle-orm/neon-serverless";
import type { Env } from "../types";
import * as schema from "./schema";

export type Db = ReturnType<typeof getDb>;
export type Sql = ReturnType<typeof getSql>;

// Business queries use the Neon HTTP driver: each statement is an atomic,
// strongly-consistent HTTP request with no connection lifecycle to manage —
// the right fit for short-lived Worker invocations (avoids pool-close races).
export function getSql(env: Env) {
  return neon(env.DATABASE_URL);
}

export function getDb(env: Env) {
  return drizzle(getSql(env), { schema, casing: "snake_case" });
}

// Better Auth needs a node-postgres-style pool (WebSocket). Created per request
// and closed via waitUntil in index.ts. Only used by Better Auth + the raw
// session/org membership reads.
export function createPool(env: Env): Pool {
  return new Pool({ connectionString: env.DATABASE_URL });
}

// Run `fn` inside a real BEGIN/COMMIT transaction over the per-request
// WebSocket Pool. The HTTP driver (getDb) auto-commits every statement, so any
// mutation touching multiple rows that must move together (sale + items +
// stock movements, PO receive + stock, RO completion) goes through this — a
// mid-sequence failure rolls everything back instead of leaving partial state.
//
// The tx is handed out as `Db`: the neon-serverless transaction exposes the
// exact same drizzle query API over the same schema/casing; only the execution
// session differs, and that is the point.
export async function withTxDb<T>(
  pool: Pool,
  fn: (tx: Db) => Promise<T>,
): Promise<T> {
  const db = drizzleWs(pool, { schema, casing: "snake_case" });
  return db.transaction(async (tx) => fn(tx as unknown as Db));
}
