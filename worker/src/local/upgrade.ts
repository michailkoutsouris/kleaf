// Upgrading a business file to this build's schema (spec stories 19, 141, 142).
//
// A business file records its schema version as the rows of
// `__drizzle_migrations`, one per applied migration of worker/drizzle-local:
// the table Drizzle's migrator kept before this runner, so every business file
// already carries it. The chain only ever grows at the end, so the row count
// is the version, and a file with more rows than this build's chain was
// written by a newer version.
import type Database from "better-sqlite3";
import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";

import { RpcError } from "../lib/rpc-error";

export type Migrations = MigrationMeta[];

export const readMigrations = (folder: string): Migrations => readMigrationFiles({ migrationsFolder: folder });

const RECORD = "__drizzle_migrations";

/** How many migrations the business file has applied. */
export function schemaVersion(raw: Database.Database): number {
  const recorded = raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(RECORD);
  return recorded ? (raw.prepare(`SELECT count(*) FROM ${RECORD}`).pluck().get() as number) : 0;
}

/** The one message for a business file (or its key envelope) from a newer version. */
export const TOO_NEW_MESSAGE = "This business file was made by a newer version of LM Korvin. Update LM Korvin to open it.";

/** A business file whose database or key envelope can't be read: its backup is the way back. */
export const businessFileDamaged = (cause?: unknown) =>
  new RpcError({
    status: 422,
    code: "BUSINESS_FILE_DAMAGED",
    message: "This business file is damaged and can't be opened. Restore your latest backup of it to keep working.",
    cause,
  });

/**
 * Returns the business file's schema version, writing nothing. Refuses one
 * from a newer version, and one that fails SQLite's quick check (every page
 * is read, so the page checksums catch damage).
 */
export function checkBusinessFile(raw: Database.Database, migrations: Migrations): number {
  let from: number;
  try {
    from = schemaVersion(raw);
    if (from <= migrations.length) {
      const result = raw.pragma("quick_check", { simple: true });
      if (result !== "ok") throw new Error(`The quick check failed: ${result}`);
    }
  } catch (cause) {
    throw businessFileDamaged(cause);
  }
  if (from > migrations.length) {
    throw new RpcError({
      status: 422,
      code: "BUSINESS_FILE_TOO_NEW",
      message: TOO_NEW_MESSAGE,
      details: { schemaVersion: from, appSchemaVersion: migrations.length },
    });
  }
  return from;
}

/**
 * Brings the checked business file from schema version `from` to this
 * chain's. The pending migrations run in order, then the foreign-key and
 * integrity checks, all in one write transaction, so a failure part-way
 * leaves the file exactly as it was. Foreign keys are off meanwhile, as
 * SQLite's schema-change procedure requires: a migration that rebuilds a
 * table would otherwise cascade its DROP into the records pointing at it.
 */
export function upgrade(raw: Database.Database, migrations: Migrations, from = checkBusinessFile(raw, migrations)) {
  if (from === migrations.length) return;
  const details = { schemaVersion: from, appSchemaVersion: migrations.length };
  raw.pragma("foreign_keys = OFF"); // a no-op inside a transaction, so before BEGIN
  try {
    raw.exec("BEGIN IMMEDIATE");
    // Drizzle's own definition, so earlier versions keep reading the record.
    raw.exec(`CREATE TABLE IF NOT EXISTS ${RECORD} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`);
    const record = raw.prepare(`INSERT INTO ${RECORD} ("hash", "created_at") VALUES (?, ?)`);
    for (const migration of migrations.slice(from)) {
      for (const statement of migration.sql) raw.exec(statement);
      record.run(migration.hash, migration.folderMillis);
    }
    const violations = raw.pragma("foreign_key_check") as unknown[];
    if (violations.length) throw new Error(`${violations.length} foreign-key violations: ${JSON.stringify(violations.slice(0, 5))}`);
    const integrity = raw.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(`The integrity check failed: ${integrity}`);
    raw.exec("COMMIT");
  } catch (cause) {
    if (raw.inTransaction) raw.exec("ROLLBACK");
    throw new RpcError({
      status: 500,
      code: "BUSINESS_FILE_UPGRADE_FAILED",
      message:
        "This business file could not be upgraded to this version of LM Korvin. Nothing in it was changed, and the version you used before still opens it. Please report this problem.",
      details,
      cause,
    });
  } finally {
    raw.pragma("foreign_keys = ON");
  }
}
