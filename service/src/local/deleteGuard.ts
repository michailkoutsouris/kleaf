// The delete guard on a business file: before deleting an entity, report the
// dependent rows that block the delete, classified as:
//   - "cascade": safe OPERATIONAL dependents that can be auto-resolved with the
//     delete (open purchase orders, appointments, link rows, supplier/category
//     references) — either soft-deleted or unlinked.
//   - "manual": FINANCIAL / HISTORICAL dependents that must NOT be auto-deleted
//     (linked sales, stock-impact history, active rentals) — the user resolves
//     these first.
//
// Each entity's rules are its `deleteBlockers` in ENTITY_REGISTRY (./activity.ts),
// matched by the entity's publicId: every table, column and WHERE fragment comes
// from that fixed allow-list, and only the publicId is bound as a value. With one
// writer there is nothing to lock.
import { sql, type SQL } from "drizzle-orm";

import { descriptorFor, ENTITY_REGISTRY, ownedBy, type BlockerKind } from "./activity";
import { settleCheckIn } from "./checkIns";
import { RpcError } from "../lib/rpc-error";
import type { LocalDb } from "./database";
import { NEXT_VERSION } from "./mutations";

interface DeleteBlocker {
  key: string;
  label: string;
  kind: BlockerKind;
  count: number;
}

export interface DeleteAnalysis {
  entityType: string;
  publicId: string;
  blockers: DeleteBlocker[];
  cascadeable: DeleteBlocker[]; // kind === "cascade" with count > 0
  manual: DeleteBlocker[]; // kind === "manual" with count > 0
  canDelete: boolean; // no blockers at all
  canCascade: boolean; // has cascadeable blockers AND no manual blockers
}

export function guardWhereSql(where: string, publicId: string): SQL {
  const chunks = where.split(/(\$1)/g).filter(Boolean).map((chunk) =>
    chunk === "$1" ? sql`${publicId}` : sql.raw(chunk),
  );
  return sql.join(chunks, sql.raw(""));
}

// "2 appointments, 1 vehicle". Labels are sentence-case translation keys, so mid-sentence they start lowercase.
const countedLabels = (rows: { count: number; label: string }[]) =>
  rows.map((b) => `${b.count} ${b.label.charAt(0).toLowerCase()}${b.label.slice(1)}${b.count === 1 || b.label.endsWith("s") ? "" : "s"}`).join(", ");

/** Human 409 message for a blocked delete (fallback; the client renders the
 *  structured analysis in a dialog). */
function deleteBlockerMessage(a: DeleteAnalysis): string {
  return `Cannot delete — still referenced by ${countedLabels(a.blockers)}`;
}

/** 409 message for a cascade delete refused by MANUAL blockers. */
function manualBlockerMessage(a: DeleteAnalysis): string {
  return `Resolve these first: ${countedLabels(a.manual)}`;
}

/** Which dependents block deleting this entity, classified cascade or manual. No writes. */
export function analyzeDelete(db: LocalDb, entityType: string, publicId: string): DeleteAnalysis {
  const blockers: DeleteBlocker[] = [];
  for (const rule of descriptorFor(entityType)?.deleteBlockers ?? []) {
    const row = db.get<{ n: number }>(sql`
      SELECT count(*) AS n FROM ${sql.identifier(rule.table)} WHERE ${guardWhereSql(rule.where, publicId)}`);
    const count = row?.n ?? 0;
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
  new RpcError({ status: 409, code: "DELETE_BLOCKED", message, details: analysis });

/**
 * Runs on the delete's write transaction, before the entity is removed. Without
 * `cascade` any dependent refuses the delete; with it, manual dependents still
 * refuse and cascade dependents are soft-deleted or unlinked. A refusal is a
 * 409 DELETE_BLOCKED whose details are the DeleteAnalysis the dialog renders.
 * Returns what it unlinked, which the delete's History entry keeps.
 */
export function guardDelete(
  tx: LocalDb,
  entityType: string,
  publicId: string,
  cascade: boolean,
  now = Date.now(),
): Unlinked[] {
  const analysis = analyzeDelete(tx, entityType, publicId);
  const unlinked: Unlinked[] = [];
  if (!cascade) {
    if (!analysis.canDelete) throw blocked(deleteBlockerMessage(analysis), analysis);
    return unlinked;
  }
  if (analysis.manual.length > 0) throw blocked(manualBlockerMessage(analysis), analysis);
  if (analysis.cascadeable.length === 0) return unlinked;
  for (const rule of descriptorFor(entityType)?.deleteBlockers ?? []) {
    if (!rule.cascade) continue;
    const where = guardWhereSql(rule.where, publicId);
    const childDesc =
      rule.cascade.op === "delete"
        ? Object.values(ENTITY_REGISTRY).find((d) => d.table === rule.table)
        : undefined;
    const cascadedIds =
      childDesc && (childDesc.cascadeRefs.length > 0 || childDesc.type === "repair_order")
        ? tx
            .all<{ public_id: string }>(
              sql`SELECT public_id FROM ${sql.identifier(rule.table)} WHERE ${where}`,
            )
            .map((r) => r.public_id)
        : [];
    if (rule.cascade.op === "unlink") {
      for (const column of rule.cascade.columns) {
        const ids = tx.all<{ public_id: string }>(sql`SELECT public_id FROM ${sql.identifier(rule.table)} WHERE ${where} AND ${sql.identifier(column)} = ${publicId}`).map((r) => r.public_id);
        if (ids.length) unlinked.push({ table: rule.table, column, ids });
      }
    }
    const set =
      rule.cascade.op === "delete"
        ? sql`deleted_at = ${now}`
        : sql.join(rule.cascade.columns.map((column) => sql`${sql.identifier(column)} = NULL`), sql.raw(", "));
    tx.run(sql`
      UPDATE ${sql.identifier(rule.table)}
      SET ${set}, version = ${NEXT_VERSION}, updated_at = ${now}
      WHERE ${where}`);
    for (const cascadedId of cascadedIds) {
      for (const ref of childDesc!.cascadeRefs) {
        if (ref.undoOnly) continue;
        tx.run(sql`
          UPDATE ${sql.identifier(ref.table)}
          SET deleted_at = ${now}, version = ${NEXT_VERSION}, updated_at = ${now}
          WHERE ${ownedBy(ref, cascadedId)} AND deleted_at IS NULL`);
      }
      if (childDesc!.type === "repair_order") {
        settleCheckIn(tx, { relatedEntityType: "repair_order", relatedId: cascadedId }, false);
      }
    }
  }
  return unlinked;
}

/** Links a delete cut: the records of `table` whose `column` named the deleted one. Undoing the delete ties them again (`relink`). */
export type Unlinked = { table: string; column: string; ids: string[] };

/** Ties the records a delete unlinked to the restored one again, but for those deleted or linked to another since. */
export function relink(tx: LocalDb, publicId: string, unlinked: readonly Unlinked[], now: number) {
  for (const { table, column, ids } of unlinked) {
    tx.run(sql`
      UPDATE ${sql.identifier(table)} SET ${sql.identifier(column)} = ${publicId}, version = ${NEXT_VERSION}, updated_at = ${now}
      WHERE public_id IN (SELECT value FROM json_each(${JSON.stringify(ids)})) AND ${sql.identifier(column)} IS NULL AND deleted_at IS NULL`);
  }
}
