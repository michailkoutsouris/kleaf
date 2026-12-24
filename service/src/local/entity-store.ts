// The generic entity store under every module's handlers: a record by its
// public id, a version-checked update and a soft delete, each with one rule
// for every kind of record (AGENTS.md, "Local service", "Records"):
//
// - A record is found by its public id; a malformed id finds nothing.
// - A record a call names that never existed is 404 RECORD_NOT_FOUND,
//   "<record kind> not found" (recordNotFound, the name from ENTITY_TYPES).
// - A call that changes a record it names (an upsert of one that exists, a
//   status change or other action on one, a settings save) must send
//   `expectedVersion`, the version it read: none, another version, or a
//   record deleted meanwhile is VERSION_CONFLICT (409) with the record's
//   current version, so the caller can retry at it. Creates, deletes and
//   calls that only read a record check its version when one is sent.
// - Changing a deleted record is that same conflict ("deleted by another
//   change"); only History undo brings one back.
// - Deleting a deleted record changes nothing and succeeds, so a repeated
//   delete answers like the first.
import { ENTITY_TYPES, isEntityType, type EntityType } from "../../../src/shared/entity-types";
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import { descriptorFor, ownedBy } from "./activity";
import { HttpError, RpcError } from "../lib/rpc-error";
import { safeNormalizePublicId } from "../lib/publicIds";
import type { LocalSession } from "../routes/types";
import { logEntityActivity } from "./activity";
import type { LocalDb } from "./database";
import { guardDelete } from "./deleteGuard";
import { NEXT_VERSION } from "./mutations";
import { replaceFile, type FileUpload } from "./files";

/** A table whose rows are records: a public id, a version, an update stamp and soft delete. */
export type EntityTable = SQLiteTable & {
  publicId: SQLiteColumn;
  version: SQLiteColumn;
  updatedAt: SQLiteColumn;
  deletedAt: SQLiteColumn;
};
type Row<T extends EntityTable> = T["$inferSelect"] & { publicId: string; version: number; deletedAt: number | null };

/** A row as a read returns it: its public id is its id. */
export const withId = <T extends { publicId: string }>(row: T) => ({ ...row, id: row.publicId });

/** The record with this public id, deleted or not; null for none or a malformed id. */
export async function findByPublicId<T extends EntityTable>(db: LocalDb, table: T, id: unknown): Promise<Row<T> | null> {
  const publicId = safeNormalizePublicId(id);
  if (!publicId) return null;
  const [row] = await db.select().from(table as SQLiteTable).where(eq(table.publicId, publicId)).limit(1);
  return (row as Row<T> | undefined) ?? null;
}

/** The line ids a call sends, without the lines that have none; a line sent twice is refused. */
export function lineIdsOnce(ids: ReadonlyArray<string | null | undefined>): string[] {
  const once = new Set<string>();
  for (const id of ids) {
    if (!id) continue;
    const line = safeNormalizePublicId(id) ?? id;
    if (once.has(line)) throw new HttpError(400, "Line {{line}} appears more than once", { line });
    once.add(line);
  }
  return [...once];
}

/** Refuses lines saved on the record `ownerId` when one is sent twice or is another record's: `owner` is the line table's column that names its record. */
export async function assertOwnLines<T extends EntityTable>(db: LocalDb, table: T, owner: SQLiteColumn, ownerId: string, ids: ReadonlyArray<string | null | undefined>) {
  const sent = lineIdsOnce(ids);
  if (!sent.length) return;
  const stored = await db.select({ line: table.publicId, owner }).from(table as SQLiteTable).where(inArray(table.publicId, sent));
  const foreign = stored.find((row) => row.owner !== ownerId);
  if (foreign) throw new HttpError(409, "Line {{line}} belongs to another record", { line: String(foreign.line) });
}

/** The live (not deleted) record with this public id, or null. */
export async function findLive<T extends EntityTable>(db: LocalDb, table: T, id: unknown): Promise<Row<T> | null> {
  const row = await findByPublicId(db, table, id);
  return row && row.deletedAt == null ? row : null;
}

/**
 * A record the call is about to change: 404 when it never existed, the
 * deleted-meanwhile conflict when it is deleted, and VERSION_CONFLICT when the
 * caller sent no `expectedVersion` or a stale one.
 */
export async function requireRecord<T extends EntityTable>(
  db: LocalDb,
  table: T,
  id: unknown,
  kind: RecordKind,
  expectedVersion?: number,
): Promise<Row<T>> {
  const row = await findByPublicId(db, table, id);
  if (!row) throw recordNotFound(kind);
  if (row.deletedAt != null || expectedVersion == null || expectedVersion !== row.version) {
    throw versionConflict(row, expectedVersion);
  }
  return row;
}

