// History undo on a business file. Undoing a create is blocked while other rows
// still reference the entity; an update restores the changed fields; a delete
// brings the row back. Allow-lists keep it injection-safe:
// tables come only from ENTITY_REGISTRY (../lib/activity.ts) and columns only
// from the table's own schema (pragma_table_info), so a snapshot key becomes an
// identifier only when it names a real column, and user input never does.
// Values are bound: booleans as 0/1 and objects as JSON text, as SQLite stores them.
// It runs on the caller's write transaction, so the inverse and its History
// bookkeeping commit or roll back together.
import { sql, type SQL } from "drizzle-orm";

import { deriveCustomerSegment } from "../../../src/shared/customer-segments";
import { descriptorFor, type EntityDescriptor } from "../lib/activity";
import { generatePublicIdCandidate } from "../lib/publicIds";
import { invertTrackedDetail, itemTrackingMode, mergeTrackingDetails, type TrackingDetail } from "../routes/tracking";
import type { ChangeSource } from "../routes/types";
import { HttpError } from "../session";
import type { LocalDb } from "./database";
import { roundTo } from "./schema";
import { assertStaffSlotFree } from "./staffSlots";

type Row = Record<string, any>;

// A value that can never equal a real publicId or uuid — used as the second
// bind when an entity has no internal uuid to match against. Computed (not a
// bare string literal) to stay clear of editor control-byte hazards.
export const NEVER_MATCH = ["__activity", "no", "match__"].join("/");

// Snapshot/meta columns never restored field-by-field on an update reversal.
export const META_COLS = new Set([
  "id",
  "organization_id",
  "public_id",
  "created_at",
  "updated_at",
  "sync_id",
  "version",
  "created_by_user_id",
  "updated_by_user_id",
  "deleted_at",
  "deleted_by_user_id",
]);

export interface ActivityEntryRow {
  id: string;
  organization_id: string;
  action: string;
  entity_type: string;
  entity_public_id: string | null;
  entity_label: string | null;
  before: Record<string, any> | null;
  after: Record<string, any> | null;
  client_mutation_id?: string | null;
  reversed_at: number | null;
  reversal_of_id: string | null;
}

export interface ReverseBlocker {
  label: string; // human kind, e.g. "sale", "appointment"
  count: number; // how many live rows still reference the entity
}

export interface ReverseAnalysis {
  entryId: string;
  action: string;
  entityType: string;
  entityPublicId: string | null;
  entityLabel: string | null;
  alreadyReversed: boolean;
  reversible: boolean; // entity type supports reversal at all
  canReverse: boolean; // reversible AND not blocked AND not already reversed
  blockers: ReverseBlocker[];
  reason: string | null; // why it can't be reversed (when canReverse is false)
}

/** Self-condition blocker (e.g. received PO, invoiced RO). Update entries only
 *  block when the entry itself moved the column into/out of a blocked value. */
export function selfBlockerFor(
  desc: EntityDescriptor,
  entry: ActivityEntryRow,
  currentRow: Record<string, any> | null,
): ReverseBlocker | null {
  const sb = desc.selfBlock;
  if (!sb) return null;
  const col = sb.column;
  if (entry.action === "update") {
    const b = entry.before ? entry.before[col] : undefined;
    const a = entry.after ? entry.after[col] : undefined;
    if (JSON.stringify(a) === JSON.stringify(b)) return null;
    return sb.blockedValues.includes(String(a)) || sb.blockedValues.includes(String(b))
      ? { label: sb.label, count: 1 }
      : null;
  }
  const v = currentRow?.[col] ?? (entry.after ? entry.after[col] : undefined) ?? (entry.before ? entry.before[col] : undefined);
  return sb.blockedValues.includes(String(v)) ? { label: sb.label, count: 1 } : null;
}

export interface ReverseResult {
  reversed: boolean;
  alreadyReversed?: boolean;
  blockers?: ReverseBlocker[];
  reason?: string;
}

/**
 * History entries that stand for a whole import, by the entity type of the
 * records it wrote. Undoing one undoes each of those records' own create (or,
 * for opening stock on an existing item, update) entries written under the
 * import's client mutation id, all or none. An opening stock import's
 * movements (reference "import", that id) are removed rather than compensated,
 * so it is refused while any other live movement touches one of its items.
 */
const IMPORTS: Record<string, string> = {
  customer_import: "customer",
  supplier_import: "inventory_supplier",
  catalog_import: "product_service",
  opening_stock_import: "inventory_item",
};
const isImport = (entityType: string) => Object.hasOwn(IMPORTS, entityType);

/**
 * Owned children a save replaces as a set. The entry's snapshots list the live
 * ones under `items` (by public id `id`), so undoing an edit puts them back.
 */
const REPLACED_CHILDREN: Record<string, { table: string; column: string }> = {
  price_list: { table: "price_list_items", column: "price_list_public_id" },
};

