// Connections to a business file's encrypted SQLite database, and the async
// write-transaction wrapper the mutation executor runs on.
//
// "better-sqlite3" is a package alias for better-sqlite3-multiple-ciphers
// (service/package.json), which bundles SQLite3 Multiple Ciphers; Drizzle's
// better-sqlite3 driver imports it by that name.
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";

import { RpcError } from "../lib/rpc-error";
import { dateInTimeZone } from "../../../src/shared/business-dates";
import * as schema from "./schema";
import { businessFileDamaged } from "./upgrade";

export type LocalDb = BetterSQLite3Database<typeof schema>;
export type Connection = { raw: Database.Database; db: LocalDb };

/**
 * What a handler's `pool` gives it: a write transaction. Reads get one that
 * refuses, so only calls the catalogue classifies as writes can write.
 * `operation` is the RPC the writes belong to: its idempotency receipts are
 * kept under that name, so no handler retypes it.
 */
export type LocalPool = {
  operation?: string;
  transaction<T>(work: (tx: LocalDb) => Promise<T>): Promise<T>;
};

const HEX = "0123456789abcdef";

/** The raw-key literal x'<hex>' as bytes, so no immutable string holds the key. */
function rawKeyLiteral(dataKey: Uint8Array) {
  const literal = Buffer.alloc(dataKey.length * 2 + 3);
  literal.write("x'");
  dataKey.forEach((byte, i) => {
    literal[2 + i * 2] = HEX.charCodeAt(byte >> 4);
    literal[3 + i * 2] = HEX.charCodeAt(byte & 15);
  });
  literal.write("'", literal.length - 1);
  return literal;
}

/**
 * Opens `file` with the raw data key in the SQLCipher v4 format, with WAL
 * journaling, full synchronous commits, memory-only temporary storage and
 * foreign-key enforcement. A read connection also refuses every write.
 */
export function openConnection(file: string, dataKey: Uint8Array, options: { readOnly?: boolean } = {}): Connection {
  const raw = new Database(file);
  const literal = rawKeyLiteral(dataKey);
  try {
    raw.pragma("cipher = 'sqlcipher'");
    raw.pragma("legacy = 4");
    raw.key(literal);
    // PRAGMA key accepts any key; a wrong one only fails on the first read.
    raw.prepare("SELECT count(*) FROM sqlite_master").get();
    raw.pragma("journal_mode = WAL");
    raw.pragma("synchronous = FULL");
    raw.pragma("temp_store = MEMORY");
    raw.pragma("foreign_keys = ON");
    if (options.readOnly) raw.pragma("query_only = ON");
    // SQLite knows no time zone but the process's: an epoch-ms moment's calendar date in an IANA zone.
    raw.function("business_date", (ms: unknown, zone: unknown) =>
      ms == null ? null : dateInTimeZone(String(zone), Number(ms)),
    );
  } catch (error) {
    raw.close();
    throw businessFileDamaged(error);
  } finally {
    literal.fill(0);
  }
  return { raw, db: drizzle(raw, { schema, casing: "snake_case" }) };
}

/** The settings a connection actually runs with, read back from SQLite. */
export function connectionSettings({ raw }: Connection) {
  const pragma = (name: string) => raw.pragma(name, { simple: true });
  return {
    journalMode: pragma("journal_mode"),
    synchronous: pragma("synchronous"),
    tempStore: pragma("temp_store"),
    foreignKeys: pragma("foreign_keys"),
    queryOnly: pragma("query_only"),
    cipher: pragma("cipher"),
    legacy: pragma("legacy"),
    pageSize: pragma("legacy_page_size"),
    hmacAlgorithm: pragma("hmac_algorithm"),
    kdfAlgorithm: pragma("kdf_algorithm"),
    sqlite3mcVersion: raw.prepare("SELECT sqlite3mc_version()").pluck().get() as string,
  };
}

// ── one writer at a time ────────────────────────────────────────────────────

let tail: Promise<unknown> = Promise.resolve();

/** Runs `work` once every earlier caller has finished: a process-wide mutex. */
export function exclusive<T>(work: () => T | Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

/**
 * Drizzle's SQLite transactions are synchronous, but handlers await inside
 * theirs. This holds the mutex, issues BEGIN IMMEDIATE on the connection, and
 * commits after the awaited body, or rolls everything back if it throws.
 */
export function withWriteTransaction<T>(conn: Connection, work: (tx: LocalDb) => Promise<T>): Promise<T> {
  return exclusive(async () => {
    conn.raw.exec("BEGIN IMMEDIATE");
    try {
      const result = await work(conn.db);
      conn.raw.exec("COMMIT");
      return result;
    } catch (error) {
      if (conn.raw.inTransaction) conn.raw.exec("ROLLBACK");
      throw error;
    }
  });
}

export function writePool(conn: Connection): LocalPool {
  return { transaction: (work) => withWriteTransaction(conn, work) };
}

export const readOnlyPool: LocalPool = {
  transaction: () =>
    Promise.reject(
      new RpcError({
        status: 500,
        code: "READ_CANNOT_WRITE",
        message: "A read cannot change records.",
      }),
    ),
};
