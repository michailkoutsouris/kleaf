// The delete guard on a business file: the SQLite counterpart of
// analyzeDeleteInTransaction / guardDeleteInTransaction in ../lib/deleteGuard.ts.
// It keeps that file's fixed allow-list (DELETE_GUARDS): every table, column and
// WHERE fragment comes from it, and only the entity's publicId and the
// organization are bound as values. With one writer there is nothing to lock,
// so FOR UPDATE is dropped.
import { sql } from "drizzle-orm";

import {
  DELETE_GUARDS,
  deleteBlockerMessage,
  guardWhereSql,
  manualBlockerMessage,
  type DeleteAnalysis,
  type DeleteBlocker,
} from "../lib/deleteGuard";
import { RpcError } from "../lib/rpc-error";
import type { LocalDb } from "./database";

const identifier = (name: string) => sql.raw(`"${name}"`);

/**
 * Whether the business file has this table yet. A table whose module is not
 * ported has no rows, so its rules count nothing (as in ./reverse.ts).
 */
export const hasTable = (db: LocalDb, table: string) =>
  db.get(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ${table}`) !== undefined;

/** Which dependents block deleting this entity, classified cascade or manual. No writes. */
export function analyzeDelete(db: LocalDb, orgId: string, entityType: string, publicId: string): DeleteAnalysis {
  const guard = DELETE_GUARDS[entityType];
  const blockers: DeleteBlocker[] = [];
  if (guard?.selfBlocker && hasTable(db, guard.table)) {
    const entity = db.get<Record<string, unknown>>(sql`
      SELECT ${identifier(guard.selfBlocker.column)} AS value FROM ${identifier(guard.table)}
      WHERE organization_id = ${orgId} AND public_id = ${publicId} LIMIT 1`);
    if (entity && entity.value != null) {
      blockers.push({ key: guard.selfBlocker.key, label: guard.selfBlocker.label, kind: "manual", count: 1 });
    }
  }
  for (const rule of guard?.blockers ?? []) {
    if (!hasTable(db, rule.table)) continue;
    const row = db.get<{ n: number }>(sql`
      SELECT count(*) AS n FROM ${identifier(rule.table)} WHERE ${guardWhereSql(rule.where, publicId, orgId)}`);
    const count = Number(row?.n ?? 0);
    if (count > 0) blockers.push({ key: rule.key, label: rule.label, kind: rule.kind, count });
  }
  const cascadeable = blockers.filter((b) => b.kind === "cascade");
  const manual = blockers.filter((b) => b.kind === "manual");
  return {
    entityType,
    publicId,
    blockers,
    cascadeable,
    manual,
    canDelete: blockers.length === 0,
    canCascade: cascadeable.length > 0 && manual.length === 0,
  };
}

const blocked = (message: string, analysis: DeleteAnalysis) =>
  new RpcError({ status: 409, code: "DELETE_BLOCKED", message, details: { ...analysis } });

/**
 * Runs on the delete's write transaction, before the entity is removed. Without
 * `cascade` any dependent refuses the delete; with it, manual dependents still
 * refuse and cascade dependents are soft-deleted or unlinked. A refusal is a
 * 409 DELETE_BLOCKED whose details are the DeleteAnalysis the dialog renders.
 */
export function guardDelete(
  tx: LocalDb,
  orgId: string,
  entityType: string,
  publicId: string,
  cascade: boolean,
  actor: { userId?: string | null },
  now = Date.now(),
): DeleteAnalysis {
  const analysis = analyzeDelete(tx, orgId, entityType, publicId);
  if (!cascade) {
    if (!analysis.canDelete) throw blocked(deleteBlockerMessage(analysis), analysis);
    return analysis;
  }
  if (analysis.manual.length > 0) throw blocked(manualBlockerMessage(analysis), analysis);
  if (analysis.cascadeable.length === 0) return analysis;

  const userId = actor.userId ?? null;
  for (const rule of DELETE_GUARDS[entityType].blockers) {
    if (!rule.cascade || !hasTable(tx, rule.table)) continue;
    const where = guardWhereSql(rule.where, publicId, orgId);
    const set =
      rule.cascade.op === "delete"
        ? sql`deleted_at = ${now}, deleted_by_user_id = ${userId}`
        : sql.join(rule.cascade.columns.map((column) => sql`${identifier(column)} = NULL`), sql.raw(", "));
    tx.run(sql`
      UPDATE ${identifier(rule.table)}
      SET ${set}, version = COALESCE(version, 1) + 1, updated_at = ${now}, updated_by_user_id = ${userId}
      WHERE ${where}`);
  }
  return analysis;
}