/**
 * Lines an edit rewrites in place (a repair order's). The entry's snapshots
 * list them under `items`, in the camelCase of their rows, so undoing the edit
 * puts their content back. Whether a part was taken out of stock is never
 * rolled back: that stays as the stock movements say.
 */
const SNAPSHOT_LINES: Record<string, { table: string; parentColumn: string; values: (line: Row) => Record<string, unknown> }> = {
  repair_order: {
    table: "repair_order_items",
    parentColumn: "repair_order_id",
    values: (line) => ({
      line_type: line.lineType,
      product_service_id: line.productServiceId ?? null,
      product_service_public_id: line.productServicePublicId ?? null,
      inventory_item_id: line.inventoryItemId ?? null,
      inventory_item_public_id: line.inventoryItemPublicId ?? null,
      description: line.description ?? null,
      quantity: line.quantity ?? 0,
      unit_price: line.unitPrice ?? 0,
      discount_amount: line.discountAmount ?? null,
      vat_rate: line.vatRate ?? null,
      line_total: line.lineTotal ?? null,
      tax_group_id: line.taxGroupId ?? null,
      net_amount: line.netAmount ?? null,
      tax_amount: line.taxAmount ?? null,
      taxes: line.taxes ?? null,
      notes: line.notes ?? null,
    }),
  },
};

/** Whether History offers an undo for this entity type on a business file. */
export const isReversible = (entityType: string) =>
  isImport(entityType) || Boolean(descriptorFor(entityType)?.reversible);

const identifier = (name: string) => sql.raw(`"${name}"`);
const list = (parts: SQL[]) => sql.join(parts, sql.raw(", "));

const bindable = (value: unknown) =>
  typeof value === "boolean" ? Number(value) : value !== null && typeof value === "object" ? JSON.stringify(value) : (value ?? null);

const columnsOf = (db: LocalDb, table: string) =>
  new Set(db.all<{ name: string }>(sql`SELECT name FROM pragma_table_info(${table})`).map((c) => c.name));

/** version + 1 and the update stamp, for the columns this table has. User ids stay null. */
const touched = (columns: Set<string>, now: number): SQL[] => [
  ...(columns.has("version") ? [sql`"version" = COALESCE("version", 1) + 1`] : []),
  ...(columns.has("updated_at") ? [sql`"updated_at" = ${now}`] : []),
  ...(columns.has("updated_by_user_id") ? [sql`"updated_by_user_id" = NULL`] : []),
];

function loadEntry(db: LocalDb, organizationId: string, entryId: string): ActivityEntryRow | null {
  const row = db.get<Row>(sql`SELECT * FROM activity_log WHERE id = ${entryId} AND organization_id = ${organizationId} LIMIT 1`);
  if (!row) return null;
  const parse = (text: string | null) => (text == null ? null : JSON.parse(text));
  return { ...row, before: parse(row.before), after: parse(row.after) } as ActivityEntryRow;
}

function loadEntity(db: LocalDb, desc: EntityDescriptor, organizationId: string, publicId: string | null): Row | null {
  if (desc.lookup === "organizationId") {
    return db.get<Row>(sql`SELECT * FROM ${identifier(desc.table)} WHERE organization_id = ${organizationId} LIMIT 1`) ?? null;
  }
  if (!publicId) return null;
  return (
    db.get<Row>(sql`
      SELECT * FROM ${identifier(desc.table)} WHERE organization_id = ${organizationId} AND public_id = ${publicId} LIMIT 1`) ?? null
  );
}

/**
 * Live rows that still reference the entity, by blocker label. A table not in
 * the business file yet (its module is not ported) has no rows, so it counts 0.
 */
function collectBlockers(db: LocalDb, desc: EntityDescriptor, publicId: string, uuid: string | null): ReverseBlocker[] {
  const groups = new Map<string, { table: string; label: string; columns: string[]; where?: string }>();
  for (const ref of desc.blockRefs) {
    const label = ref.label ?? ref.table;
    const key = `${ref.table}::${label}::${ref.where ?? ""}`;
    const group = groups.get(key) ?? { table: ref.table, label, columns: [], where: ref.where };
    group.columns.push(ref.column);
    groups.set(key, group);
  }
  const byLabel = new Map<string, number>();
  for (const group of groups.values()) {
    const columns = columnsOf(db, group.table);
    const usable = group.columns.filter((c) => columns.has(c));
    if (usable.length === 0) continue;
    const refers = sql.join(
      usable.map((c) => sql`(${identifier(c)} = ${publicId} OR ${identifier(c)} = ${uuid ?? NEVER_MATCH})`),
      sql.raw(" OR "),
    );
    const live = columns.has("deleted_at") ? sql` AND "deleted_at" IS NULL` : sql``;
    const extra = group.where ? sql.raw(` AND (${group.where})`) : sql``;
    const n = Number(
      db.get<{ n: number }>(sql`SELECT count(*) AS n FROM ${identifier(group.table)} WHERE (${refers})${live}${extra}`)?.n ?? 0,
    );
    if (n > 0) byLabel.set(group.label, (byLabel.get(group.label) ?? 0) + n);
  }
  return [...byLabel.entries()].map(([label, count]) => ({ label, count }));
}

