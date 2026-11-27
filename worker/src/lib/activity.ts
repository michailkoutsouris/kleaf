// Audit / history log of business actions (create/update/delete) on the main
// entities — drives the Operations → History page and its reversal engine.
//
// Recording is best-effort and idempotent: it inserts ONE activity_log row per
// (org, clientMutationId, entity, action) via onConflictDoNothing, so a retried
// local-first mutation logs exactly once, and a logging failure never breaks the
// host mutation (errors are swallowed + logged).
//
// The ENTITY_REGISTRY also encodes the reversal model used by activityReverse.ts:
//  - `reversible`  — whether the History "Reverse" action is offered. Entities
//    that carry stock / accounting / external side-effects (sales, invoices,
//    purchase orders, inventory items, repair orders) are LOGGED but undone
//    through their own dedicated modules, never auto-reversed here.
//  - `blockRefs`   — other rows that, while live, must BLOCK reverse-of-create
//    (they would be orphaned — e.g. a sale that needs its customer).
//  - `cascadeRefs` — owned child rows soft-deleted together with the entity.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { activityLog } from "../db/schema";

export type ActivityAction = "create" | "update" | "delete" | "reverse";

export interface ActivityActor {
  userId?: string | null;
  name?: string | null;
}

export interface EntityRef {
  table: string; // SQL (snake_case) table name
  column: string; // SQL (snake_case) column holding a reference to the entity
  label?: string; // human label for the referencing kind (for blocker messages)
  /** Extra SQL condition ANDed into the blocker count (e.g. only consumed lines). */
  where?: string;
}

export interface EntityDescriptor {
  type: string; // canonical entity type stored in activity_log.entity_type
  table: string; // SQL table the entity row lives in
  reversible: boolean;
  label: (row: Record<string, any>) => string;
  blockRefs: EntityRef[];
  cascadeRefs: EntityRef[];
  /** How the reversal engine finds the row: by public_id (default) or by the
   *  organization_id singleton (settings has no publicId). */
  lookup?: "publicId" | "organizationId";
  /** Block reversal when the entity's own column holds one of these values
   *  (e.g. a received PO, an invoiced RO). For update entries it only blocks
   *  when the entry itself changed that column into/out of a blocked value. */
  selfBlock?: { column: string; blockedValues: string[]; label: string };
}

const str = (v: unknown): string => (v == null ? "" : String(v).trim());
const firstOf = (...vals: unknown[]): string => {
  for (const v of vals) {
    const s = str(v);
    if (s) return s;
  }
  return "";
};

const camelToSnake = (k: string): string =>
  k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

/**
 * Convert a Drizzle row (camelCase property keys) to a snake_case-keyed object
 * matching the DB columns. Snapshots are stored snake_case so the reversal
 * engine can restore fields directly via SQL and the diff UI stays consistent
 * with the rest of the app (which renders snake_case column names).
 */
export const toSnakeRow = (
  row: Record<string, any> | null | undefined,
): Record<string, any> | null => {
  if (!row || typeof row !== "object") return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) out[camelToSnake(k)] = v;
  return out;
};