/**
 * A customer's or supplier's new avatar (or none): the new file and the
 * superseded one's removal commit with the record's row, and History lists
 * the change as one that cannot be undone. Returns the row.
 */
export async function replaceAvatar<T extends EntityTable & { avatarKey: SQLiteColumn }>(
  ctx: HistoryCtx,
  table: T,
  id: unknown,
  kind: RecordKind & EntityType,
  expectedVersion: number | undefined,
  file: FileUpload | null,
): Promise<Row<T>> {
  const existing = await requireRecord(ctx.db, table, id, kind, expectedVersion);
  const avatarKey = await replaceFile(ctx.db, (existing as unknown as { avatarKey: string | null }).avatarKey, file);
  const updated = await updateVersioned(ctx.db, table, existing, expectedVersion, { avatarKey } as Partial<T["$inferInsert"]>);
  // Listed in History, never undone: the replaced file is deleted with the change.
  await logEntityActivity(ctx, { action: "update", entityType: kind, before: existing, after: updated, reversible: false });
  return updated;
}

/**
 * Refuses a call that read another version of `row` than the one it holds
 * now, for a call that changes nothing on it (a write that does goes through
 * `updateVersioned`, which checks the same).
 */
export function assertVersion(row: { publicId: string; version: number; deletedAt: number | null }, expectedVersion: number | undefined) {
  if (expectedVersion != null && expectedVersion !== row.version) throw versionConflict(row, expectedVersion);
}

type Versioned = { publicId?: string; version: number; deletedAt?: number | null };

/** The conflict a write gets when the record it read changed, is deleted, or gone. */
export const versionConflict = (row: Versioned | null, expectedVersion?: number) =>
  new RpcError({
    status: 409,
    code: "VERSION_CONFLICT",
    message:
      row?.deletedAt != null
        ? "The record was deleted by another change."
        : row && expectedVersion == null
          ? "Changing a record takes the version it was read at (expectedVersion)."
          : "The record changed since it was loaded.",
    details: { expectedVersion: expectedVersion ?? null, currentVersion: row?.version ?? null, current: row ? currentSummary(row) : null },
  });

/** Records a call can name that History does not log, by the name a refusal gives them. */
const UNLOGGED_RECORDS = {
  saved_report: "Report",
  agent_grant: "Agent grant",
  file: "File",
  purchase_order_item: "Order line",
  catalog_template: "Template",
} as const;

/** A kind of record: a History entity type, or one History does not log. */
export type RecordKind = EntityType | keyof typeof UNLOGGED_RECORDS;

const recordName = (kind: RecordKind): string => (isEntityType(kind) ? ENTITY_TYPES[kind].label : UNLOGGED_RECORDS[kind]);

/**
 * A record a call names that is not there: 404 RECORD_NOT_FOUND, "<kind's
 * name> not found", the id it named in `details` when there is one. Every
 * handler's missing-record check throws it (a record deleted meanwhile, when
 * the call changes it, is a VERSION_CONFLICT instead: requireRecord).
 */
export const recordNotFound = (kind: RecordKind, id?: unknown) =>
  new RpcError({
    status: 404,
    code: "RECORD_NOT_FOUND",
    message: "{{record}} not found",
    params: { record: recordName(kind) },
    ...(id != null ? { details: { id: String(id) } } : {}),
  });

/** What a conflict shows of the current record. */
const currentSummary = (row: Versioned) => ({
  publicId: row.publicId ?? null,
  version: row.version,
  deletedAt: row.deletedAt ?? null,
});

/**
 * Updates a live record if it is still at `expectedVersion` (or the version
 * `row` was read at), bumping its version and update stamp, and returns it as
 * saved. `where` narrows the update further (a status the change requires).
 */
export async function updateVersioned<T extends EntityTable>(
  tx: LocalDb,
  table: T,
  row: Row<T>,
  expectedVersion: number | undefined,
  set: Partial<T["$inferInsert"]>,
  where?: SQL,
): Promise<Row<T>> {
  const version = expectedVersion ?? row.version;
  const updated = await tx
    .update(table)
    .set({ ...set, updatedAt: Date.now(), version: NEXT_VERSION } as never)
    .where(and(eq(table.publicId, row.publicId), eq(table.version, version), isNull(table.deletedAt), where))
    .returning();
  if (updated[0]) return updated[0] as unknown as Row<T>;
  throw versionConflict(await findByPublicId(tx, table, row.publicId), version);
}

/**
 * Orders a document's lines as the person entered them: rows are read in the order they were
 * written. Public ids are random, and lines saved together share their createdAt.
 */
export const asEntered = sql`rowid`;

/** A table with one row per business file (settings, the business profile): no public id, never deleted. */
export type SingletonTable = SQLiteTable & { id: SQLiteColumn; version: SQLiteColumn; updatedAt: SQLiteColumn };