function blockersFor(db: LocalDb, desc: EntityDescriptor, entry: ActivityEntryRow, current: Row | null) {
  let blockers: ReverseBlocker[] = [];
  if (entry.action === "create" && entry.entity_public_id) {
    const uuid = (current?.id as string) ?? (entry.after?.id as string) ?? null;
    blockers = collectBlockers(db, desc, entry.entity_public_id, uuid);
  }
  const self = selfBlockerFor(desc, entry, current);
  return self ? [...blockers, self] : blockers;
}

/** An import's not-yet-undone entries, and what blocks undoing any of them (counts added up by label). */
function importMembers(db: LocalDb, organizationId: string, entry: ActivityEntryRow) {
  const type = IMPORTS[entry.entity_type];
  const desc = descriptorFor(type)!;
  const members = db
    .all<{ id: string }>(sql`
      SELECT id FROM activity_log
      WHERE organization_id = ${organizationId} AND client_mutation_id = ${entry.client_mutation_id}
        AND entity_type = ${type} AND action IN ('create', 'update') AND reversed_at IS NULL`)
    .map(({ id }) => loadEntry(db, organizationId, id)!);
  const counts = new Map<string, number>();
  for (const member of members) {
    const current = loadEntity(db, desc, organizationId, member.entity_public_id);
    const blockers = blockersFor(db, desc, member, current);
    if (type === "inventory_item") {
      const later = Number(
        db.get<{ n: number }>(sql`
          SELECT count(*) AS n FROM inventory_stock_movements
          WHERE organization_id = ${organizationId} AND inventory_item_id = ${member.entity_public_id} AND deleted_at IS NULL
            AND NOT (reference_type = 'import' AND reference_id = ${entry.client_mutation_id})`)?.n ?? 0,
      );
      if (later > 0) blockers.push({ label: "stock movement", count: later });
    }
    for (const { label, count } of blockers) counts.set(label, (counts.get(label) ?? 0) + count);
  }
  return { members, blockers: [...counts].map(([label, count]) => ({ label, count })) };
}

/** Dry run: can this History entry be undone, and what blocks it. No writes. */
export function analyzeReverse(db: LocalDb, organizationId: string, entryId: string): ReverseAnalysis {
  const entry = loadEntry(db, organizationId, entryId);
  if (!entry) {
    return {
      entryId,
      action: "",
      entityType: "",
      entityPublicId: null,
      entityLabel: null,
      alreadyReversed: false,
      reversible: false,
      canReverse: false,
      blockers: [],
      reason: "not_found",
    };
  }
  const base = {
    entryId: entry.id,
    action: entry.action,
    entityType: entry.entity_type,
    entityPublicId: entry.entity_public_id,
    entityLabel: entry.entity_label,
    alreadyReversed: entry.reversed_at != null,
  };
  const reversible = isReversible(entry.entity_type);
  if (entry.reversed_at != null) return { ...base, reversible, canReverse: false, blockers: [], reason: "already_reversed" };
  if (entry.action === "reverse") return { ...base, reversible: false, canReverse: false, blockers: [], reason: "is_reversal" };
  if (!reversible) return { ...base, reversible: false, canReverse: false, blockers: [], reason: "entity_not_reversible" };

  const desc = descriptorFor(entry.entity_type);
  const blockers = desc
    ? blockersFor(db, desc, entry, loadEntity(db, desc, organizationId, entry.entity_public_id))
    : importMembers(db, organizationId, entry).blockers;
  const canReverse = blockers.length === 0;
  return { ...base, reversible: true, canReverse, blockers, reason: canReverse ? null : "blocked" };
}

// ── the generic inverses ───────────────────────────────────────────────────

function softDelete(db: LocalDb, desc: EntityDescriptor, entity: Row, now: number) {
  for (const ref of desc.cascadeRefs) {
    const columns = columnsOf(db, ref.table);
    if (!columns.has(ref.column) || !columns.has("deleted_at")) continue;
    db.run(sql`
      UPDATE ${identifier(ref.table)} SET "deleted_at" = ${now}, "deleted_by_user_id" = NULL
      WHERE (${identifier(ref.column)} = ${entity.public_id} OR ${identifier(ref.column)} = ${entity.id ?? NEVER_MATCH})
        AND "deleted_at" IS NULL`);
  }
  const columns = columnsOf(db, desc.table);
  const sets = [sql`"deleted_at" = ${now}`, sql`"deleted_by_user_id" = NULL`];
  if (columns.has("is_active")) sets.push(sql`"is_active" = 0`);
  db.run(sql`UPDATE ${identifier(desc.table)} SET ${list([...sets, ...touched(columns, now)])} WHERE "id" = ${entity.id}`);
}

