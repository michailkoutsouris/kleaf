// Audit / history log of business actions (create/update/delete) on the main
// entities — drives the Operations → History page and its reversal engine.
//
// logEntityActivity (at the end) records the entries; the rest describes the entities.
//
// The ENTITY_REGISTRY also encodes the reversal model (../local/reverse.ts):
//  - `reversible`  — whether the History "Reverse" action is offered. Entities
//    that carry stock or money (inventory items, customer sales, invoices,
//    purchase orders, repair orders) are undone by their own strategies in
//    ./reverse.ts: compensating stock movements, never a silent
//    overwrite, and an undo the records no longer allow is refused.
//  - `blockRefs`   — other rows that, while live, must BLOCK reverse-of-create
//    (they would be orphaned — e.g. a sale that needs its customer).
//  - `cascadeRefs` — owned child rows soft-deleted together with the entity.
//
// It is also the delete guard's allow-list (`deleteBlockers`, run by
// ./deleteGuard.ts) and names the owned rows an undo puts back
// (`replacedChildren`, `snapshotLines`), so each entity is declared once.
// `blockRefs` and `deleteBlockers` are two rules, not one list twice: undoing a
// creation must leave no live row pointing at the record (a received order
// too), while a delete counts only what it would break (open orders, say) and
// says whether that resolves with it (cascade) or by hand (manual).

import { sql, type SQL } from "drizzle-orm";
import { toSnakeCase } from "drizzle-orm/casing";

import { customerDisplayName } from "../../../src/shared/customer-name";
import { vehicleHeadline } from "../../../src/shared/vehicle-label";
import { isEntityType, type EntityType } from "../../../src/shared/entity-types";
import {
  LISTING_MACHINE,
  UNRECEIVED_PURCHASE_ORDER_STATUSES,
  OPEN_RENTAL_STATUSES,
  OPEN_REPAIR_ORDER_STATUSES,
  PURCHASE_ORDER_MACHINE,
  QUOTE_MACHINE,
  RENTAL_MACHINE,
  REPAIR_ORDER_MACHINE,
  UNACCEPTED_REPAIR_ORDER_STATUSES,
  UPCOMING_APPOINTMENT_STATUSES,
  type ActivityAction,
} from "../../../src/shared/vocabularies";
import { actionStatuses, type StatusMachine } from "../../../src/shared/vocabulary";
import type { LocalSession } from "../routes/types";
import type { LocalDb } from "./database";
import { activityLog } from "./schema";
import { HttpError } from "../lib/rpc-error";
import { assertStillCredits } from "./credit-notes";
import { handOverRecords, saleDocuments } from "./sale-documents";
import { assertStaffSlotFree } from "./staffSlots";
import { holdsVehicle, settleCheckIn } from "./checkIns";

/** A dependent that blocks deleting the entity (./deleteGuard.ts runs them). */
export type BlockerKind = "cascade" | "manual";
type CascadeOp =
  | { op: "delete" }
  | { op: "unlink"; columns: string[] };

interface BlockerRule {
  key: string;
  label: string;
  kind: BlockerKind;
  table: string;
  // WHERE fragment selecting the rows that BLOCK the delete. $1 = entity publicId.
  where: string;
  cascade?: CascadeOp;
}

// The status sets are the shared ones (src/shared/vocabularies.ts), written
// into the SQL as literals. Each is a status condition only: the rule adds
// `deleted_at IS NULL` itself.
const inList = (values: readonly string[]) => `(${values.map((value) => `'${value}'`).join(",")})`;
/** An order with some of its goods in: receiving the rest needs its supplier and its items, so the owner receives or cancels it first. */
const PO_PARTIAL = "kind = 'order' AND status = 'partial'";
const PO_UNRECEIVED = `kind = 'order' AND status IN ${inList(UNRECEIVED_PURCHASE_ORDER_STATUSES)}`;
const RO_OPEN = `status IN ${inList(OPEN_REPAIR_ORDER_STATUSES)}`;
const APPOINTMENT_UPCOMING = `status IN ${inList(UPCOMING_APPOINTMENT_STATUSES)}`;
const RENTAL_OPEN = `agreement_status IN ${inList(OPEN_RENTAL_STATUSES)}`;
/** A listing not yet sold: a sold one is the buyer's history and never blocks its vehicle. */
const LISTING_UNSOLD = `listing_status NOT IN ${inList(actionStatuses(LISTING_MACHINE))}`;
/** A quote still open (draft or sent): an accepted one has its sale and a declined one is closed, so neither keeps its items. */
const QUOTE_OPEN = `status NOT IN ${inList(QUOTE_MACHINE.closed ?? [])}`;

export type { ActivityAction };

export interface EntityRef {
  table: string; // SQL (snake_case) table name
  column: string; // SQL (snake_case) column holding a reference to the entity
  /**
   * The column holds a JSON list, of public ids (time off for several staff)
   * or of objects that each hold one under this key (a recurring sale's lines):
   * a row refers to the entity when the list names it, and is its owned
   * child (cascadeRefs) only when a list of ids names it alone.
   */
  list?: true | string;
  label?: string; // human label for the referencing kind (for blocker messages)
  /** Extra SQL condition ANDed into the blocker count (e.g. only consumed lines). */
  where?: string;
  /**
   * A cascadeRef that only History undo of the entity's creation removes, not
   * a delete: the vehicle check-in log is a register, so a deleted repair
   * order or rental keeps its entry.
   */
  undoOnly?: true;
  /** A blockRef that no longer blocks once the entity is deleted: undoing its creation then changes nothing for the row. */
  whileLive?: true;
}

