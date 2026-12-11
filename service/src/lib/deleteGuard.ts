// Delete-guard engine: before deleting an entity, report the dependent rows that
// block the delete (so the UI can inform instead of optimistic-delete-then-revert),
// classified as:
//   - "cascade": safe OPERATIONAL dependents that can be auto-resolved with the
//     delete (open purchase orders, appointments, link rows, supplier/category
//     references) — either soft-deleted or unlinked.
//   - "manual": FINANCIAL / HISTORICAL dependents that must NOT be auto-deleted
//     (linked sales, stock-impact history, active rentals) — the user resolves
//     these first.
//
// Each entity's rules are its `deleteBlockers` in ENTITY_REGISTRY (./activity.ts),
// matched by the entity's publicId. ../local/deleteGuard.ts runs them on the
// business file; table/column identifiers come from that fixed allow-list,
// never user input.
import { sql, type SQL } from "drizzle-orm";

import {
  APPOINTMENT_STATUSES,
  OPEN_PURCHASE_ORDER_STATUSES,
  PURCHASE_ORDER_STATUSES,
  REPAIR_ORDER_STATUSES,
  OPEN_RENTAL_STATUSES,
  OPEN_REPAIR_ORDER_STATUSES,
  UPCOMING_APPOINTMENT_STATUSES,
} from "../../../src/shared/vocabularies";

export type BlockerKind = "cascade" | "manual";
export type CascadeOp =
  | { op: "delete" }
  | { op: "unlink"; columns: string[] };

export interface BlockerRule {
  key: string;
  label: string;
  kind: BlockerKind;
  table: string;
  // WHERE fragment selecting the rows that BLOCK the delete. $1 = entity publicId.
  where: string;
  cascade?: CascadeOp;
}

// The status sets are the shared ones (src/shared/vocabularies.ts), written into the SQL as literals.
const inList = (values: readonly string[]) => `(${values.map((value) => `'${value}'`).join(",")})`;
// Open is "not done" here: a row with a status the app no longer knows still blocks, as before.
const notDone = (column: string, all: readonly string[], open: readonly string[]) =>
  `${column} NOT IN ${inList(all.filter((status) => !open.includes(status)))}`;
export const PO_OPEN = `${notDone("status", PURCHASE_ORDER_STATUSES.values, OPEN_PURCHASE_ORDER_STATUSES)} AND deleted_at IS NULL`;
export const RO_OPEN = notDone("status", REPAIR_ORDER_STATUSES.values, OPEN_REPAIR_ORDER_STATUSES);
export const APPOINTMENT_UPCOMING = notDone("status", APPOINTMENT_STATUSES.values, UPCOMING_APPOINTMENT_STATUSES);
export const RENTAL_OPEN = `agreement_status IN ${inList(OPEN_RENTAL_STATUSES)}`;


export interface DeleteBlocker {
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
  rows.map((b) => `${b.count} ${b.label.charAt(0).toLowerCase()}${b.label.slice(1)}${b.count === 1 ? "" : "s"}`).join(", ");

/** Human 409 message for a blocked delete (fallback; the client renders the
 *  structured analysis in a dialog). */
export function deleteBlockerMessage(a: DeleteAnalysis): string {
  return `Cannot delete — still referenced by ${countedLabels(a.blockers)}`;
}

/** 409 message for a cascade delete refused by MANUAL blockers. */
export function manualBlockerMessage(a: DeleteAnalysis): string {
  return `Resolve these first: ${countedLabels(a.manual)}`;
}