// ── entity registry ─────────────────────────────────────────────────────────
// Reversible master/leaf entities first, then logged-only side-effect entities.
export const ENTITY_REGISTRY: Record<string, EntityDescriptor> = {
  customer: {
    type: "customer",
    table: "customers",
    reversible: true,
    label: (r) => firstOf(r.fullName, r.companyName, r.email, r.publicId),
    blockRefs: [
      { table: "customer_sales", column: "customer_id", label: "sale" },
      { table: "customer_sales", column: "customer_public_id", label: "sale" },
      { table: "sales", column: "customer_id", label: "POS sale" },
      { table: "invoices", column: "source_public_id", label: "invoice" },
      { table: "vehicles", column: "customer_id", label: "vehicle" },
      { table: "vehicles", column: "customer_public_id", label: "vehicle" },
      { table: "repair_orders", column: "customer_id", label: "repair order" },
      { table: "repair_orders", column: "customer_public_id", label: "repair order" },
      { table: "service_appointments", column: "customer_id", label: "appointment" },
      { table: "service_appointments", column: "customer_public_id", label: "appointment" },
      { table: "vehicle_sales_listings", column: "sold_to_customer_id", label: "vehicle sale" },
      { table: "vehicle_sales_listings", column: "sold_to_customer_public_id", label: "vehicle sale" },
      { table: "rental_agreements", column: "customer_id", label: "rental" },
      { table: "rental_agreements", column: "customer_public_id", label: "rental" },
      { table: "leads", column: "customer_public_id", label: "lead" },
    ],
    cascadeRefs: [],
  },
  vehicle: {
    type: "vehicle",
    table: "vehicles",
    reversible: true,
    label: (r) => firstOf([str(r.make), str(r.model)].filter(Boolean).join(" "), r.licensePlate, r.publicId),
    blockRefs: [
      { table: "repair_orders", column: "vehicle_id", label: "repair order" },
      { table: "repair_orders", column: "vehicle_public_id", label: "repair order" },
      { table: "service_appointments", column: "vehicle_id", label: "appointment" },
      { table: "service_appointments", column: "vehicle_public_id", label: "appointment" },
      { table: "vehicle_sales_listings", column: "vehicle_id", label: "vehicle sale" },
      { table: "vehicle_sales_listings", column: "vehicle_public_id", label: "vehicle sale" },
      { table: "vehicle_sales_listings", column: "trade_in_vehicle_id", label: "trade-in" },
      { table: "rental_agreements", column: "vehicle_id", label: "rental" },
      { table: "rental_agreements", column: "vehicle_public_id", label: "rental" },
    ],
    cascadeRefs: [],
  },
  inventory_supplier: {
    type: "inventory_supplier",
    table: "inventory_suppliers",
    reversible: true,
    label: (r) => firstOf(r.companyName, r.name, r.publicId),
    blockRefs: [
      { table: "purchase_orders", column: "supplier_id", label: "purchase order" },
      { table: "inventory_items", column: "primary_supplier_id", label: "inventory item" },
      { table: "inventory_item_suppliers", column: "supplier_id", label: "item link" },
      { table: "product_service_suppliers", column: "supplier_id", label: "product link" },
    ],
    cascadeRefs: [{ table: "inventory_supplier_contacts", column: "supplier_id" }],
  },
  inventory_category: {
    type: "inventory_category",
    table: "inventory_categories",
    reversible: true,
    label: (r) => firstOf(r.name, r.publicId),
    blockRefs: [{ table: "inventory_items", column: "category_id", label: "inventory item" }],
    cascadeRefs: [],
  },
  location: {
    type: "location",
    table: "locations",
    reversible: true,
    label: (r) => firstOf(r.name, r.code, r.publicId),
    blockRefs: [
      { table: "inventory_items", column: "location_id", label: "inventory item" },
      { table: "products_services", column: "location_id", label: "catalog item" },
      { table: "personnel", column: "location_id", label: "personnel record" },
      { table: "vehicles", column: "location_id", label: "vehicle" },
      { table: "repair_orders", column: "location_id", label: "repair order" },
      { table: "service_appointments", column: "location_id", label: "appointment" },
      { table: "purchase_orders", column: "location_id", label: "purchase order" },
      { table: "inventory_stock_counts", column: "location_id", label: "stock count" },
      { table: "register_closures", column: "location_id", label: "register closure" },
    ],
    cascadeRefs: [],
  },
  quote: {
    type: "quote",
    table: "quotes",
    reversible: false,
    label: (r) => firstOf(r.publicId),
    blockRefs: [],
    cascadeRefs: [{ table: "quote_items", column: "quote_public_id" }],
  },
  price_list: {
    type: "price_list",
    table: "price_lists",
    reversible: true,
    label: (r) => firstOf(r.name, r.publicId),
    blockRefs: [{ table: "customers", column: "price_list_id", label: "customer" }],
    cascadeRefs: [{ table: "price_list_items", column: "price_list_public_id" }],
  },
  lead: {
    type: "lead",
    table: "leads",
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [],
    cascadeRefs: [{ table: "lead_activities", column: "lead_public_id" }],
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
    blockRefs: [
      { table: "customer_sale_items", column: "product_service_id", label: "sale line" },
      { table: "customer_sale_items", column: "product_service_public_id", label: "sale line" },
      { table: "repair_order_items", column: "product_service_id", label: "repair line" },
      { table: "repair_order_items", column: "product_service_public_id", label: "repair line" },
      { table: "product_service_bundle_components", column: "child_product_service_id", label: "bundle" },
    ],
    cascadeRefs: [
      { table: "product_inventory_components", column: "product_service_id" },
      { table: "product_service_suppliers", column: "product_service_id" },
      { table: "product_service_bundle_components", column: "parent_product_service_id" },
    ],
  },
  service_appointment: {
    type: "service_appointment",
    table: "service_appointments",
    reversible: true,
    label: (r) => firstOf(r.title, r.serviceType, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  vehicle_sales_listing: {
    type: "vehicle_sales_listing",
    table: "vehicle_sales_listings",
    // Reversible until the vehicle is sold: the sale recorded a customer sale.
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
    selfBlock: { column: "listing_status", blockedValues: ["sold"], label: "sold vehicle sales listing" },
  },
  rental_agreement: {
    type: "rental_agreement",
    table: "rental_agreements",
    // Reversible until it is completed (closing it recorded a customer sale).
    // Its automatic check-in entry goes and comes back with it.
    reversible: true,
    label: (r) => firstOf(r.title, r.publicId),
    blockRefs: [],
    cascadeRefs: [{ table: "vehicle_check_ins", column: "related_public_id" }],
    selfBlock: { column: "agreement_status", blockedValues: ["completed"], label: "completed rental agreement" },
  },
  booking: {
    type: "booking",
    table: "bookings",
    reversible: true,
    label: (r) => firstOf(r.guestName, r.platformBookingId, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },

  // ── logged, but NOT auto-reversible (undo via their own modules) ───────────
  inventory_item: {
    type: "inventory_item",
    table: "inventory_items",
    // Reversible via strategy: stock changes are undone with a COMPENSATING
    // adjustment movement (never a silent stock overwrite); other fields are
    // plain field-restores.
    reversible: true,
    label: (r) => firstOf(r.itemName, r.name, r.sku, r.publicId),
    blockRefs: [
      { table: "customer_sale_item_stock_impacts", column: "inventory_item_id", label: "sale stock impact" },
      { table: "purchase_order_items", column: "inventory_item_id", label: "order line" },
      { table: "repair_order_items", column: "inventory_item_id", label: "repair line" },
      { table: "product_inventory_components", column: "inventory_item_id", label: "product component" },
    ],
    cascadeRefs: [{ table: "inventory_item_suppliers", column: "inventory_item_id" }],
  },
  customer_sale: {
    type: "customer_sale",
    table: "customer_sales",
    // Reversible via strategy: snapshots carry the sale's items + stock
    // impacts, so the reversal restores lines, inverts stock (with movement
    // rows), and adjusts customer totals — same semantics as the domain
    // handlers, in one transaction.
    reversible: true,
    label: (r) => firstOf(r.publicId),
    blockRefs: [
      { table: "invoices", column: "source_sale_public_id", label: "invoice" },
      { table: "invoices", column: "source_public_id", label: "invoice" },
      { table: "fiscal_documents", column: "customer_sale_public_id", label: "recorded fiscal document" },
    ],
    cascadeRefs: [],
  },
  invoice: {
    type: "invoice",
    table: "invoices",
    // Reversible via strategy — but a legal document with a sequential number
    // is never deleted: reverse-of-create CANCELS it (cancelled_at), keeping
    // the series unbroken. Updates/deletes use the generic restore.
    reversible: true,
    label: (r) => firstOf(r.documentNumber, r.publicId),
    blockRefs: [],
    cascadeRefs: [],
  },
  purchase_order: {
    type: "purchase_order",
    table: "purchase_orders",
    // Reversible while nothing physical happened: any receipt blocks, and a
    // received/partial order blocks (stock already moved on receiving).
    reversible: true,
    label: (r) => firstOf(r.publicId),
    blockRefs: [
      { table: "purchase_order_receipts", column: "purchase_order_id", label: "receipt" },
    ],
    cascadeRefs: [{ table: "purchase_order_items", column: "purchase_order_id" }],
    selfBlock: { column: "status", blockedValues: ["received", "partial"], label: "received stock" },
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
        label: "consumed part",
        where: '"consumed_from_stock" = true',
      },
    ],
    cascadeRefs: [
      { table: "repair_order_items", column: "repair_order_id" },
      { table: "vehicle_check_ins", column: "related_public_id" },
    ],
    selfBlock: { column: "status", blockedValues: ["completed", "invoiced"], label: "completed or invoiced repair order" },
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
    label: (r) => firstOf(r.name, r.publicId),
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
  },

  personnel: {
    type: "personnel",
    table: "personnel",
    // A staff member: undoing its creation waits until its shifts are gone.
    reversible: true,
    label: (r) => firstOf(r.full_name, r.fullName, r.publicId),
    blockRefs: [{ table: "work_shifts", column: "personnel_public_id", label: "shift" }],
    cascadeRefs: [],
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
    blockRefs: [{ table: "calendar_events", column: "calendar_id", label: "calendar event" }],
    cascadeRefs: [],
  },

  settings: {
    type: "settings",
    table: "settings",
    // Org config singleton (no publicId) — the engine finds it by
    // organization_id, so update entries field-restore normally.
    reversible: true,
    label: () => "Organization settings",
    blockRefs: [],
    cascadeRefs: [],
    lookup: "organizationId",
  },
};

export const descriptorFor = (entityType: string): EntityDescriptor | undefined =>
  ENTITY_REGISTRY[entityType];

export const activityLabel = (entityType: string, row: Record<string, any> | null | undefined): string => {
  if (!row) return "";
  const d = ENTITY_REGISTRY[entityType];
  return (d ? d.label(row) : firstOf(row.publicId)) || str(row.publicId);
};

// ── recording ───────────────────────────────────────────────────────────────

export interface RecordActivityArgs {
  organizationId: string;
  actor?: ActivityActor;
  action: ActivityAction;
  entityType: string;
  entityPublicId?: string | null;
  entityLabel?: string | null;
  before?: unknown;
  after?: unknown;
  clientMutationId?: string | null;
  reversalOfId?: string | null;
  now?: number;
}

/**
 * Append one activity_log row. Idempotent on (org, clientMutationId, entity,
 * action). Best-effort: any failure is logged and swallowed so it can never
 * break the business mutation it is recording.
 */
export async function recordActivity(db: Db, args: RecordActivityArgs): Promise<void> {
  try {
    const actorName = firstOf(args.actor?.name) || null;
    await db
      .insert(activityLog)
      .values({
        organizationId: args.organizationId,
        createdAt: args.now ?? Date.now(),
        actorUserId: args.actor?.userId || null,
        actorName,
        action: args.action,
        entityType: args.entityType,
        entityPublicId: args.entityPublicId || null,
        entityLabel: args.entityLabel || null,
        before: (args.before ?? null) as any,
        after: (args.after ?? null) as any,
        clientMutationId: args.clientMutationId || null,
        reversalOfId: args.reversalOfId || null,
      })
      .onConflictDoNothing({
        target: [
          activityLog.organizationId,
          activityLog.clientMutationId,
          activityLog.entityPublicId,
          activityLog.action,
        ],
      });
  } catch (err) {
    console.error("[activity] recordActivity failed:", err);
  }
}

// Minimal slice of RpcCtx the convenience logger needs (keeps handler call sites
// to a single line and avoids importing the full ctx type here).
export interface ActivityCtx {
  db: Db;
  session: { organizationId: string; userId: string; user?: { name?: string | null; email?: string | null } };
  args: Record<string, any>;
}

/**
 * Log a create/update/delete from inside a mutation handler. Derives the org,
 * actor, publicId, label and clientMutationId from the handler context; the
 * entity row used for the label/publicId is `after` (falling back to `before`).
 */
export async function logEntityActivity(
  ctx: ActivityCtx,
  input: {
    action: Exclude<ActivityAction, "reverse">;
    entityType: string;
    before?: Record<string, any> | null;
    after?: Record<string, any> | null;
  },
): Promise<void> {
  const row = input.after ?? input.before ?? null;
  await recordActivity(ctx.db, {
    organizationId: ctx.session.organizationId,
    actor: {
      userId: ctx.session.userId,
      name: ctx.session.user?.name ?? ctx.session.user?.email ?? null,
    },
    action: input.action,
    entityType: input.entityType,
    entityPublicId: row?.publicId ?? null,
    entityLabel: activityLabel(input.entityType, row),
    before: toSnakeRow(input.before),
    after: toSnakeRow(input.after),
    clientMutationId: ctx.args?.clientMutationId ?? null,
  });
}
