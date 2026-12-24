// Every kind of record History logs (activity_log.entity_type), declared once:
// its name in History, where History opens it (src/shared/links.ts), and, for
// the entries that stand for a whole import or bulk change, the kind of record
// it wrote. The service's logEntityActivity, its ENTITY_REGISTRY and undo maps, and
// the window's History page and agent notices are all keyed by EntityType.
import { RECORD_LINK_TARGETS, type Link, type LinkTarget } from "./links";

interface EntityTypeEntry {
  /** English key of the record kind's name, such as "Customer". */
  label: string;
  /** Where History opens a record of this kind; none: History shows it without a link. */
  link?: LinkTarget;
  /** An import entry: the kind of record each of its rows became. */
  imports?: string;
  /** A bulk change's entry (service/src/local/bulk.ts): the kind of record it changed. */
  changes?: string;
  /** A name per value of the record's own `kind` column, where a kind reads as its own thing (an expense is a purchase order of kind expense). */
  kinds?: Record<string, string>;
}

export const ENTITY_TYPES = {
  customer: { label: "Customer", link: "customer" },
  customer_import: { label: "Customer import", imports: "customer" },
  supplier_import: { label: "Supplier import", imports: "inventory_supplier" },
  catalog_import: { label: "Catalog import", imports: "product_service" },
  opening_stock_import: { label: "Opening stock import", imports: "inventory_item" },
  inventory_item_bulk: { label: "Inventory bulk change", changes: "inventory_item" },
  product_service_bulk: { label: "Catalog bulk change", changes: "product_service" },
  vehicle: { label: "Vehicle", link: "vehicle" },
  inventory_item: { label: "Inventory item", link: "inventory" },
  inventory_supplier: { label: "Supplier", link: "supplier" },
  inventory_category: { label: "Category", link: "inventory" },
  inventory_serial: { label: "Serial number", link: "inventory" },
  product_service: { label: "Product / service", link: "catalog" },
  product_component: { label: "Product component", link: "catalog" },
  bundle_component: { label: "Bundle component", link: "catalog" },
  product_supplier: { label: "Supplier link", link: "catalog" },
  customer_sale: { label: "Sale", link: "sales" },
  recurring_sale: { label: "Recurring sale", link: "sales" },
  payment: { label: "Payment" },
  sale_return: { label: "Return", link: "sales" },
  invoice: { label: "Invoice", link: "invoice" },
  fiscal_document: { label: "Recorded fiscal document" },
  purchase_order: { label: "Purchase order", link: "orders", kinds: { expense: "Expense" } },
  recurring_expense: { label: "Recurring expense", link: "expenses" },
  service_appointment: { label: "Appointment", link: "appointments" },
  repair_order: { label: "Repair order", link: "repairOrders" },
  job_hours: { label: "Job hours", link: "jobHours" },
  booking: { label: "Booking", link: "bookings" },
  rental_agreement: { label: "Rental", link: "rentals" },
  vehicle_sales_listing: { label: "Vehicle listing", link: "listings" },
  vehicle_check_in: { label: "Check-in entry", link: "checkInLog" },
  register_closure: { label: "Register closure", link: "registerClosures" },
  // A photo or PDF on a record; its entries carry the record's id, so its history lists them.
  record_file: { label: "File" },
  settings: { label: "Settings" },
  business_profile: { label: "Business profile", link: "businessProfile" },
  personnel: { label: "Personnel", link: "personnel" },
  work_shift: { label: "Shift", link: "personnel" },
  staff_availability: { label: "Closure" },
  location: { label: "Location", link: "locations" },
  quote: { label: "Quote", link: "quotes" },
  lead: { label: "Lead", link: "lead" },
  lead_activity: { label: "Lead activity" },
  price_list: { label: "Price list" },
  calendar_event: { label: "Calendar event", link: "calendar" },
  calendar_source: { label: "Calendar", link: "calendar" },
} as const satisfies Record<string, EntityTypeEntry>;

export type EntityType = keyof typeof ENTITY_TYPES;

/** An entry that stands for a whole import. */
export type ImportEntityType = { [T in EntityType]: (typeof ENTITY_TYPES)[T] extends { imports: string } ? T : never }[EntityType];

/** An entry that stands for a whole bulk change. */
export type BulkEntityType = { [T in EntityType]: (typeof ENTITY_TYPES)[T] extends { changes: string } ? T : never }[EntityType];

export const isEntityType = (type: string): type is EntityType => Object.hasOwn(ENTITY_TYPES, type);

/** The English key naming a record of `type`: its kind's own name when the record's `kind` has one, else the type's. */
export const entityLabelKey = (type: EntityType, kind?: unknown): string => {
  const kinds = (ENTITY_TYPES[type] as EntityTypeEntry).kinds;
  return (typeof kind === "string" && kinds?.[kind]) || ENTITY_TYPES[type].label;
};

/**
 * Where a record of `type` opens: its kind's link, with `id` when the link
 * names one record. None when the kind has no place of its own, or when its
 * link needs a record id and there is none.
 */
export function entityLink(type: EntityType, id?: string | null): Link | undefined {
  const to = (ENTITY_TYPES[type] as EntityTypeEntry).link;
  if (!to) return undefined;
  if ((RECORD_LINK_TARGETS as readonly string[]).includes(to)) return id ? { to, id } : undefined;
  return { to };
}

/** Snapshot columns that are the row's bookkeeping, not its fields: History neither shows nor restores them. */
export const SNAPSHOT_META_FIELDS = ["id", "public_id", "created_at", "updated_at", "version", "deleted_at"] as const;

/** Snapshot columns History restores but never shows: the bookkeeping above plus columns no owner edits. */
export const SNAPSHOT_HIDDEN_FIELDS: ReadonlySet<string> = new Set([
  ...SNAPSHOT_META_FIELDS,
  "avatar_key", // the stored picture's key; the picture itself is the change
  "movement_id", // a manual movement's id, for its undo
  "unlinked", // what a deletion unlinked, for its undo
  "payments", // a sale's or order's payments, for its undo; what they add up to is shown
  "issuer_snapshot", // a frozen copy of the business profile
  "changed", // how many records a bulk change changed: its row says so
  "public_ids", // the records an import or a bulk change wrote
  "drafted_from", // what a draft document copied of its sale, for its issue
]);