/** Puts back only the fields this entry changed (before ≠ after), so later unrelated edits stay. */
function restoreFields(db: LocalDb, table: string, entity: Row, before: Row, after: Row | null, now: number) {
  const columns = columnsOf(db, table);
  const sets: SQL[] = [];
  for (const [column, value] of Object.entries(before)) {
    if (META_COLS.has(column) || !columns.has(column)) continue;
    if (after && JSON.stringify(after[column]) === JSON.stringify(value)) continue;
    sets.push(sql`${identifier(column)} = ${bindable(value)}`);
  }
  if (sets.length === 0) return;
  db.run(sql`UPDATE ${identifier(table)} SET ${list([...sets, ...touched(columns, now)])} WHERE "id" = ${entity.id}`);
}

/** Puts back the children listed before an edit, unless the edit left their content as it was. */
function restoreChildren(db: LocalDb, entityType: string, entity: Row, before: Row, after: Row | null, now: number) {
  const children = REPLACED_CHILDREN[entityType];
  if (!children || !Array.isArray(before.items)) return;
  const content = (items: unknown) =>
    JSON.stringify(Array.isArray(items) ? items.map(({ id: _id, ...rest }: Row) => rest) : null);
  if (content(before.items) === content(after?.items)) return;
  const listed = sql`(SELECT value FROM json_each(${JSON.stringify(before.items.map((item: Row) => item.id))}))`;
  const columns = columnsOf(db, children.table);
  const ofEntity = sql`${identifier(children.column)} = ${entity.public_id} AND "organization_id" = ${entity.organization_id}`;
  db.run(sql`
    UPDATE ${identifier(children.table)}
    SET ${list([sql`"deleted_at" = ${now}`, sql`"deleted_by_user_id" = NULL`, ...touched(columns, now)])}
    WHERE ${ofEntity} AND "deleted_at" IS NULL AND "public_id" NOT IN ${listed}`);
  db.run(sql`
    UPDATE ${identifier(children.table)}
    SET ${list([sql`"deleted_at" = NULL`, sql`"deleted_by_user_id" = NULL`, ...touched(columns, now)])}
    WHERE ${ofEntity} AND "deleted_at" IS NOT NULL AND "public_id" IN ${listed}`);
}

/**
 * Inserts each snapshot row as a child of `parent` by its public id, or brings
 * the stored one back with these values.
 */
function upsertChildRows(
  tx: LocalDb,
  organizationId: string,
  table: string,
  parent: Record<string, unknown>,
  rows: unknown,
  values: (row: Row) => Record<string, unknown>,
  now: number,
) {
  for (const row of Array.isArray(rows) ? (rows as Row[]) : []) {
    if (!row.publicId) continue;
    const fields = { ...parent, ...values(row) };
    const columns = Object.keys(fields);
    tx.run(sql`
      INSERT INTO ${identifier(table)}
        (id, organization_id, public_id, sync_id, created_at, ${list(columns.map(identifier))})
      VALUES (${crypto.randomUUID()}, ${organizationId}, ${row.publicId}, ${row.publicId}, ${now},
        ${list(Object.values(fields).map((value) => sql`${bindable(value)}`))})
      ON CONFLICT (organization_id, public_id) DO UPDATE SET
        ${list(columns.map((column) => sql`${identifier(column)} = excluded.${identifier(column)}`))},
        deleted_at = NULL, deleted_by_user_id = NULL, "version" = COALESCE("version", 1) + 1, updated_at = ${now}`);
  }
}

/** Puts an edited record's lines back as the entry's snapshot lists them: listed ones as they were, the rest removed. */
function restoreSnapshotLines(db: LocalDb, entityType: string, entity: Row, before: Row, now: number) {
  const lines = SNAPSHOT_LINES[entityType];
  if (!lines || !Array.isArray(before.items)) return;
  const listed = sql`(SELECT value FROM json_each(${JSON.stringify(before.items.map((line: Row) => line.publicId))}))`;
  db.run(sql`
    UPDATE ${identifier(lines.table)}
    SET ${list([sql`"deleted_at" = ${now}`, sql`"deleted_by_user_id" = NULL`, ...touched(columnsOf(db, lines.table), now)])}
    WHERE ${identifier(lines.parentColumn)} = ${entity.public_id} AND "organization_id" = ${entity.organization_id}
      AND "deleted_at" IS NULL AND "public_id" NOT IN ${listed}`);
  upsertChildRows(db, entity.organization_id, lines.table, { [lines.parentColumn]: entity.public_id }, before.items, lines.values, now);
}

