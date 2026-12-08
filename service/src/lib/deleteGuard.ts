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
// Mirrors the delete handlers' guard conditions exactly (matched by the
// entity's publicId, which every guard uses). ../local/deleteGuard.ts runs them
// on the business file; table/column identifiers come from this fixed
// allow-list, never user input.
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

// The status sets are the shared ones (src/shared/vocabularies.ts), written into the SQL as literals.
const inList = (values: readonly string[]) => `(${values.map((value) => `'${value}'`).join(",")})`;
// Open is "not done" here: a row with a status the app no longer knows still blocks, as before.
const notDone = (column: string, all: readonly string[], open: readonly string[]) =>
  `${column} NOT IN ${inList(all.filter((status) => !open.includes(status)))}`;
const PO_OPEN = `${notDone("status", PURCHASE_ORDER_STATUSES.values, OPEN_PURCHASE_ORDER_STATUSES)} AND deleted_at IS NULL`;
const RO_OPEN = notDone("status", REPAIR_ORDER_STATUSES.values, OPEN_REPAIR_ORDER_STATUSES);
const APPOINTMENT_UPCOMING = notDone("status", APPOINTMENT_STATUSES.values, UPCOMING_APPOINTMENT_STATUSES);
const RENTAL_OPEN = `agreement_status IN ${inList(OPEN_RENTAL_STATUSES)}`;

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
        where: `inventory_item_id = $1 AND purchase_order_id IN (SELECT public_id FROM purchase_orders WHERE organization_id = $2 AND ${PO_OPEN})`,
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
        where: `organization_id = $2 AND customer_id = $1 AND deleted_at IS NULL AND ${APPOINTMENT_UPCOMING}`,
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
        where: `organization_id = $2 AND customer_id = $1 AND deleted_at IS NULL AND ${RO_OPEN}`,
      },
      {
        key: "active_rental",
        label: "active rental agreement",
        kind: "manual",
        table: "rental_agreements",
        where: `organization_id = $2 AND customer_id = $1 AND deleted_at IS NULL AND ${RENTAL_OPEN}`,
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
        where: `organization_id = $2 AND vehicle_id = $1 AND deleted_at IS NULL AND ${RO_OPEN}`,
        cascade: { op: "delete" },
      },
      {
        key: "appointments",
        label: "upcoming appointment",
        kind: "cascade",
        table: "service_appointments",
        where: `organization_id = $2 AND vehicle_id = $1 AND deleted_at IS NULL AND ${APPOINTMENT_UPCOMING}`,
        cascade: { op: "delete" },
      },
      {
        key: "active_rental",
        label: "active rental agreement",
        kind: "manual",
        table: "rental_agreements",
        where: `organization_id = $2 AND vehicle_id = $1 AND deleted_at IS NULL AND ${RENTAL_OPEN}`,
      },
      // A sold listing (like a completed rental) is history that can't be
      // deleted, so it never blocks: the vehicle is then the buyer's.
      {
        key: "sales_listing",
        label: "vehicle sales listing",
        kind: "manual",
        table: "vehicle_sales_listings",
        where: "organization_id = $2 AND vehicle_id = $1 AND deleted_at IS NULL AND listing_status <> 'sold'",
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
