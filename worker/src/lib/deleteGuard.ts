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
// Mirrors the server delete handlers' guard conditions exactly (matched by the
// entity's publicId, which every guard uses). Raw parametrized SQL over the Neon
// Pool; table/column identifiers are from this fixed allow-list, never user input.
import type { Pool, PoolClient } from "@neondatabase/serverless";
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { HttpError } from "../session";

export type BlockerKind = "cascade" | "manual";
export type CascadeOp =
  | { op: "delete" }
  | { op: "unlink"; columns: string[] };

export interface BlockerRule {
  key: string;
  label: string;
  kind: BlockerKind;
  table: string;
  // WHERE fragment selecting the rows that BLOCK the delete. $1 = entity publicId,
  // $2 = organizationId.
  where: string;
  cascade?: CascadeOp;
}

export interface EntityDeleteGuard {
  table: string; // the entity's own table
  // Optional self-blocker: a column on the entity row that, when set, blocks the
  // delete (e.g. an inventory-managed catalog item). Always "manual".
  selfBlocker?: { column: string; label: string; key: string };
  blockers: BlockerRule[];
}

// Status filters mirror the handlers verbatim.
const PO_OPEN = "status NOT IN ('cancelled','closed') AND deleted_at IS NULL";

export const DELETE_GUARDS: Record<string, EntityDeleteGuard> = {
  calendar_source: {
    table: "calendar_sources",
    blockers: [
      {
        key: "events",
        label: "calendar event",
        kind: "manual",
        table: "calendar_events",
        where: "organization_id = $2 AND calendar_id = $1 AND deleted_at IS NULL",
      },
    ],
  },

  inventory_supplier: {
    table: "inventory_suppliers",
    blockers: [
      {
        key: "items",
        label: "inventory item",
        kind: "cascade",
        table: "inventory_items",
        where: "organization_id = $2 AND primary_supplier_id = $1 AND deleted_at IS NULL",
        cascade: { op: "unlink", columns: ["primary_supplier_id"] },
      },
      {
        key: "product_links",
        label: "catalog product link",
        kind: "cascade",
        table: "product_service_suppliers",
        where: "organization_id = $2 AND supplier_id = $1 AND deleted_at IS NULL",
        cascade: { op: "delete" },
      },
      {
        key: "open_pos",
        label: "open purchase order",
        kind: "cascade",
        table: "purchase_orders",
        where: `organization_id = $2 AND supplier_id = $1 AND ${PO_OPEN}`,
        cascade: { op: "delete" },
      },
    ],
  },

  inventory_category: {
    table: "inventory_categories",
    blockers: [
      {
        key: "items",
        label: "inventory item",
        kind: "cascade",
        table: "inventory_items",
        where: "organization_id = $2 AND category_id = $1 AND deleted_at IS NULL",
        cascade: { op: "unlink", columns: ["category_id"] },
      },
    ],
  },

  inventory_item: {
    table: "inventory_items",
    blockers: [
      {
        key: "components",
        label: "product component link",
        kind: "cascade",
        table: "product_inventory_components",
        where: "organization_id = $2 AND inventory_item_id = $1 AND deleted_at IS NULL",
        cascade: { op: "delete" },
      },
      {
        key: "open_po_items",
        label: "open purchase order",
        kind: "cascade",
        table: "purchase_order_items",
        where: "inventory_item_id = $1 AND purchase_order_id IN (SELECT public_id FROM purchase_orders WHERE organization_id = $2 AND status NOT IN ('cancelled','closed') AND deleted_at IS NULL)",
        cascade: { op: "delete" },
      },
      {
        key: "catalog_link",
        label: "linked catalog product",
        kind: "cascade",
        table: "products_services",
        where: "organization_id = $2 AND linked_inventory_item_id = $1 AND deleted_at IS NULL",
        cascade: { op: "unlink", columns: ["linked_inventory_item_id"] },
      },
      {
        key: "serials",
        label: "serial register entry",
        kind: "cascade",
        table: "inventory_serials",
        where: "organization_id = $2 AND inventory_item_id = $1 AND deleted_at IS NULL",
        cascade: { op: "delete" },
      },
      {
        key: "lots",
        label: "lot register entry",
        kind: "cascade",
        table: "inventory_lots",
        where: "organization_id = $2 AND inventory_item_id = $1 AND deleted_at IS NULL",
        cascade: { op: "delete" },
      },
      {
        key: "stock_impacts",
        label: "sale stock-impact record",
        kind: "manual",
        table: "customer_sale_item_stock_impacts",
        where: "organization_id = $2 AND inventory_item_id = $1 AND deleted_at IS NULL",
      },
    ],
  },

  product_service: {
    table: "products_services",
    selfBlocker: {
      column: "linked_inventory_item_id",
      label: "inventory-managed item",
      key: "inventory_managed",
    },
    blockers: [
      {
        key: "sales",
        label: "sale line",
        kind: "manual",
        table: "customer_sale_items",
        where: "organization_id = $2 AND product_service_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "supplier_links",
        label: "supplier link",
        kind: "cascade",
        table: "product_service_suppliers",
        where: "organization_id = $2 AND product_service_id = $1 AND deleted_at IS NULL",
        cascade: { op: "delete" },
      },
      {
        key: "bundle_links",
        label: "bundle link",
        kind: "cascade",
        table: "product_service_bundle_components",
        where: "organization_id = $2 AND (parent_product_service_id = $1 OR child_product_service_id = $1) AND deleted_at IS NULL",
        cascade: { op: "delete" },
      },
      {
        key: "stock_impacts",
        label: "sale stock-impact record",
        kind: "manual",
        table: "customer_sale_item_stock_impacts",
        where: "organization_id = $2 AND source_product_service_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "price_list_tiers",
        label: "price list tier",
        kind: "cascade",
        table: "price_list_items",
        where: "organization_id = $2 AND catalog_item_public_id = $1 AND deleted_at IS NULL",
        cascade: { op: "delete" },
      },
    ],
  },

  customer: {
    table: "customers",
    blockers: [
      {
        key: "appointments",
        label: "upcoming appointment",
        kind: "cascade",
        table: "service_appointments",
        where: "organization_id = $2 AND customer_id = $1 AND deleted_at IS NULL AND status NOT IN ('completed','cancelled','no_show')",
        cascade: { op: "delete" },
      },
      {
        key: "linked_vehicles",
        label: "linked vehicle",
        kind: "cascade",
        table: "vehicles",
        where: "organization_id = $2 AND customer_public_id = $1 AND deleted_at IS NULL",
        cascade: { op: "unlink", columns: ["customer_id", "customer_public_id"] },
      },
      {
        key: "open_ros",
        label: "open repair order",
        kind: "manual",
        table: "repair_orders",
        where: "organization_id = $2 AND customer_id = $1 AND deleted_at IS NULL AND status NOT IN ('completed','invoiced','cancelled')",
      },
      {
        key: "active_rental",
        label: "active rental agreement",
        kind: "manual",
        table: "rental_agreements",
        where: "organization_id = $2 AND customer_id = $1 AND deleted_at IS NULL AND agreement_status IN ('reserved','active','overdue')",
      },
    ],
  },

  booking: {
    table: "bookings",
    blockers: [
      // Submitted to the tax authority — deleting would desync the books.
      {
        key: "mydata_submitted",
        label: "myDATA-submitted booking",
        kind: "manual",
        table: "bookings",
        where: "organization_id = $2 AND public_id = $1 AND deleted_at IS NULL AND (mydata_income_submitted = true OR mydata_tax_submitted = true)",
      },
    ],
  },

  // Every reference to a location is MANUAL: locationId is a mandatory field on
  // its dependents, so auto-unlinking on delete would silently violate that
  // invariant — the user reassigns dependents to another location first.
  location: {
    table: "locations",
    blockers: [
      {
        key: "items",
        label: "inventory item",
        kind: "manual",
        table: "inventory_items",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "catalog",
        label: "catalog product/service",
        kind: "manual",
        table: "products_services",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "personnel",
        label: "personnel record",
        kind: "manual",
        table: "personnel",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "vehicles",
        label: "vehicle",
        kind: "manual",
        table: "vehicles",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "repair_orders",
        label: "repair order",
        kind: "manual",
        table: "repair_orders",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "appointments",
        label: "appointment",
        kind: "manual",
        table: "service_appointments",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "purchase_orders",
        label: "purchase order",
        kind: "manual",
        table: "purchase_orders",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "stock_counts",
        label: "stock count",
        kind: "manual",
        table: "inventory_stock_counts",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
      {
        key: "register_closures",
        label: "register closure",
        kind: "manual",
        table: "register_closures",
        where: "organization_id = $2 AND location_id = $1 AND deleted_at IS NULL",
      },
    ],
  },

  vehicle: {
    table: "vehicles",
    blockers: [
      {
        key: "open_ros",
        label: "open repair order",
        kind: "cascade",
        table: "repair_orders",
        where: "organization_id = $2 AND vehicle_id = $1 AND deleted_at IS NULL AND status NOT IN ('completed','invoiced','cancelled')",
        cascade: { op: "delete" },
      },
      {
        key: "appointments",
        label: "upcoming appointment",
        kind: "cascade",
        table: "service_appointments",
        where: "organization_id = $2 AND vehicle_id = $1 AND deleted_at IS NULL AND status NOT IN ('completed','cancelled','no_show')",
        cascade: { op: "delete" },
      },
      {
        key: "active_rental",
        label: "active rental agreement",
        kind: "manual",
        table: "rental_agreements",
        where: "organization_id = $2 AND vehicle_id = $1 AND deleted_at IS NULL AND agreement_status IN ('reserved','active','overdue')",
      },
    ],
  },
};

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

export function guardWhereSql(where: string, publicId: string, orgId: string): SQL {
  const chunks = where.split(/(\$1|\$2)/g).filter(Boolean).map((chunk) => {
    if (chunk === "$1") return sql`${publicId}`;
    if (chunk === "$2") return sql`${orgId}`;
    return sql.raw(chunk);
  });
  return sql.join(chunks, sql.raw(""));
}

function resultRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as T[] : [];
}