function undelete(db: LocalDb, desc: EntityDescriptor, entity: Row | null, before: Row, now: number) {
  const table = desc.table;
  const columns = columnsOf(db, table);
  if (entity) {
    // Owned children deleted with it (same timestamp) come back with it.
    for (const ref of entity.deleted_at == null ? [] : desc.cascadeRefs) {
      const childColumns = columnsOf(db, ref.table);
      if (!childColumns.has(ref.column) || !childColumns.has("deleted_at")) continue;
      const sets = [sql`"deleted_at" = NULL`, sql`"deleted_by_user_id" = NULL`, ...touched(childColumns, now)];
      db.run(sql`
        UPDATE ${identifier(ref.table)} SET ${list(sets)}
        WHERE (${identifier(ref.column)} = ${entity.public_id ?? NEVER_MATCH} OR ${identifier(ref.column)} = ${entity.id})
          AND "deleted_at" = ${entity.deleted_at}`);
    }
    const sets = [sql`"deleted_at" = NULL`, sql`"deleted_by_user_id" = NULL`];
    if (columns.has("is_active")) sets.push(sql`"is_active" = 1`);
    db.run(sql`UPDATE ${identifier(table)} SET ${list([...sets, ...touched(columns, now)])} WHERE "id" = ${entity.id}`);
    return;
  }
  // The row was hard-removed: insert it again from the pre-delete snapshot.
  const kept = Object.entries(before).filter(([column]) => columns.has(column));
  const values = kept.map(([column, value]) =>
    column === "deleted_at" || column === "deleted_by_user_id" ? sql`NULL` : sql`${bindable(value)}`,
  );
  db.run(sql`
    INSERT INTO ${identifier(table)} (${list(kept.map(([column]) => identifier(column)))})
    VALUES (${list(values)}) ON CONFLICT DO NOTHING`);
}

/**
 * The serial or lot detail of the manual movement this entry recorded, found
 * through its client mutation id's receipt; null when the entry's stock
 * change was not one such movement of `quantity` (a transfer, say).
 */
function recordedDetail(tx: LocalDb, organizationId: string, entry: ActivityEntryRow, item: Row, quantity: number) {
  const movement = tx.get<{ quantity: number; tracking_detail: string | null }>(sql`
    SELECT m.quantity, m.tracking_detail FROM mutation_receipts r
    JOIN inventory_stock_movements m
      ON m.organization_id = r.organization_id AND m.public_id = json_extract(r.result, '$.id')
    WHERE r.organization_id = ${organizationId} AND r.operation_name = 'inventory.createStockMovement'
      AND r.client_mutation_id = ${entry.client_mutation_id ?? NEVER_MATCH}
      AND m.inventory_item_id = ${item.public_id} AND m.deleted_at IS NULL`);
  if (!movement?.tracking_detail || roundTo(movement.quantity, 3) !== roundTo(quantity, 3)) return null;
  return JSON.parse(movement.tracking_detail) as TrackingDetail;
}

const trackedItem = (item: Row) => ({
  publicId: item.public_id,
  itemName: item.item_name,
  trackingMode: item.tracking_mode,
  warrantyMonths: item.warranty_months,
});

/**
 * Moves an inventory item's stock by `delta` with a compensating adjustment
 * movement (reference `reversal`, the History entry's id), so stock history
 * stays append-only. Refuses taking out stock the item no longer has. On a
 * serial- or lot-tracked item it inverts exactly the units `detail` names, and
 * refuses without one.
 */
function adjustStock(
  tx: LocalDb,
  organizationId: string,
  entryId: string,
  item: Row | undefined,
  delta: number,
  now: number,
  detail: TrackingDetail | null = null,
) {
  if (!Number.isFinite(delta) || delta === 0) return;
  if (!item) throw new HttpError(409, "An inventory item this undo needs is missing");
  const stockBefore = Number(item.current_stock ?? 0);
  const stockAfter = roundTo(stockBefore + delta, 3);
  if (delta < 0 && item.track_stock !== 0 && item.allow_negative_stock !== 1 && stockAfter < 0) {
    throw new HttpError(409, `Insufficient stock for "${item.item_name}" to undo this change`);
  }
  const tracked = trackedItem(item);
  if (itemTrackingMode(tracked)) {
    // Only a recorded movement says which units the registers must move back.
    if (!detail) throw new HttpError(409, `"${item.item_name}" is serial/lot-tracked: correct its stock with a movement instead`);
    invertTrackedDetail(tx, {
      organizationId,
      item: tracked,
      detail,
      direction: delta > 0 ? "restock" : "unreceive",
      refType: "reversal",
      refId: entryId,
    });
  }
  tx.run(sql`
    UPDATE inventory_items SET current_stock = ${stockAfter}, ${list(touched(columnsOf(tx, "inventory_items"), now))}
    WHERE id = ${item.id}`);
  const publicId = generatePublicIdCandidate("inventoryStockMovements");
  tx.run(sql`
    INSERT INTO inventory_stock_movements
      (id, organization_id, public_id, sync_id, created_at, inventory_item_id, movement_type, quantity,
       stock_before, stock_after, unit_cost, reference_type, reference_id, tracking_detail, notes)
    VALUES (${crypto.randomUUID()}, ${organizationId}, ${publicId}, ${publicId}, ${now}, ${item.public_id}, 'adjustment',
      ${roundTo(delta, 3)}, ${stockBefore}, ${stockAfter}, ${item.cost_price ?? null}, 'reversal', ${entryId},
      ${detail ? JSON.stringify(detail) : null}, 'History reversal: compensating adjustment')`);
}