export interface EntityDescriptor {
  type: EntityType; // stored in activity_log.entity_type
  table: string; // SQL table the entity row lives in
  reversible: boolean;
  label: (row: Record<string, any>) => string;
  blockRefs: EntityRef[];
  cascadeRefs: EntityRef[];
  /** How the reversal engine finds the row: by public_id (default) or by the
   *  singleton row (settings has no publicId). */
  lookup?: "publicId" | "singleton";
  /**
   * The record's own status, which History can't undo past once a dedicated
   * action reached it (a received order, an invoiced repair order): stock moved
   * or a sale was made. `stands` is true while that lasts, whatever the status
   * says since. ./reverse.ts's selfBlockerFor says which entries it blocks.
   */
  selfBlock?: { column: string; machine: StatusMachine<string>; label: string; stands?: (publicId: string) => SQL };
  /** Dependents that block deleting the entity, cascade or manual (./deleteGuard.ts). */
  deleteBlockers?: BlockerRule[];
  /**
   * Owned children a save replaces as a set. The entry's snapshots list the
   * live ones under `items` (by public id `id`), so undoing an edit puts them back.
   */
  replacedChildren?: { table: string; column: string };
  /**
   * Lines an edit rewrites in place. The entry's snapshots list them under
   * `items`, in the camelCase of their rows, so undoing the edit puts their
   * content back.
   */
  snapshotLines?: { table: string; parentColumn: string; values: (line: Record<string, any>) => Record<string, unknown> };
  /**
   * How History undoes it when restoring its row is not enough (./reverse.ts):
   * `sale` takes its lines, stock and the customer's totals along; `numbered`
   * cancels a numbered document instead of removing it (its creation or issue);
   * `compensateStock` puts an edit's stock back by a movement, never an overwrite;
   * `saleReturn` moves a return's goods and its sale's sums along (./sale-returns.ts);
   * `sections` (settings) puts back only the sections an edit changed.
   */
  undo?: "sale" | "saleReturn" | "numbered" | "compensateStock" | "sections";
  /** It falls due again and again (./recurring.ts): each change of its dates counts on from the one before, so they are undone newest first. */
  recurring?: true;
  /** What an undone edit puts back besides the columns it changed, from its `before` and the row as it is now. */
  alongside?: (before: Record<string, any>, after: Record<string, any> | null, row: Record<string, any>) => Record<string, unknown>;
  /** Its handler's own check or follow-up, run on the record an undo leaves live (throwing rolls the undo back); `undone` is what its entry did. */
  recheck?: (db: LocalDb, row: Record<string, any>, undone?: string) => void;
  /** A unique index an undo can break (its "table.column"), refused as its handler refuses a second one. */
  unique?: { index: string; refusal: () => Error };
}

/** SQL: the row refers to `publicId` through `ref` (refersTo) or is owned by it alone (ownedBy). */
export const refersTo = (ref: EntityRef, publicId: string): SQL =>
  ref.list
    ? sql`EXISTS (SELECT 1 FROM json_each(${sql.identifier(ref.column)}) WHERE ${ref.list === true ? sql`value` : sql`json_extract(value, ${`$.${ref.list}`})`} = ${publicId})`
    : sql`${sql.identifier(ref.column)} = ${publicId}`;
export const ownedBy = (ref: EntityRef, publicId: string): SQL =>
  ref.list
    ? sql`json_array_length(${sql.identifier(ref.column)}) = 1 AND json_extract(${sql.identifier(ref.column)}, '$[0]') = ${publicId}`
    : refersTo(ref, publicId);

const str = (v: unknown): string => (v == null ? "" : String(v).trim());
const firstOf = (...vals: unknown[]): string => {
  for (const v of vals) {
    const s = str(v);
    if (s) return s;
  }
  return "";
};

/**
 * Convert a Drizzle row (camelCase property keys) to a snake_case-keyed object
 * matching the DB columns, by Drizzle's own casing rule (database.ts). Snapshots are stored snake_case so the reversal
 * engine can restore fields directly via SQL and the diff UI stays consistent
 * with the rest of the app (which renders snake_case column names).
 */
const toSnakeRow = (
  row: Record<string, any> | null | undefined,
): Record<string, any> | null => {
  if (!row || typeof row !== "object") return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) out[toSnakeCase(k)] = v;
  return out;
};

/** A second live document of a source, or a second invoice or receipt of a sale. */
const hasOtherDocument = () => new HttpError(409, "It has another document now. Remove that one first");

/** A second live register closure for one date and location, refused by the save and by History undo alike. */
export const closureDateTaken = () => new HttpError(409, "A register closure already exists for this date and location");

/**
 * A record's photos and PDFs (routes/files.ts). Deleting the record leaves them for the undo that
 * brings it back; undoing its creation would leave them where nobody can reach them, for good, so
 * the owner deletes them first. A deleted record's don't count: its page is gone, and undoing its
 * deletion still brings them back.
 */
const RECORD_FILES: EntityRef = { table: "record_files", column: "record_id", label: "File", whileLive: true };

/** Nobody with hours on a job is deleted, so an undo gives none back to someone who was: their own deletion is undone first. */
const assertWorkersOnFile = (db: LocalDb, hours: SQL) => {
  const gone = db.get<{ name: string }>(sql`
    SELECT full_name AS name FROM personnel
    WHERE deleted_at IS NOT NULL AND public_id IN (SELECT personnel_id FROM job_hours WHERE ${hours} AND deleted_at IS NULL)`);
  if (gone) throw new HttpError(409, "This would bring back job hours of {{name}}, who was deleted: undo that deletion first", { name: gone.name });
};