/** Updates the one row of a singleton table if the caller read it at `expectedVersion`, which it must send. */
export async function updateSingleton<T extends SingletonTable>(
  tx: LocalDb,
  table: T,
  row: { id: unknown; version: number },
  expectedVersion: number | undefined,
  set: Partial<T["$inferInsert"]>,
): Promise<T["$inferSelect"]> {
  if (expectedVersion == null) throw versionConflict(row, expectedVersion);
  const version = expectedVersion;
  const updated = await tx
    .update(table)
    .set({ ...set, updatedAt: Date.now(), version: NEXT_VERSION } as never)
    .where(and(eq(table.id, row.id), eq(table.version, version)))
    .returning();
  if (updated[0]) return updated[0] as T["$inferSelect"];
  const [current] = await tx.select().from(table as SQLiteTable).where(eq(table.id, row.id)).limit(1);
  throw versionConflict((current as Versioned | undefined) ?? null, version);
}

/** The call a store write logs its History entry for: its transaction, session and arguments. */
export type HistoryCtx = { db: LocalDb; session: LocalSession; args: Record<string, any> };

/**
 * Soft-deletes the record with public id `id` and logs it to History as
 * `entityType`: recordNotFound when it never existed, no change when
 * it is already deleted (`deleted` false), else the entity's delete guard
 * (its `deleteBlockers` in ENTITY_REGISTRY; `args.cascade` resolves what can be), a version-checked
 * delete and the delete of the children it owns (cascadeRefs), all at one
 * `deletedAt`, which History undo brings them back by.
 * Returns the record as it was before.
 */
export async function softDelete<T extends EntityTable>(
  ctx: HistoryCtx,
  table: T,
  options: {
    id: unknown;
    expectedVersion: number | undefined;
    /** What History keeps of the record when its row is not all of it (a sale with its lines); the row otherwise. */
    before?: unknown;
  } & (
    | { entityType: EntityType }
    /** A record outside History (a saved report) has no guard or children either; `kind` names it in a refusal. */
    | { entityType: null; kind: RecordKind }
  ),
): Promise<{ row: Row<T>; deleted: boolean }> {
  const { id, expectedVersion, entityType, before } = options;
  const row = await findByPublicId(ctx.db, table, id);
  if (!row) throw recordNotFound(entityType ?? options.kind);
  if (row.deletedAt != null) return { row, deleted: false };
  // Cascaded dependents share the record's deletedAt: undoing the delete brings them back by it.
  const now = Date.now();
  const unlinked = entityType && descriptorFor(entityType)?.deleteBlockers ? guardDelete(ctx.db, entityType, row.publicId, ctx.args.cascade === true, now) : [];
  await updateVersioned(ctx.db, table, row, expectedVersion, { deletedAt: now } as Partial<T["$inferInsert"]>);
  if (entityType) deleteOwnedChildren(ctx.db, entityType, row.publicId, now);
  if (entityType) await logEntityActivity(ctx, { action: "delete", entityType, before: { ...(before ?? row), ...(unlinked.length ? { unlinked } : {}) }, after: null });
  return { row, deleted: true };
}

/**
 * Soft-deletes the children `entityType` owns (its History cascadeRefs) at
 * `now`, each with a version bump and update stamp, so History undo brings
 * them back by that deletedAt. The undo-only ones (the check-in register)
 * go only when History undoes the record's creation (`includeUndoOnly`).
 */
export function deleteOwnedChildren(
  db: LocalDb,
  entityType: EntityType,
  publicId: string,
  now: number,
  options: { includeUndoOnly?: boolean } = {},
) {
  for (const child of descriptorFor(entityType)?.cascadeRefs ?? []) {
    if (child.undoOnly && !options.includeUndoOnly) continue;
    db.run(sql`
      UPDATE ${sql.identifier(child.table)}
      SET deleted_at = ${now}, version = ${NEXT_VERSION}, updated_at = ${now}
      WHERE ${ownedBy(child, publicId)} AND deleted_at IS NULL`);
  }
}

/**
 * The record an upsert changes, or null when it creates one (under the id
 * the caller proposed, if any). A deleted record is the deleted-meanwhile
 * conflict, and so is a create that carries `expectedVersion` (the caller
 * read a version of a record that is not there) and a change that carries
 * none (a repeated create with a fresh mutation id gets it too).
 */
export async function findForUpsert<T extends EntityTable>(
  tx: LocalDb,
  table: T,
  id: unknown,
  expectedVersion: number | undefined,
): Promise<Row<T> | null> {
  const row = await findByPublicId(tx, table, id);
  if (row ? row.deletedAt != null || expectedVersion == null : expectedVersion != null) throw versionConflict(row, expectedVersion);
  return row;
}