const inventoryItem = (tx: LocalDb, organizationId: string, publicId: string) =>
  tx.get<Row>(sql`SELECT * FROM inventory_items WHERE organization_id = ${organizationId} AND public_id = ${publicId} LIMIT 1`);

/**
 * An inventory item's stock change is undone with a compensating adjustment
 * movement, inverting the units of the recorded movement on a tracked item.
 * Returns the entry's snapshots without the stock, for the other fields to
 * restore as usual.
 */
function compensateStock(tx: LocalDb, organizationId: string, entry: ActivityEntryRow, item: Row, now: number) {
  const { current_stock: stockWas, ...before } = entry.before!;
  const { current_stock: stockBecame, ...after } = entry.after ?? {};
  const delta = Number(stockWas) - Number(stockBecame);
  const detail = itemTrackingMode(trackedItem(item)) ? recordedDetail(tx, organizationId, entry, item, -delta) : null;
  adjustStock(tx, organizationId, entry.id, item, delta, now, detail);
  return { before, after: entry.after ? after : null };
}

// ── customer sales ─────────────────────────────────────────────────────────
// A sale's lines, the stock they took and the customer's totals move with the
// sale. The entry's snapshots carry the lines (`items`) and stock impacts (`stock_impacts`), in
// the camelCase of the rows they were taken from.

/** Gives back the stock the sale's live impacts took and retires them. */
function returnSaleStock(tx: LocalDb, organizationId: string, entryId: string, salePublicId: string, now: number) {
  const taken = tx.all<{ inventory_item_id: string; quantity: number; details: string }>(sql`
    SELECT inventory_item_id, sum(quantity_consumed) AS quantity, json_group_array(json(tracking_detail)) AS details
    FROM customer_sale_item_stock_impacts
    WHERE organization_id = ${organizationId} AND customer_sale_id = ${salePublicId} AND deleted_at IS NULL
    GROUP BY inventory_item_id`);
  for (const { inventory_item_id, quantity, details } of taken) {
    const item = inventoryItem(tx, organizationId, inventory_item_id);
    // A tracked item gets back exactly the serials or lots the sale took.
    const detail = item && itemTrackingMode(trackedItem(item)) ? mergeTrackingDetails(JSON.parse(details)) : null;
    adjustStock(tx, organizationId, entryId, item, Number(quantity), now, detail);
  }
  tx.run(sql`
    UPDATE customer_sale_item_stock_impacts SET deleted_at = ${now}, "version" = COALESCE("version", 1) + 1, updated_at = ${now}
    WHERE organization_id = ${organizationId} AND customer_sale_id = ${salePublicId} AND deleted_at IS NULL`);
  tx.run(sql`
    UPDATE customer_sale_items SET deleted_at = ${now}, "version" = COALESCE("version", 1) + 1, updated_at = ${now}
    WHERE organization_id = ${organizationId} AND customer_sale_id = ${salePublicId} AND deleted_at IS NULL`);
}

/** Puts back the snapshot's lines and stock impacts, taking that stock out again. */
function restoreSaleLines(tx: LocalDb, organizationId: string, entryId: string, salePublicId: string, snapshot: Row, now: number) {
  const restore = (table: string, rows: unknown, values: (row: Row) => Record<string, unknown>) =>
    upsertChildRows(tx, organizationId, table, { customer_sale_id: salePublicId }, rows, values, now);
  restore("customer_sale_items", snapshot.items, (i) => ({
    product_service_id: i.productServiceId ?? null,
    product_service_public_id: i.productServicePublicId ?? null,
    template_public_id: i.templatePublicId ?? null,
    quantity: i.quantity ?? 0,
    unit_price: i.unitPrice ?? 0,
    discount_amount: i.discountAmount ?? 0,
    line_total: i.lineTotal ?? 0,
    vat_rate: i.vatRate ?? null,
    tax_group_id: i.taxGroupId ?? null,
    net_amount: i.netAmount ?? null,
    tax_amount: i.taxAmount ?? null,
    taxes: i.taxes ?? null,
    notes: i.notes ?? null,
    name: i.name ?? null,
    unit_label: i.unitLabel ?? null,
    category_code: i.categoryCode ?? null,
    category_label: i.categoryLabel ?? null,
  }));
  const impacts = (Array.isArray(snapshot.stock_impacts) ? (snapshot.stock_impacts as Row[]) : []).filter(
    (i) => i.inventoryItemId && Number(i.quantityConsumed) > 0,
  );
  for (const impact of impacts) {
    const item = inventoryItem(tx, organizationId, impact.inventoryItemId);
    const detail = item && itemTrackingMode(trackedItem(item)) ? ((impact.trackingDetail as TrackingDetail | null) ?? null) : null;
    adjustStock(tx, organizationId, entryId, item, -Number(impact.quantityConsumed), now, detail);
  }
  restore("customer_sale_item_stock_impacts", impacts, (i) => ({
    customer_sale_item_id: i.customerSaleItemId,
    inventory_item_id: i.inventoryItemId,
    quantity_consumed: Number(i.quantityConsumed),
    impact_source: i.impactSource ?? "reversal",
    source_product_service_id: i.sourceProductServiceId ?? null,
    source_product_service_public_id: i.sourceProductServicePublicId ?? null,
    tracking_detail: i.trackingDetail ?? null,
    notes: i.notes ?? null,
  }));
}