export const ENTITY_REGISTRY: Partial<Record<EntityType, EntityDescriptor>> = {
  customer: {
    type: "customer",
    table: "customers",
    reversible: true,
    label: (r) => firstOf(customerDisplayName(r), r.email, r.publicId),
    blockRefs: [
      { table: "customer_sales", column: "customer_id", label: "Sale" },
      { table: "recurring_sales", column: "customer_id", label: "Recurring sale" },
      { table: "vehicles", column: "customer_id", label: "Vehicle" },
      { table: "repair_orders", column: "customer_id", label: "Repair order" },
      { table: "service_appointments", column: "customer_id", label: "Appointment" },
      { table: "vehicle_sales_listings", column: "sold_to_customer_id", label: "Vehicle sale" },
      { table: "rental_agreements", column: "customer_id", label: "Rental" },
      { table: "leads", column: "customer_id", label: "Lead" },
      { table: "quotes", column: "customer_id", label: "Quote" },
      { table: "vehicle_check_ins", column: "customer_id", label: "Check-in entry" },
      RECORD_FILES,
    ],
    cascadeRefs: [],
    deleteBlockers: [
        {
          key: "appointments",
          label: "Upcoming appointment",
          kind: "cascade",
          table: "service_appointments",
          where: `customer_id = $1 AND deleted_at IS NULL AND ${APPOINTMENT_UPCOMING}`,
          cascade: { op: "delete" },
        },
        {
          key: "linked_vehicles",
          label: "Linked vehicle",
          kind: "cascade",
          table: "vehicles",
          where: "customer_id = $1 AND deleted_at IS NULL",
          cascade: { op: "unlink", columns: ["customer_id"] },
        },
        {
          key: "open_ros",
          label: "Open repair order",
          kind: "manual",
          table: "repair_orders",
          where: `customer_id = $1 AND deleted_at IS NULL AND ${RO_OPEN}`,
        },
        {
          key: "active_rental",
          label: "Active rental agreement",
          kind: "manual",
          table: "rental_agreements",
          where: `customer_id = $1 AND deleted_at IS NULL AND ${RENTAL_OPEN}`,
        },
        // Each sale it makes names the customer, so the owner moves or deletes it first.
        {
          key: "recurring_sales",
          label: "Recurring sale",
          kind: "manual",
          table: "recurring_sales",
          where: "customer_id = $1 AND deleted_at IS NULL",
        },
    ],
  },
  vehicle: {
    type: "vehicle",
    table: "vehicles",
    reversible: true,
    label: (r) => firstOf(vehicleHeadline(r), r.licensePlate, r.publicId),
    blockRefs: [
      { table: "repair_orders", column: "vehicle_id", label: "Repair order" },
      { table: "service_appointments", column: "vehicle_id", label: "Appointment" },
      { table: "vehicle_sales_listings", column: "vehicle_id", label: "Vehicle sale" },
      { table: "rental_agreements", column: "vehicle_id", label: "Rental" },
      { table: "vehicle_check_ins", column: "vehicle_id", label: "Check-in entry" },
      RECORD_FILES,
    ],
    cascadeRefs: [],
    deleteBlockers: [
        {
          key: "open_ros",
          label: "Open repair order",
          kind: "cascade",
          table: "repair_orders",
          where: `vehicle_id = $1 AND deleted_at IS NULL AND ${RO_OPEN}`,
          cascade: { op: "delete" },
        },
        {
          key: "appointments",
          label: "Upcoming appointment",
          kind: "cascade",
          table: "service_appointments",
          where: `vehicle_id = $1 AND deleted_at IS NULL AND ${APPOINTMENT_UPCOMING}`,
          cascade: { op: "delete" },
        },
        {
          key: "active_rental",
          label: "Active rental agreement",
          kind: "manual",
          table: "rental_agreements",
          where: `vehicle_id = $1 AND deleted_at IS NULL AND ${RENTAL_OPEN}`,
        },
        // A sold listing (like a completed rental) is history that can't be
        // deleted, so it never blocks: the vehicle is then the buyer's.
        {
          key: "sales_listing",
          label: "Vehicle sales listing",
          kind: "manual",
          table: "vehicle_sales_listings",
          where: `vehicle_id = $1 AND deleted_at IS NULL AND ${LISTING_UNSOLD}`,
        },
    ],
  },
  inventory_supplier: {
    type: "inventory_supplier",
    table: "inventory_suppliers",
    reversible: true,
    label: (r) => firstOf(r.name, r.publicId),
    blockRefs: [
      { table: "purchase_orders", column: "supplier_id", label: "Purchase order" },
      { table: "inventory_items", column: "primary_supplier_id", label: "Inventory item" },
      { table: "inventory_item_suppliers", column: "supplier_id", label: "Item link" },
      { table: "product_service_suppliers", column: "supplier_id", label: "Catalog product link" },
      { table: "recurring_expenses", column: "supplier_id", label: "Recurring expense" },
      RECORD_FILES,
    ],
    cascadeRefs: [{ table: "inventory_supplier_contacts", column: "supplier_id" }],
    deleteBlockers: [
        {
          key: "items",
          label: "Inventory item",
          kind: "cascade",
          table: "inventory_items",
          where: "primary_supplier_id = $1 AND deleted_at IS NULL",
          cascade: { op: "unlink", columns: ["primary_supplier_id"] },
        },
        {
          key: "product_links",
          label: "Catalog product link",
          kind: "cascade",
          table: "product_service_suppliers",
          where: "supplier_id = $1 AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        {
          key: "item_links",
          label: "Item link",
          kind: "cascade",
          table: "inventory_item_suppliers",
          where: "supplier_id = $1 AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        {
          key: "open_pos",
          label: "Open purchase order",
          kind: "cascade",
          table: "purchase_orders",
          where: `supplier_id = $1 AND deleted_at IS NULL AND ${PO_UNRECEIVED}`,
          cascade: { op: "delete" },
        },
        {
          key: "partial_pos",
          label: "Partly received purchase order",
          kind: "manual",
          table: "purchase_orders",
          where: `supplier_id = $1 AND deleted_at IS NULL AND ${PO_PARTIAL}`,
        },
        // Each expense it posts names the supplier, so the owner moves or ends it first.
        {
          key: "recurring_expenses",
          label: "Recurring expense",
          kind: "manual",
          table: "recurring_expenses",
          where: "supplier_id = $1 AND deleted_at IS NULL",
        },
    ],
  },
  inventory_category: {
    type: "inventory_category",
    table: "inventory_categories",
    reversible: true,
    label: (r) => firstOf(r.name, r.publicId),
    blockRefs: [{ table: "inventory_items", column: "category_id", label: "Inventory item" }],
    cascadeRefs: [],
    deleteBlockers: [
        {
          key: "items",
          label: "Inventory item",
          kind: "cascade",
          table: "inventory_items",
          where: "category_id = $1 AND deleted_at IS NULL",
          cascade: { op: "unlink", columns: ["category_id"] },
        },
    ],
  },
  location: {
    type: "location",
    table: "locations",
    reversible: true,
    label: (r) => firstOf(r.name, r.code, r.publicId),
    blockRefs: [
      { table: "inventory_items", column: "location_id", label: "Inventory item" },
      { table: "products_services", column: "location_id", label: "Catalog item" },
      { table: "personnel", column: "location_id", label: "Personnel record" },
      { table: "vehicles", column: "location_id", label: "Vehicle" },
      { table: "repair_orders", column: "location_id", label: "Repair order" },
      { table: "service_appointments", column: "location_id", label: "Appointment" },
      { table: "purchase_orders", column: "location_id", label: "Purchase order" },
      { table: "inventory_stock_counts", column: "location_id", label: "Stock count" },
      { table: "register_closures", column: "location_id", label: "Register closure" },
    ],
    cascadeRefs: [],
    // Every reference to a location is MANUAL: locationId is a mandatory field on
    // its dependents, so auto-unlinking on delete would silently violate that
    // invariant — the user reassigns dependents to another location first.
    deleteBlockers: [
        {
          key: "items",
          label: "Inventory item",
          kind: "manual",
          table: "inventory_items",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "catalog",
          label: "Catalog item",
          kind: "manual",
          table: "products_services",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "personnel",
          label: "Personnel record",
          kind: "manual",
          table: "personnel",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "vehicles",
          label: "Vehicle",
          kind: "manual",
          table: "vehicles",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "repair_orders",
          label: "Repair order",
          kind: "manual",
          table: "repair_orders",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "appointments",
          label: "Appointment",
          kind: "manual",
          table: "service_appointments",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "purchase_orders",
          label: "Purchase order",
          kind: "manual",
          table: "purchase_orders",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "stock_counts",
          label: "Stock count",
          kind: "manual",
          table: "inventory_stock_counts",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "register_closures",
          label: "Register closure",
          kind: "manual",
          table: "register_closures",
          where: "location_id = $1 AND deleted_at IS NULL",
        },
    ],
  },
  quote: {
    type: "quote",
    table: "quotes",
    reversible: true,
    label: (r) => firstOf(r.publicId),
    blockRefs: [{ table: "customer_sales", column: "source_id", where: "source_type = 'quote'", label: "Sale" }],
    cascadeRefs: [{ table: "quote_items", column: "quote_id" }],
    replacedChildren: { table: "quote_items", column: "quote_id" },
    selfBlock: { column: "status", machine: QUOTE_MACHINE, label: "Accepted quote" },
  },
  price_list: {
    type: "price_list",
    table: "price_lists",
    reversible: true,
    label: (r) => firstOf(r.name, r.publicId),
    blockRefs: [{ table: "customers", column: "price_list_id", label: "Customer" }],
    cascadeRefs: [{ table: "price_list_items", column: "price_list_id" }],
    replacedChildren: { table: "price_list_items", column: "price_list_id" },
    deleteBlockers: [
        {
          key: "customers",
          label: "Customer",
          kind: "manual",
          table: "customers",
          where: "price_list_id = $1 AND deleted_at IS NULL",
        },
    ],
  },
  lead: {
    type: "lead",
    table: "leads",
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [],
    cascadeRefs: [{ table: "lead_activities", column: "lead_id" }],
  },
  lead_activity: {
    type: "lead_activity",
    table: "lead_activities",
    reversible: true,
    label: (r) => firstOf(r.body, r.kind, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  product_service: {
    type: "product_service",
    table: "products_services",
    reversible: true,
    label: (r) => firstOf(r.customName, r.name, r.templateName, r.publicId),
    // The stock item it is sold from may be gone by the time an undo brings the link back.
    recheck: (db, row) =>
      db.run(sql`
        UPDATE products_services SET inventory_item_id = NULL
        WHERE public_id = ${row.public_id} AND inventory_item_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM inventory_items WHERE public_id = products_services.inventory_item_id AND deleted_at IS NULL)`),
    blockRefs: [
      { table: "customer_sale_items", column: "product_service_id", label: "Sale line" },
      { table: "repair_order_items", column: "product_service_id", label: "Repair line" },
      { table: "product_service_bundle_components", column: "child_product_service_id", label: "Bundle" },
      { table: "customer_sale_item_stock_impacts", column: "source_product_service_id", label: "Sale stock impact" },
      { table: "price_list_items", column: "catalog_item_id", label: "Price list tier" },
      { table: "quote_items", column: "catalog_item_id", label: "Quote" },
      { table: "recurring_sales", column: "items", list: "catalogItemId", label: "Recurring sale" },
    ],
    cascadeRefs: [
      { table: "product_inventory_components", column: "product_service_id" },
      { table: "product_service_suppliers", column: "product_service_id" },
      { table: "product_service_bundle_components", column: "parent_product_service_id" },
    ],
    deleteBlockers: [
        {
          key: "sales",
          label: "Sale line",
          kind: "manual",
          table: "customer_sale_items",
          where: "product_service_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "supplier_links",
          label: "Supplier link",
          kind: "cascade",
          table: "product_service_suppliers",
          where: "product_service_id = $1 AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        {
          key: "bundle_links",
          label: "Bundle link",
          kind: "cascade",
          table: "product_service_bundle_components",
          where: "(parent_product_service_id = $1 OR child_product_service_id = $1) AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        {
          key: "stock_impacts",
          label: "Sale stock impact",
          kind: "manual",
          table: "customer_sale_item_stock_impacts",
          where: "source_product_service_id = $1 AND deleted_at IS NULL",
        },
        {
          key: "price_list_tiers",
          label: "Price list tier",
          kind: "cascade",
          table: "price_list_items",
          where: "catalog_item_id = $1 AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        // An open quote converts its lines into a sale, so they keep their item; a closed one does not hold it.
        {
          key: "quote_lines",
          label: "Quote",
          kind: "manual",
          table: "quote_items",
          where: `catalog_item_id = $1 AND deleted_at IS NULL AND quote_id IN (SELECT public_id FROM quotes WHERE deleted_at IS NULL AND ${QUOTE_OPEN})`,
        },
        {
          key: "recurring_sales",
          label: "Recurring sale",
          kind: "manual",
          table: "recurring_sales",
          where: "deleted_at IS NULL AND EXISTS (SELECT 1 FROM json_each(items) WHERE json_extract(value, '$.catalogItemId') = $1)",
        },
    ],
  },
  service_appointment: {
    type: "service_appointment",
    table: "service_appointments",
    reversible: true,
    label: (r) => firstOf(r.title, r.serviceType, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
    // An undo that brings an appointment back must not double-book its staff member.
    recheck: (db, row) =>
      assertStaffSlotFree(db, {
        publicId: row.public_id,
        personnelId: row.personnel_id,
        status: row.status,
        startMs: row.scheduled_start_utc,
        endMs: row.scheduled_end_utc,
      }),
  },
  vehicle_sales_listing: {
    type: "vehicle_sales_listing",
    table: "vehicle_sales_listings",
    // Reversible until the vehicle is sold: the sale recorded a customer sale.
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
    selfBlock: { column: "listing_status", machine: LISTING_MACHINE, label: "Sold vehicle sales listing" },
  },
  rental_agreement: {
    type: "rental_agreement",
    table: "rental_agreements",
    // Reversible until it is completed (closing it recorded a customer sale).
    // Its automatic check-in entry goes and comes back with it.
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [RECORD_FILES],
    cascadeRefs: [{ table: "vehicle_check_ins", column: "related_id", undoOnly: true }],
    // An undone status change moves its check-in entry with it.
    recheck: (db, row) =>
      settleCheckIn(db, { relatedEntityType: "rental_agreement", relatedId: row.public_id }, holdsVehicle("rental_agreement", row.agreement_status)),
    selfBlock: { column: "agreement_status", machine: RENTAL_MACHINE, label: "Completed rental agreement" },
  },
  booking: {
    type: "booking",
    table: "bookings",
    reversible: true,
    label: (r) => firstOf(r.guestName, r.platformBookingId, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },

  // A serial's warranty and notes; its status moves only with stock movements.
  inventory_serial: {
    type: "inventory_serial",
    table: "inventory_serials",
    reversible: true,
    label: (r) => firstOf(r.serialNumber, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },

  inventory_item: {
    type: "inventory_item",
    table: "inventory_items",
    // Reversible via strategy: stock changes are undone with a COMPENSATING
    // adjustment movement (never a silent stock overwrite); other fields are
    // plain field-restores.
    reversible: true,
    undo: "compensateStock",
    label: (r) => firstOf(r.name, r.sku, r.publicId),
    blockRefs: [
      { table: "customer_sale_item_stock_impacts", column: "inventory_item_id", label: "Sale stock impact" },
      { table: "purchase_order_items", column: "inventory_item_id", label: "Order line" },
      { table: "repair_order_items", column: "inventory_item_id", label: "Repair line" },
      { table: "product_inventory_components", column: "inventory_item_id", label: "Product component" },
      { table: "products_services", column: "inventory_item_id", label: "Catalog item sold from it" },
      { table: "inventory_serials", column: "inventory_item_id", label: "Serial register entry" },
      { table: "inventory_lots", column: "inventory_item_id", label: "Lot register entry" },
      { table: "inventory_stock_count_items", column: "inventory_item_id", label: "Stock count" },
      { table: "purchase_order_receipt_items", column: "inventory_item_id", label: "Receipt" },
    ],
    cascadeRefs: [
      { table: "inventory_item_suppliers", column: "inventory_item_id" },
      { table: "inventory_stock_movements", column: "inventory_item_id" },
    ],
    deleteBlockers: [
        {
          key: "components",
          label: "Product component",
          kind: "cascade",
          table: "product_inventory_components",
          where: "inventory_item_id = $1 AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        {
          key: "sold_as",
          label: "Catalog item sold from it",
          kind: "cascade",
          table: "products_services",
          where: "inventory_item_id = $1 AND deleted_at IS NULL",
          cascade: { op: "unlink", columns: ["inventory_item_id"] },
        },
        {
          key: "open_po_items",
          label: "Open purchase order",
          kind: "cascade",
          table: "purchase_order_items",
          where: `inventory_item_id = $1 AND deleted_at IS NULL AND purchase_order_id IN (SELECT public_id FROM purchase_orders WHERE deleted_at IS NULL AND ${PO_UNRECEIVED})`,
          cascade: { op: "delete" },
        },
        {
          key: "partial_po_items",
          label: "Partly received purchase order",
          kind: "manual",
          table: "purchase_order_items",
          where: `inventory_item_id = $1 AND deleted_at IS NULL AND purchase_order_id IN (SELECT public_id FROM purchase_orders WHERE deleted_at IS NULL AND ${PO_PARTIAL})`,
        },
        {
          key: "serials",
          label: "Serial register entry",
          kind: "cascade",
          table: "inventory_serials",
          where: "inventory_item_id = $1 AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        {
          key: "lots",
          label: "Lot register entry",
          kind: "cascade",
          table: "inventory_lots",
          where: "inventory_item_id = $1 AND deleted_at IS NULL",
          cascade: { op: "delete" },
        },
        {
          key: "stock_impacts",
          label: "Sale stock impact",
          kind: "manual",
          table: "customer_sale_item_stock_impacts",
          where: "inventory_item_id = $1 AND deleted_at IS NULL",
        },
        {
          // A repair part that came back: deleting the return takes it out again. A sale's own stock has its impacts.
          key: "returned_parts",
          label: "Return",
          kind: "manual",
          table: "sale_return_items",
          where: "deleted_at IS NULL AND EXISTS (SELECT 1 FROM json_each(stock) WHERE json_extract(value, '$.inventoryItemId') = $1 AND json_extract(value, '$.repairOrderId') IS NOT NULL)",
        },
    ],
  },
  customer_sale: {
    type: "customer_sale",
    table: "customer_sales",
    // Reversible via strategy: snapshots carry the sale's items + stock
    // impacts, so the reversal restores lines, inverts stock (with movement
    // rows), and adjusts customer totals — same semantics as the domain
    // handlers, in one transaction.
    reversible: true,
    undo: "sale",
    label: (r) => firstOf(r.publicId),
    blockRefs: [
      { table: "invoices", column: "source_sale_id", label: "Invoice" },
      { table: "invoices", column: "source_id", label: "Invoice" },
      { table: "fiscal_documents", column: "customer_sale_id", label: "Recorded fiscal document" },
      { table: "sale_returns", column: "customer_sale_id", label: "Return" },
    ],
    cascadeRefs: [{ table: "payments", column: "customer_sale_id" }],
    // The goods, the refund and the credit note of a return would be left without their sale.
    deleteBlockers: [
      { key: "returns", label: "Return", kind: "manual", table: "sale_returns", where: "customer_sale_id = $1 AND deleted_at IS NULL" },
    ],
    // Put back with the sale (its stock impacts too, by ./reverse.ts's sale undo).
    snapshotLines: {
      table: "customer_sale_items",
      parentColumn: "customer_sale_id",
      values: (i) => ({
        product_service_id: i.productServiceId ?? null,
        template_id: i.templateId ?? null,
        quantity: i.quantity ?? 0,
        unit_price: i.unitPrice ?? 0,
        discount_amount: i.discountAmount ?? 0,
        line_total: i.lineTotal,
        tax_group_id: i.taxGroupId ?? null,
        net_amount: i.netAmount,
        tax_amount: i.taxAmount,
        taxes: i.taxes ?? null,
        notes: i.notes ?? null,
        name: i.name ?? null,
        unit_label: i.unitLabel ?? null,
        category_code: i.categoryCode ?? null,
        category_label: i.categoryLabel ?? null,
        other_goods: i.otherGoods ?? null,
      }),
    },
  },
  // A payment recorded by itself; one made with its sale or order is in that record's entry. Its
  // record's sums follow the undo (./payments.ts).
  payment: {
    type: "payment",
    table: "payments",
    reversible: true,
    label: (r) => firstOf(r.customerSaleId, r.purchaseOrderId, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  // What came back of a sale: its undo moves the stock, the customer's totals and the sale's sums
  // too (./sale-returns.ts). A credit note issued for it is cancelled first.
  sale_return: {
    type: "sale_return",
    table: "sale_returns",
    reversible: true,
    undo: "saleReturn",
    label: (r) => firstOf(r.customerSaleId, r.publicId),
    blockRefs: [{ table: "invoices", column: "source_id", label: "Credit note", where: "cancelled_at IS NULL" }],
    cascadeRefs: [{ table: "sale_return_items", column: "sale_return_id" }],
    deleteBlockers: [
      { key: "credit_note", label: "Credit note", kind: "manual", table: "invoices", where: "source_id = $1 AND deleted_at IS NULL AND cancelled_at IS NULL" },
    ],
  },
  invoice: {
    type: "invoice",
    table: "invoices",
    // Reversible via strategy — but a legal document with a sequential number
    // is never deleted: reverse-of-create CANCELS it (cancelled_at), keeping
    // the series unbroken. Updates/deletes use the generic restore.
    reversible: true,
    undo: "numbered",
    label: (r) => firstOf(r.documentNumber, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
    // One document stands for a source, and one invoice or receipt for a sale: an undo that brings one
    // back must not make a second. A file from 1.0.4 may hold two, and other undos leave those alone.
    // A credit note brought back must still fit what was invoiced, and its return must still be there.
    recheck: (db, row, undone) => {
      assertStillCredits(db, String(row.public_id));
      if (undone !== "delete") return;
      const live = saleDocuments(db, String(row.source_sale_id));
      if (live.length > 1 && live.some((one) => one.publicId === row.public_id)) throw hasOtherDocument();
      handOverRecords(db, String(row.source_sale_id));
    },
    unique: { index: "invoices.source_type", refusal: hasOtherDocument },
  },
  purchase_order: {
    type: "purchase_order",
    table: "purchase_orders",
    // Reversible while nothing physical happened: any receipt blocks, and a
    // received/partial order blocks (stock already moved on receiving).
    reversible: true,
    label: (r) => firstOf(r.publicId),
    blockRefs: [
      { table: "purchase_order_receipts", column: "purchase_order_id", label: "Receipt" },
      RECORD_FILES,
    ],
    cascadeRefs: [
      { table: "purchase_order_items", column: "purchase_order_id" },
      { table: "payments", column: "purchase_order_id" },
    ],
    selfBlock: {
      column: "status",
      machine: PURCHASE_ORDER_MACHINE,
      label: "Received stock",
      stands: (publicId) =>
        sql`EXISTS (SELECT 1 FROM purchase_order_items WHERE purchase_order_id = ${publicId} AND deleted_at IS NULL AND quantity_received > 0)`,
    },
    // What a line has received is never rolled back: that stays as the receipts say.
    snapshotLines: {
      table: "purchase_order_items",
      parentColumn: "purchase_order_id",
      values: (line) => ({
        inventory_item_id: line.inventoryItemId,
        description: line.description ?? null,
        quantity_ordered: line.quantityOrdered,
        unit_price: line.unitPrice ?? 0,
        discount_percent: line.discountPercent ?? 0,
        line_total: line.lineTotal,
        tax_group_id: line.taxGroupId ?? null,
        net_amount: line.netAmount,
        tax_amount: line.taxAmount,
        taxes: line.taxes ?? null,
        notes: line.notes ?? null,
      }),
    },
  },
  repair_order: {
    type: "repair_order",
    table: "repair_orders",
    // Reversible until physical/financial side effects: consumed part lines
    // block, and so does a completed RO (it took its parts out of stock) or an
    // invoiced one (it spawned a customer sale). Its automatic check-in entry
    // goes and comes back with it.
    reversible: true,
    label: (r) => firstOf(r.publicId),
    blockRefs: [
      {
        table: "repair_order_items",
        column: "repair_order_id",
        label: "Consumed part",
        where: '"consumed_from_stock" = true',
      },
      RECORD_FILES,
      // An undo has no undo of its own: hours worked since are deleted by hand first. A delete takes them along and gives them back.
      { table: "job_hours", column: "repair_order_id", label: "Job hours" },
    ],
    cascadeRefs: [
      { table: "repair_order_items", column: "repair_order_id" },
      { table: "job_hours", column: "repair_order_id" },
      { table: "vehicle_check_ins", column: "related_id", undoOnly: true },
    ],
    // What the customer accepted follows an undone status: nothing on a draft or an estimate, and else what a later estimate cleared.
    alongside: (before, after, row) =>
      before.status !== after?.status && (UNACCEPTED_REPAIR_ORDER_STATUSES.includes(before.status) || row.accepted_at == null)
        ? { accepted_at: before.accepted_at ?? null, accepted_total: before.accepted_total ?? null }
        : {},
    // An undone status change moves its check-in entry with it, and an undone deletion (its own or its vehicle's) brings its hours back.
    recheck: (db, row) => {
      settleCheckIn(db, { relatedEntityType: "repair_order", relatedId: row.public_id }, holdsVehicle("repair_order", row.status));
      assertWorkersOnFile(db, sql`repair_order_id = ${row.public_id}`);
    },
    selfBlock: { column: "status", machine: REPAIR_ORDER_MACHINE, label: "Completed or invoiced repair order" },
    // Whether a part was taken out of stock is never rolled back: that stays as the stock movements say.
    snapshotLines: {
      table: "repair_order_items",
      parentColumn: "repair_order_id",
      values: (line) => ({
        line_type: line.lineType,
        product_service_id: line.productServiceId ?? null,
        inventory_item_id: line.inventoryItemId ?? null,
        description: line.description ?? null,
        quantity: line.quantity ?? 0,
        unit_price: line.unitPrice ?? 0,
        discount_amount: line.discountAmount ?? null,
        line_total: line.lineTotal,
        tax_group_id: line.taxGroupId ?? null,
        net_amount: line.netAmount,
        tax_amount: line.taxAmount,
        taxes: line.taxes ?? null,
        notes: line.notes ?? null,
      }),
    },
  },
  // Hours worked on a repair order: nothing references them.
  job_hours: {
    type: "job_hours",
    table: "job_hours",
    reversible: true,
    label: (r) => firstOf(r.date && `${str(r.date)} ${str(r.repairOrderId)}`, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
    // An undo must not bring hours back on an order, or for a person, that is gone.
    recheck: (db, row) => {
      if (!db.get(sql`SELECT 1 FROM repair_orders WHERE public_id = ${row.repair_order_id} AND deleted_at IS NULL`)) {
        throw new HttpError(409, "The record this undo needs is missing");
      }
      assertWorkersOnFile(db, sql`public_id = ${row.public_id}`);
    },
  },
  vehicle_check_in: {
    type: "vehicle_check_in",
    table: "vehicle_check_ins",
    // A vehicle's arrival and departure: nothing references it.
    reversible: true,
    label: (r) => firstOf(r.vehiclePlate, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  fiscal_document: {
    type: "fiscal_document",
    table: "fiscal_documents",
    // Entered by the owner and never verified: undo restores the record as it was.
    reversible: true,
    label: (r) => firstOf(r.documentNumber, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  recurring_expense: {
    type: "recurring_expense",
    table: "recurring_expenses",
    // A template: the expenses it posted are their own purchase orders, so
    // nothing references it and undoing a post's due-date move is a plain restore.
    reversible: true,
    recurring: true,
    label: (r) => firstOf(r.name, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  recurring_sale: {
    type: "recurring_sale",
    table: "recurring_sales",
    // Like a recurring expense: the sales it made are their own. Its lines are a column of its row, so an undo puts them back with it.
    reversible: true,
    recurring: true,
    label: (r) => firstOf(r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  register_closure: {
    type: "register_closure",
    table: "register_closures",
    // Self-contained cash-reconciliation record — nothing references it, so a
    // reverse (create→soft-delete, update→restore, delete→un-tombstone) is safe.
    reversible: true,
    label: (r) => firstOf(r.date, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
    // One live closure per date and location: an undo that brings one back must not make a second.
    unique: { index: "register_closures.date", refusal: closureDateTaken },
  },

  personnel: {
    type: "personnel",
    table: "personnel",
    // A staff member: undoing its creation waits until nothing names them.
    reversible: true,
    label: (r) => firstOf(r.fullName, r.publicId),
    blockRefs: [
      { table: "work_shifts", column: "personnel_id", label: "Shift" },
      { table: "service_appointments", column: "personnel_id", label: "Appointment" },
      { table: "repair_orders", column: "technician_id", label: "Repair order" },
      { table: "job_hours", column: "personnel_id", label: "Job hours" },
      { table: "staff_availability", column: "personnel_public_ids", list: true, label: "Closure" },
    ],
    // Their own time off goes with them; time off shared with others stays theirs.
    cascadeRefs: [{ table: "staff_availability", column: "personnel_public_ids", list: true }],
    // Worked shifts and closed orders keep naming a deleted staff member; work still ahead does not.
    // Someone with hours on a job is not deleted: their status is set to Offboarded instead.
    deleteBlockers: [
      { key: "job_hours", label: "Job hours", kind: "manual", table: "job_hours", where: "personnel_id = $1 AND deleted_at IS NULL" },
      {
        key: "appointments",
        label: "Upcoming appointment",
        kind: "manual",
        table: "service_appointments",
        where: `personnel_id = $1 AND deleted_at IS NULL AND ${APPOINTMENT_UPCOMING}`,
      },
      {
        key: "open_ros",
        label: "Open repair order",
        kind: "cascade",
        table: "repair_orders",
        where: `technician_id = $1 AND deleted_at IS NULL AND ${RO_OPEN}`,
        cascade: { op: "unlink", columns: ["technician_id"] },
      },
    ],
  },

  work_shift: {
    type: "work_shift",
    table: "work_shifts",
    // A worked shift: nothing references it.
    reversible: true,
    label: (r) => firstOf(r.date && `${str(r.date)} ${str(r.startTime)}–${str(r.endTime)}`, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },

  // Time off or one-off hours for some staff or everyone: nothing references it.
  staff_availability: {
    type: "staff_availability",
    table: "staff_availability",
    reversible: true,
    label: (r) => firstOf(r.notes, r.startDate, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },

  calendar_event: {
    type: "calendar_event",
    table: "calendar_events",
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },

  // A local calendar: its creation is not undone while events are on it.
  calendar_source: {
    type: "calendar_source",
    table: "calendar_sources",
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [{ table: "calendar_events", column: "calendar_id", label: "Calendar event" }],
    cascadeRefs: [],
    deleteBlockers: [
        {
          key: "events",
          label: "Calendar event",
          kind: "manual",
          table: "calendar_events",
          where: "calendar_id = $1 AND deleted_at IS NULL",
        },
    ],
  },

  settings: {
    type: "settings",
    table: "settings",
    // The one settings row (no publicId): the engine reads it as the
    // table's only row. Its sections are independent, so an undo puts back
    // only the ones the entry changed.
    reversible: true,
    undo: "sections",
    // The one row has no name of its own: History shows the kind's translated label alone.
    label: () => "",
    blockRefs: [],
    cascadeRefs: [],
    lookup: "singleton",
  },
};

export const descriptorFor = (entityType: string): EntityDescriptor | undefined =>
  isEntityType(entityType) ? ENTITY_REGISTRY[entityType] : undefined;

const activityLabel = (entityType: EntityType, row: Record<string, any> | null | undefined): string => {
  if (!row) return "";
  const d = ENTITY_REGISTRY[entityType];
  return (d ? d.label(row) : firstOf(row.name)) || str(row.publicId);
};

// History on a business file. There are no users, so each entry records its
// change source (the desktop app, the browser view or a named agent) instead.
/**
 * Logs a create/update/delete from inside a mutation handler. Idempotent on
 * (clientMutationId, entity, action). It writes in the change's
 * own transaction and a failure throws, so no change is saved without the
 * History entry that can undo it (as imports.ts writes its summary entry).
 */
export async function logEntityActivity(
  ctx: { db: LocalDb; session: LocalSession; args: Record<string, any> },
  input: {
    action: Exclude<ActivityAction, "reverse">;
    entityType: EntityType;
    before?: Record<string, any> | null;
    after?: Record<string, any> | null;
    /** False for a change History lists but cannot undo. */
    reversible?: boolean;
  },
): Promise<void> {
  const row = input.after ?? input.before ?? null;
  const entityLabel = activityLabel(input.entityType, row) || null;
  const [written] = await ctx.db
    .insert(activityLog)
    .values({
      createdAt: Date.now(),
      changeSource: ctx.session.changeSource,
      action: input.action,
      entityType: input.entityType,
      entityId: row?.publicId ?? null,
      entityLabel,
      before: toSnakeRow(input.before),
      after: toSnakeRow(input.after),
      clientMutationId: ctx.args?.clientMutationId || null,
      reversible: input.reversible ?? true,
    })
    .onConflictDoNothing()
    .returning({ id: activityLog.id });
  if (written) ctx.session.logged?.push({ id: written.id, action: input.action, entityType: input.entityType, entityLabel });
}