async function loadEntityInTransaction(
  tx: Db,
  table: string,
  orgId: string,
  publicId: string,
) {
  const result = await tx.execute(sql`
    SELECT * FROM ${sql.raw(`"${table}"`)}
    WHERE organization_id = ${orgId} AND public_id = ${publicId}
    LIMIT 1
  `);
  return resultRows<Record<string, unknown>>(result)[0] ?? null;
}

/** Transaction-scoped guard analysis used by mutation executors. */
export async function analyzeDeleteInTransaction(
  tx: Db,
  orgId: string,
  entityType: string,
  publicId: string,
): Promise<DeleteAnalysis> {
  const guard = DELETE_GUARDS[entityType];
  const empty: DeleteAnalysis = {
    entityType,
    publicId,
    blockers: [],
    cascadeable: [],
    manual: [],
    canDelete: true,
    canCascade: false,
  };
  if (!guard) return empty;

  const blockers: DeleteBlocker[] = [];
  if (guard.selfBlocker) {
    const entity = await loadEntityInTransaction(tx, guard.table, orgId, publicId);
    if (entity && entity[guard.selfBlocker.column] != null) {
      blockers.push({
        key: guard.selfBlocker.key,
        label: guard.selfBlocker.label,
        kind: "manual",
        count: 1,
      });
    }
  }

  const orderedRules = [...guard.blockers].sort(
    (left, right) => left.table.localeCompare(right.table) || left.key.localeCompare(right.key),
  );
  for (const blocker of orderedRules) {
    const where = guardWhereSql(blocker.where, publicId, orgId);
    const result = await tx.execute(sql`
      SELECT public_id FROM ${sql.raw(`"${blocker.table}"`)}
      WHERE ${where}
      ORDER BY public_id
      FOR UPDATE
    `);
    const count = resultRows<{ public_id: string }>(result).length;
    if (count > 0) {
      blockers.push({
        key: blocker.key,
        label: blocker.label,
        kind: blocker.kind,
        count,
      });
    }
  }

  const cascadeable = blockers.filter((blocker) => blocker.kind === "cascade");
  const manual = blockers.filter((blocker) => blocker.kind === "manual");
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

export async function cascadeDeleteDependentsInTransaction(
  tx: Db,
  orgId: string,
  entityType: string,
  publicId: string,
  actor: { userId?: string | null },
  now: number,
) {
  const guard = DELETE_GUARDS[entityType];
  if (!guard) return;
  const orderedRules = [...guard.blockers].sort(
    (left, right) => left.table.localeCompare(right.table) || left.key.localeCompare(right.key),
  );
  for (const blocker of orderedRules) {
    if (!blocker.cascade) continue;
    const where = guardWhereSql(blocker.where, publicId, orgId);
    if (blocker.cascade.op === "delete") {
      await tx.execute(sql`
        UPDATE ${sql.raw(`"${blocker.table}"`)}
        SET deleted_at = ${now}, deleted_by_user_id = ${actor.userId ?? null},
            version = COALESCE(version, 1) + 1,
            updated_at = ${now}, updated_by_user_id = ${actor.userId ?? null}
        WHERE ${where}
      `);
      continue;
    }
    const setNulls = sql.join(
      blocker.cascade.columns.map((column) => sql`${sql.raw(`"${column}"`)} = NULL`),
      sql.raw(", "),
    );
    await tx.execute(sql`
      UPDATE ${sql.raw(`"${blocker.table}"`)}
      SET ${setNulls}, version = COALESCE(version, 1) + 1,
          updated_at = ${now}, updated_by_user_id = ${actor.userId ?? null}
      WHERE ${where}
    `);
  }
}

/** Analyze and optionally cascade using the caller's existing transaction. */
export async function guardDeleteInTransaction(
  tx: Db,
  orgId: string,
  entityType: string,
  publicId: string,
  cascade: boolean,
  actor: { userId?: string | null },
  now = Date.now(),
) {
  const analysis = await analyzeDeleteInTransaction(tx, orgId, entityType, publicId);
  if (!cascade) {
    if (!analysis.canDelete) throw new HttpError(409, deleteBlockerMessage(analysis));
    return analysis;
  }
  if (analysis.manual.length > 0) {
    throw new HttpError(409, manualBlockerMessage(analysis));
  }
  if (analysis.cascadeable.length > 0) {
    await cascadeDeleteDependentsInTransaction(tx, orgId, entityType, publicId, actor, now);
  }
  return analysis;
}

async function loadEntity(
  pool: Pool,
  table: string,
  orgId: string,
  publicId: string,
): Promise<Record<string, any> | null> {
  const { rows } = await pool.query(
    `SELECT * FROM "${table}" WHERE organization_id = $1 AND public_id = $2 LIMIT 1`,
    [orgId, publicId],
  );
  return rows[0] ?? null;
}

/** Dry-run: which dependents block deleting this entity, classified. No writes. */
export async function analyzeDelete(
  pool: Pool,
  orgId: string,
  entityType: string,
  publicId: string,
): Promise<DeleteAnalysis> {
  const guard = DELETE_GUARDS[entityType];
  const empty: DeleteAnalysis = {
    entityType,
    publicId,
    blockers: [],
    cascadeable: [],
    manual: [],
    canDelete: true,
    canCascade: false,
  };
  if (!guard) return empty;

  const blockers: DeleteBlocker[] = [];

  if (guard.selfBlocker) {
    const entity = await loadEntity(pool, guard.table, orgId, publicId);
    if (entity && entity[guard.selfBlocker.column] != null) {
      blockers.push({ key: guard.selfBlocker.key, label: guard.selfBlocker.label, kind: "manual", count: 1 });
    }
  }

  for (const b of guard.blockers) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM "${b.table}" WHERE ${b.where}`,
      [publicId, orgId],
    );
    const n = Number(rows[0]?.n ?? 0);
    if (n > 0) blockers.push({ key: b.key, label: b.label, kind: b.kind, count: n });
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

/**
 * Soft-delete / unlink the CASCADE-able operational dependents inside a txn.
 * Caller must have already confirmed there are no manual blockers.
 */
export async function cascadeDeleteDependents(
  client: PoolClient,
  orgId: string,
  entityType: string,
  publicId: string,
  actor: { userId?: string | null },
  now: number,
): Promise<void> {
  const guard = DELETE_GUARDS[entityType];
  if (!guard) return;
  for (const b of guard.blockers) {
    if (!b.cascade) continue;
    if (b.cascade.op === "delete") {
      await client.query(
        `UPDATE "${b.table}" SET deleted_at = $3, deleted_by_user_id = $4,` +
          ` version = COALESCE(version,1) + 1, updated_at = $3, updated_by_user_id = $4` +
          ` WHERE ${b.where}`,
        [publicId, orgId, now, actor.userId ?? null],
      );
    } else {
      const setNulls = b.cascade.columns.map((c) => `"${c}" = NULL`).join(", ");
      await client.query(
        `UPDATE "${b.table}" SET ${setNulls},` +
          ` version = COALESCE(version,1) + 1, updated_at = $3, updated_by_user_id = $4` +
          ` WHERE ${b.where}`,
        [publicId, orgId, now, actor.userId ?? null],
      );
    }
  }
}

export const isGuardedEntity = (entityType: string): boolean =>
  entityType in DELETE_GUARDS;

/** Human 409 message for a blocked delete (fallback; the client renders the
 *  structured analysis in a dialog). */
export function deleteBlockerMessage(a: DeleteAnalysis): string {
  const parts = a.blockers.map(
    (b) => `${b.count} ${b.label}${b.count === 1 ? "" : "s"}`,
  );
  return `Cannot delete — still referenced by ${parts.join(", ")}`;
}

/** 409 message for a cascade delete refused by MANUAL blockers. */
export function manualBlockerMessage(a: DeleteAnalysis): string {
  const parts = a.manual.map((b) => `${b.count} ${b.label}${b.count === 1 ? "" : "s"}`);
  return `Resolve these first: ${parts.join(", ")}`;
}

/**
 * Gate a delete: throw 409 if MANUAL (financial/historical) blockers exist; else
 * soft-delete/unlink the operational dependents in one transaction so the entity
 * delete can proceed. Used by every guarded delete handler when args.cascade.
 */
export async function cascadeOrReject(
  pool: Pool,
  orgId: string,
  entityType: string,
  publicId: string,
  actor: { userId?: string | null },
): Promise<void> {
  const analysis = await analyzeDelete(pool, orgId, entityType, publicId);
  if (analysis.manual.length > 0) {
    throw new HttpError(409, manualBlockerMessage(analysis));
  }
  if (analysis.cascadeable.length === 0) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await cascadeDeleteDependents(client, orgId, entityType, publicId, actor, Date.now());
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Standard guard for a delete handler. With `cascade`, resolves operational
 * dependents (or rejects on manual ones); without it, rejects if anything blocks.
 * Returns once the entity is safe to soft-delete.
 */
export async function guardDelete(
  pool: Pool,
  orgId: string,
  entityType: string,
  publicId: string,
  cascade: boolean,
  actor: { userId?: string | null },
): Promise<void> {
  if (cascade) {
    await cascadeOrReject(pool, orgId, entityType, publicId, actor);
    return;
  }
  const analysis = await analyzeDelete(pool, orgId, entityType, publicId);
  if (!analysis.canDelete) {
    throw new HttpError(409, deleteBlockerMessage(analysis));
  }
}