/** Adds to a customer's running totals and re-derives the segment, as the sale handlers do. */
function addToCustomerTotals(tx: LocalDb, organizationId: string, customerPublicId: unknown, amount: number, visits: number, now: number) {
  if (!customerPublicId || (amount === 0 && visits === 0)) return;
  const purchases = sql`max(0, COALESCE(total_purchases, 0) + ${amount})`;
  const totalVisits = sql`max(0, COALESCE(total_visits, 0) + ${visits})`;
  tx.run(sql`
    UPDATE customers SET
      total_purchases = ${purchases},
      total_visits = ${totalVisits},
      average_purchase_value = CASE WHEN ${totalVisits} > 0 THEN ${purchases} * 1.0 / ${totalVisits} ELSE 0 END,
      "version" = COALESCE("version", 1) + 1, updated_at = ${now}
    WHERE organization_id = ${organizationId} AND public_id = ${customerPublicId}`);
  const totals = tx.get<{ purchases: number; visits: number }>(sql`
    SELECT total_purchases AS purchases, total_visits AS visits FROM customers
    WHERE organization_id = ${organizationId} AND public_id = ${customerPublicId}`);
  if (!totals) return;
  tx.run(sql`
    UPDATE customers SET customer_segment = ${deriveCustomerSegment(Number(totals.purchases), Number(totals.visits))}
    WHERE organization_id = ${organizationId} AND public_id = ${customerPublicId}`);
}

/** Undoes a sale's create, edit or delete: the sale row, its lines, the stock and the customer's totals together. */
function reverseSale(tx: LocalDb, organizationId: string, entry: ActivityEntryRow, desc: EntityDescriptor, sale: Row | null, now: number) {
  const salePublicId = entry.entity_public_id!;
  const amount = (row: Row | null | undefined) => Number(row?.amount ?? 0);
  if (entry.action === "create") {
    if (!sale || sale.deleted_at != null) return;
    returnSaleStock(tx, organizationId, entry.id, salePublicId, now);
    softDelete(tx, desc, sale, now);
    addToCustomerTotals(tx, organizationId, sale.customer_public_id, -amount(sale), -1, now);
  } else if (entry.action === "delete" && entry.before) {
    undelete(tx, desc, sale, entry.before, now);
    restoreSaleLines(tx, organizationId, entry.id, salePublicId, entry.before, now);
    addToCustomerTotals(tx, organizationId, entry.before.customer_public_id ?? sale?.customer_public_id, amount(entry.before), 1, now);
  } else if (entry.action === "update" && sale && entry.before) {
    returnSaleStock(tx, organizationId, entry.id, salePublicId, now);
    restoreSaleLines(tx, organizationId, entry.id, salePublicId, entry.before, now);
    restoreFields(tx, desc.table, sale, entry.before, entry.after, now);
    // The edit may also have moved the sale to another customer: settle both.
    const before = entry.before.customer_public_id ?? null;
    const after = entry.after ? (entry.after.customer_public_id ?? null) : (sale.customer_public_id ?? null);
    const afterAmount = entry.after ? amount(entry.after) : amount(sale);
    if (before === after) {
      addToCustomerTotals(tx, organizationId, before, amount(entry.before) - afterAmount, 0, now);
    } else {
      addToCustomerTotals(tx, organizationId, after, -afterAmount, -1, now);
      addToCustomerTotals(tx, organizationId, before, amount(entry.before), 1, now);
    }
  }
}

/**
 * Applies the inverse of a History entry and records the undo, attributed to
 * `changeSource`. Re-undoing an undone entry changes nothing. Returns why it
 * could not, instead of throwing, so the History page can show blockers.
 */
export function applyReverse(
  tx: LocalDb,
  organizationId: string,
  entryId: string,
  changeSource: ChangeSource,
  now = Date.now(),
  /** Undone as part of its import, whose stock movements are removed rather than compensated. */
  ofImport = false,
): ReverseResult {
  const entry = loadEntry(tx, organizationId, entryId);
  if (!entry) return { reversed: false, reason: "not_found" };
  if (entry.reversed_at != null) return { reversed: false, alreadyReversed: true };
  if (entry.action === "reverse") return { reversed: false, reason: "is_reversal" };
  if (!isReversible(entry.entity_type)) return { reversed: false, reason: "entity_not_reversible" };
  if (isImport(entry.entity_type)) {
    const { members, blockers } = importMembers(tx, organizationId, entry);
    if (blockers.length > 0) return { reversed: false, blockers, reason: "blocked" };
    if (IMPORTS[entry.entity_type] === "inventory_item") {
      tx.run(sql`
        UPDATE inventory_stock_movements SET deleted_at = ${now}, deleted_by_user_id = NULL
        WHERE organization_id = ${organizationId} AND reference_type = 'import'
          AND reference_id = ${entry.client_mutation_id} AND deleted_at IS NULL`);
    }
    for (const member of members) applyReverse(tx, organizationId, member.id, changeSource, now, true);
    recordReverse(tx, organizationId, entry, changeSource, now, null, null);
    return { reversed: true };
  }
  const desc = descriptorFor(entry.entity_type)!;
  if (!entry.entity_public_id && desc.lookup !== "organizationId") return { reversed: false, reason: "no_entity" };

  const entityBefore = loadEntity(tx, desc, organizationId, entry.entity_public_id);
  const blockers = blockersFor(tx, desc, entry, entityBefore);
  if (blockers.length > 0) return { reversed: false, blockers, reason: "blocked" };
  // One live closure per date and location: an undo that brings one back must not make a second.
  if (desc.table === "register_closures" && entry.action !== "create" && entry.before) {
    const clash = tx.get(sql`
      SELECT 1 FROM register_closures WHERE organization_id = ${organizationId} AND date = ${entry.before.date}
        AND location_id = ${entry.before.location_id ?? null} AND public_id <> ${entry.entity_public_id} AND deleted_at IS NULL`);
    if (clash) throw new HttpError(409, "A register closure already exists for this date and location");
  }

  if (entry.entity_type === "customer_sale") {
    reverseSale(tx, organizationId, entry, desc, entityBefore, now);
  } else if (entry.entity_type === "invoice" && (entry.action === "create" || isIssue(entry))) {
    // A numbered document is never deleted from its series: undoing its creation or its issue cancels it.
    if (entityBefore && entityBefore.cancelled_at == null) {
      tx.run(sql`
        UPDATE invoices SET ${list([sql`cancelled_at = ${now}`, sql`cancelled_by_user_id = NULL`, ...touched(columnsOf(tx, "invoices"), now)])}
        WHERE id = ${entityBefore.id}`);
    }
  } else if (entry.action === "create") {
    if (entityBefore && entityBefore.deleted_at == null) softDelete(tx, desc, entityBefore, now);
  } else if (entry.action === "update") {
    if (entityBefore && entry.before) {
      const { before, after } =
        entry.entity_type === "inventory_item" && !ofImport
          ? compensateStock(tx, organizationId, entry, entityBefore, now)
          : { before: entry.before, after: entry.after };
      restoreFields(tx, desc.table, entityBefore, before, after, now);
      restoreChildren(tx, entry.entity_type, entityBefore, before, after, now);
      restoreSnapshotLines(tx, entry.entity_type, entityBefore, before, now);
    }
  } else if (entry.action === "delete") {
    if (entry.before) undelete(tx, desc, entityBefore, entry.before, now);
  }
  const entityAfter = loadEntity(tx, desc, organizationId, entry.entity_public_id);
  // An undo that brings an appointment back must not double-book its staff member (throwing rolls the undo back).
  if (desc.table === "service_appointments" && entityAfter && entityAfter.deleted_at == null && entityAfter.is_active !== 0) {
    assertStaffSlotFree(tx, {
      organizationId,
      publicId: entityAfter.public_id,
      personnelPublicId: entityAfter.personnel_public_id,
      status: entityAfter.status,
      startMs: entityAfter.scheduled_start_utc,
      endMs: entityAfter.scheduled_end_utc,
    });
  }

  recordReverse(tx, organizationId, entry, changeSource, now, entityBefore, entityAfter);
  return { reversed: true };
}

/** A draft's issue: the update that gave the document its number. */
const isIssue = (entry: ActivityEntryRow) =>
  entry.action === "update" && entry.before?.document_number == null && entry.after?.document_number != null;

/** Marks the entry undone and records the undo in History, attributed to `changeSource`. */
function recordReverse(
  tx: LocalDb,
  organizationId: string,
  entry: ActivityEntryRow,
  changeSource: ChangeSource,
  now: number,
  entityBefore: Row | null,
  entityAfter: Row | null,
) {
  tx.run(sql`UPDATE activity_log SET reversed_at = ${now} WHERE id = ${entry.id} AND reversed_at IS NULL`);
  tx.run(sql`
    INSERT INTO activity_log
      (id, organization_id, created_at, change_source, action, entity_type, entity_public_id,
       entity_label, before, after, client_mutation_id, reversal_of_id)
    VALUES (${crypto.randomUUID()}, ${organizationId}, ${now}, ${changeSource}, 'reverse', ${entry.entity_type},
      ${entry.entity_public_id}, ${entry.entity_label}, ${bindable(entityBefore)}, ${bindable(entityAfter)},
      ${`reverse:${entry.id}`}, ${entry.id})
    ON CONFLICT DO NOTHING`);
}
