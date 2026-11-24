// Reversal engine for the Operations → History page. Undoes a previously logged
// business action, with referential-integrity safety: reversing the CREATE of an
// entity is BLOCKED while other rows still reference it (they would be orphaned —
// e.g. a sale that still needs its customer, or a booking with a submitted tax
// record). Updates restore the changed fields to their prior values; deletes
// un-tombstone the row.
//
// Operates on the Neon Pool with raw, parametrized SQL (table/column identifiers
// come only from ENTITY_REGISTRY — a fixed allow-list, never user input). The
// inverse + bookkeeping run inside one transaction.
import type { Pool, PoolClient } from "@neondatabase/serverless";
import { descriptorFor, type ActivityActor, type EntityDescriptor } from "./activity";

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

// ── schema introspection (cached per pool for the life of a request) ──────────
const columnCache = new WeakMap<Pool, Map<string, Set<string>>>();

async function columnsOf(pool: Pool, table: string): Promise<Set<string>> {
  let perPool = columnCache.get(pool);
  if (!perPool) {
    perPool = new Map();
    columnCache.set(pool, perPool);
  }
  const hit = perPool.get(table);
  if (hit) return hit;
  const { rows } = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = $1`,
    [table],
  );
  const set = new Set<string>(rows.map((r: any) => r.column_name as string));
  perPool.set(table, set);
  return set;
}

async function loadEntry(
  pool: Pool,
  organizationId: string,
  entryId: string,
): Promise<ActivityEntryRow | null> {
  const { rows } = await pool.query(
    `SELECT * FROM "activity_log" WHERE "id" = $1 AND "organization_id" = $2 LIMIT 1`,
    [entryId, organizationId],
  );
  return (rows[0] as ActivityEntryRow) ?? null;
}

async function loadEntityRow(
  // Pool OR an open transaction client — the "after" snapshot MUST be read on
  // the tx client, or it can't see the uncommitted reversal and logs a copy of
  // "before".
  pool: Pick<Pool, "query">,
  table: string,
  organizationId: string,
  publicId: string,
): Promise<Record<string, any> | null> {
  const { rows } = await pool.query(
    `SELECT * FROM "${table}" WHERE "organization_id" = $1 AND "public_id" = $2 LIMIT 1`,
    [organizationId, publicId],
  );
  return (rows[0] as Record<string, any>) ?? null;
}

/** Descriptor-aware row lookup: by public_id, or by the org singleton. */
async function loadDescEntity(
  pool: Pick<Pool, "query">,
  desc: EntityDescriptor,
  organizationId: string,
  publicId: string | null,
): Promise<Record<string, any> | null> {
  if (desc.lookup === "organizationId") {
    const { rows } = await pool.query(
      `SELECT * FROM "${desc.table}" WHERE "organization_id" = $1 LIMIT 1`,
      [organizationId],
    );
    return (rows[0] as Record<string, any>) ?? null;
  }
  if (!publicId) return null;
  return loadEntityRow(pool, desc.table, organizationId, publicId);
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

// Count live rows of one table that reference `publicId`/`uuid` via ANY of the
// given columns. The columns are OR-ed in a single query so a row matching more
// than one column (e.g. both customer_id and customer_public_id) counts ONCE.
// Matches either id form, so we don't depend on whether a column stores the
// public id or the internal uuid. Excludes tombstoned referencing rows.
async function countTableRefs(
  pool: Pool,
  table: string,
  columns: string[],
  publicId: string,
  uuid: string | null,
  extraWhere?: string,
): Promise<number> {
  const cols = await columnsOf(pool, table);
  const usable = columns.filter((c) => cols.has(c));
  if (usable.length === 0) return 0; // columns absent in this schema → no refs
  const ors = usable.map((c) => `("${c}" = $1 OR "${c}" = $2)`).join(" OR ");
  const live = cols.has("deleted_at") ? ` AND "deleted_at" IS NULL` : "";
  const extra = extraWhere ? ` AND (${extraWhere})` : "";
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM "${table}" WHERE (${ors})${live}${extra}`,
    [publicId, uuid ?? NEVER_MATCH],
  );
  return Number(rows[0]?.n ?? 0);
}

async function collectBlockers(
  pool: Pool,
  entityType: string,
  publicId: string,
  uuid: string | null,
): Promise<ReverseBlocker[]> {
  const desc = descriptorFor(entityType);
  if (!desc) return [];
  // Group reference columns by (table, label) so each referencing row is counted
  // once per reason (a single sale shouldn't count twice for its two FK columns).
  const groups = new Map<string, { table: string; label: string; columns: string[]; where?: string }>();
  for (const ref of desc.blockRefs) {
    const label = ref.label ?? ref.table;
    const key = `${ref.table}::${label}::${ref.where ?? ""}`;
    const g = groups.get(key) ?? { table: ref.table, label, columns: [], where: ref.where };
    g.columns.push(ref.column);
    groups.set(key, g);
  }
  const byLabel = new Map<string, number>();
  for (const g of groups.values()) {
    const n = await countTableRefs(pool, g.table, g.columns, publicId, uuid, g.where);
    if (n > 0) byLabel.set(g.label, (byLabel.get(g.label) ?? 0) + n);
  }
  return [...byLabel.entries()].map(([label, count]) => ({ label, count }));
}

/**
 * Dry-run analysis of whether a logged action can be reversed (no writes).
 */
export async function analyzeReverse(
  pool: Pool,
  organizationId: string,
  entryId: string,
): Promise<ReverseAnalysis> {
  const entry = await loadEntry(pool, organizationId, entryId);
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

  const desc = descriptorFor(entry.entity_type);
  const base = {
    entryId: entry.id,
    action: entry.action,
    entityType: entry.entity_type,
    entityPublicId: entry.entity_public_id,
    entityLabel: entry.entity_label,
    alreadyReversed: entry.reversed_at != null,
  };

  if (entry.reversed_at != null) {
    return { ...base, reversible: !!desc?.reversible, canReverse: false, blockers: [], reason: "already_reversed" };
  }
  if (entry.action === "reverse") {
    return { ...base, reversible: false, canReverse: false, blockers: [], reason: "is_reversal" };
  }
  if (!desc || !desc.reversible) {
    return { ...base, reversible: false, canReverse: false, blockers: [], reason: "entity_not_reversible" };
  }

  // Reverse-of-create can orphan dependents (blockRefs); selfBlock conditions
  // (received PO, invoiced RO) apply to every action.
  let blockers: ReverseBlocker[] = [];
  const current = await loadDescEntity(pool, desc, organizationId, entry.entity_public_id);
  if (entry.action === "create" && entry.entity_public_id) {
    const uuid = (current?.id as string) ?? (entry.after?.id as string) ?? null;
    blockers = await collectBlockers(pool, entry.entity_type, entry.entity_public_id, uuid);
  }
  const selfBlocker = selfBlockerFor(desc, entry, current);
  if (selfBlocker) blockers = [...blockers, selfBlocker];

  const canReverse = blockers.length === 0;
  return {
    ...base,
    reversible: true,
    canReverse,
    blockers,
    reason: canReverse ? null : "blocked",
  };
}

// ── applying the inverse ──────────────────────────────────────────────────────

const isPlainObject = (v: unknown): v is Record<string, any> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// Build a parametrized SET assignment for one column, JSON-casting objects so
// jsonb columns round-trip correctly.
function assign(col: string, value: unknown, params: unknown[]): string {
  if (isPlainObject(value) || Array.isArray(value)) {
    params.push(JSON.stringify(value));
    return `"${col}" = $${params.length}::jsonb`;
  }
  params.push(value ?? null);
  return `"${col}" = $${params.length}`;
}

async function softDeleteEntity(
  client: PoolClient,
  pool: Pool,
  desc: EntityDescriptor,
  entity: Record<string, any>,
  actor: ActivityActor,
  now: number,
): Promise<void> {
  const cols = await columnsOf(pool, desc.table);
  const publicId = entity.public_id as string;
  const uuid = (entity.id as string) ?? null;

  // Cascade owned children first.
  for (const ref of desc.cascadeRefs) {
    const childCols = await columnsOf(pool, ref.table);
    if (!childCols.has(ref.column) || !childCols.has("deleted_at")) continue;
    await client.query(
      `UPDATE "${ref.table}" SET "deleted_at" = $1, "deleted_by_user_id" = $2 ` +
        `WHERE ("${ref.column}" = $3 OR "${ref.column}" = $4) AND "deleted_at" IS NULL`,
      [now, actor.userId ?? null, publicId, uuid ?? NEVER_MATCH],
    );
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  sets.push(assign("deleted_at", now, params));
  sets.push(assign("deleted_by_user_id", actor.userId ?? null, params));
  if (cols.has("is_active")) sets.push(assign("is_active", false, params));
  if (cols.has("version")) sets.push(`"version" = COALESCE("version", 1) + 1`);
  if (cols.has("updated_at")) sets.push(assign("updated_at", now, params));
  if (cols.has("updated_by_user_id")) sets.push(assign("updated_by_user_id", actor.userId ?? null, params));
  params.push(entity.id);
  await client.query(
    `UPDATE "${desc.table}" SET ${sets.join(", ")} WHERE "id" = $${params.length}`,
    params,
  );
}

async function restoreUpdatedFields(
  client: PoolClient,
  pool: Pool,
  table: string,
  entity: Record<string, any>,
  before: Record<string, any>,
  after: Record<string, any> | null,
  actor: ActivityActor,
  now: number,
): Promise<void> {
  const cols = await columnsOf(pool, table);
  const sets: string[] = [];
  const params: unknown[] = [];
  // Restore only the fields THIS action changed (before≠after), leaving later
  // unrelated edits intact.
  for (const [col, beforeVal] of Object.entries(before)) {
    if (META_COLS.has(col) || !cols.has(col)) continue;
    const afterVal = after ? after[col] : undefined;
    if (after && JSON.stringify(afterVal) === JSON.stringify(beforeVal)) continue;
    sets.push(assign(col, beforeVal, params));
  }
  if (sets.length === 0) return; // nothing changed → nothing to restore
  if (cols.has("version")) sets.push(`"version" = COALESCE("version", 1) + 1`);
  if (cols.has("updated_at")) sets.push(assign("updated_at", now, params));
  if (cols.has("updated_by_user_id")) sets.push(assign("updated_by_user_id", actor.userId ?? null, params));
  params.push(entity.id);
  await client.query(
    `UPDATE "${table}" SET ${sets.join(", ")} WHERE "id" = $${params.length}`,
    params,
  );
}

async function undeleteEntity(
  client: PoolClient,
  pool: Pool,
  table: string,
  entity: Record<string, any> | null,
  before: Record<string, any>,
  actor: ActivityActor,
  now: number,
): Promise<void> {
  const cols = await columnsOf(pool, table);
  if (entity) {
    const sets: string[] = [];
    const params: unknown[] = [];
    sets.push(`"deleted_at" = NULL`);
    sets.push(`"deleted_by_user_id" = NULL`);
    if (cols.has("is_active")) sets.push(assign("is_active", true, params));
    if (cols.has("version")) sets.push(`"version" = COALESCE("version", 1) + 1`);
    if (cols.has("updated_at")) sets.push(assign("updated_at", now, params));
    if (cols.has("updated_by_user_id")) sets.push(assign("updated_by_user_id", actor.userId ?? null, params));
    params.push(entity.id);
    await client.query(
      `UPDATE "${table}" SET ${sets.join(", ")} WHERE "id" = $${params.length}`,
      params,
    );
    return;
  }
  // Row was hard-removed — reinsert from the pre-delete snapshot.
  const insertCols: string[] = [];
  const placeholders: string[] = [];
  const params: unknown[] = [];
  for (const [col, val] of Object.entries(before)) {
    if (!cols.has(col)) continue;
    insertCols.push(`"${col}"`);
    if (col === "deleted_at" || col === "deleted_by_user_id") {
      placeholders.push("NULL");
      continue;
    }
    if (isPlainObject(val) || Array.isArray(val)) {
      params.push(JSON.stringify(val));
      placeholders.push(`$${params.length}::jsonb`);
    } else {
      params.push(val ?? null);
      placeholders.push(`$${params.length}`);
    }
  }
  await client.query(
    `INSERT INTO "${table}" (${insertCols.join(", ")}) VALUES (${placeholders.join(", ")}) ON CONFLICT DO NOTHING`,
    params,
  );
}

// ── entity-specific reversal strategies ─────────────────────────────────────
// Entities whose inverse is more than a single-row restore. Strategies run on
// the SAME transaction client as the engine's bookkeeping and either fully
// apply the inverse or throw (rolling everything back).

interface StrategyCtx {
  client: PoolClient;
  pool: Pool;
  organizationId: string;
  entry: ActivityEntryRow;
  desc: EntityDescriptor;
  entityBefore: Record<string, any> | null;
  actor: ActivityActor;
  now: number;
}

const MOV_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
function randomPublicId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let suffix = "";
  for (let i = 0; i < 8; i += 1) suffix += MOV_CHARS[bytes[i] % MOV_CHARS.length];
  return `${prefix}-${suffix}`;
}

/** Insert a stock movement + bump the item's stock, all on the tx client. */
async function applyStockDelta(
  ctx: StrategyCtx,
  inventoryItemPublicId: string,
  delta: number,
  referenceType: string,
  referenceId: string,
  note: string,
): Promise<void> {
  if (!Number.isFinite(delta) || delta === 0) return;
  const { rows } = await ctx.client.query(
    `SELECT * FROM "inventory_items" WHERE "organization_id" = $1 AND "public_id" = $2 LIMIT 1`,
    [ctx.organizationId, inventoryItemPublicId],
  );
  const inv = rows[0] as Record<string, any> | undefined;
  if (!inv) throw new Error(`Inventory item ${inventoryItemPublicId} is missing`);
  // Unit tracking (strict): this generic raw-SQL delta can't move the serial/
  // lot register with the stock, so reversals touching tracked items are
  // blocked — correct tracked stock with a movement carrying detail instead.
  // (Customer-sale reversals DO restock registers exactly — they go through
  // applyCustomerSaleStockImpacts, not this helper.)
  if (inv.tracking_mode === "serial" || inv.tracking_mode === "lot") {
    throw new Error(
      `"${inv.item_name}" is serial/lot-tracked — reverse its stock with a movement carrying serial/lot detail`,
    );
  }
  const stockBefore = Number(inv.current_stock ?? 0);
  const stockAfter = Math.round((stockBefore + delta) * 1000) / 1000;
  if (delta < 0 && inv.track_stock !== false && inv.allow_negative_stock !== true && stockAfter < 0) {
    throw new Error(`Insufficient stock for "${inv.item_name}" to reverse this action`);
  }
  await ctx.client.query(
    `UPDATE "inventory_items" SET "current_stock" = $1, "version" = COALESCE("version",1)+1,
       "updated_at" = $2, "updated_by_user_id" = $3 WHERE "id" = $4`,
    [stockAfter, ctx.now, ctx.actor.userId ?? null, inv.id],
  );
  await ctx.client.query(
    `INSERT INTO "inventory_stock_movements"
       ("id","organization_id","public_id","inventory_item_id","movement_type","quantity",
        "stock_before","stock_after","unit_cost","reference_type","reference_id","notes",
        "created_at","sync_id","version","updated_by_user_id","performed_by_user_id")
     VALUES ($1,$2,$3,$4,'adjustment',$5,$6,$7,$8,$9,$10,$11,$12,$3,1,$13,$13)`,
    [
      crypto.randomUUID(),
      ctx.organizationId,
      randomPublicId("MOV"),
      inventoryItemPublicId,
      delta,
      stockBefore,
      stockAfter,
      inv.cost_price ?? null,
      referenceType,
      referenceId,
      note,
      ctx.now,
      ctx.actor.userId ?? null,
    ],
  );
}

// Snapshot item/impact entries are stored with camelCase keys (raw drizzle
// rows embedded in the log's jsonb) — read both spellings defensively.
const pick = (o: Record<string, any>, camel: string): any =>
  o?.[camel] ?? o?.[camel.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)];

interface SnapshotImpact {
  publicId: string;
  customerSaleItemId: string;
  inventoryItemId: string;
  quantityConsumed: number;
  impactSource?: string | null;
  sourceProductServiceId?: string | null;
  sourceProductServicePublicId?: string | null;
  notes?: string | null;
}

const snapshotImpacts = (snap: Record<string, any> | null): SnapshotImpact[] =>
  (Array.isArray(snap?.stock_impacts) ? snap!.stock_impacts : Array.isArray(snap?.stockImpacts) ? snap!.stockImpacts : [])
    .map((i: Record<string, any>) => ({
      publicId: pick(i, "publicId"),
      customerSaleItemId: pick(i, "customerSaleItemId"),
      inventoryItemId: pick(i, "inventoryItemId"),
      quantityConsumed: Number(pick(i, "quantityConsumed") ?? 0),
      impactSource: pick(i, "impactSource") ?? "reversal",
      sourceProductServiceId: pick(i, "sourceProductServiceId") ?? null,
      sourceProductServicePublicId: pick(i, "sourceProductServicePublicId") ?? null,
      notes: pick(i, "notes") ?? null,
    }))
    .filter((i: SnapshotImpact) => i.publicId && i.inventoryItemId && i.quantityConsumed > 0);

const snapshotItems = (snap: Record<string, any> | null): Record<string, any>[] =>
  Array.isArray(snap?.items) ? snap!.items : [];

/** Tombstone every LIVE impact row of a sale and give the stock back. */
async function reverseLiveSaleImpacts(ctx: StrategyCtx, salePublicId: string, note: string): Promise<void> {
  const { rows } = await ctx.client.query(
    `SELECT "inventory_item_id", SUM("quantity_consumed")::float AS qty
       FROM "customer_sale_item_stock_impacts"
      WHERE "organization_id" = $1 AND "customer_sale_id" = $2 AND "deleted_at" IS NULL
      GROUP BY 1`,
    [ctx.organizationId, salePublicId],
  );
  for (const r of rows as Array<{ inventory_item_id: string; qty: number }>) {
    await applyStockDelta(ctx, r.inventory_item_id, Number(r.qty), "reversal", ctx.entry.id, note);
  }
  await ctx.client.query(
    `UPDATE "customer_sale_item_stock_impacts"
        SET "deleted_at" = $1, "deleted_by_user_id" = $2, "version" = COALESCE("version",1)+1
      WHERE "organization_id" = $3 AND "customer_sale_id" = $4 AND "deleted_at" IS NULL`,
    [ctx.now, ctx.actor.userId ?? null, ctx.organizationId, salePublicId],
  );
}

/** Recreate/un-tombstone impact rows from a snapshot and consume the stock. */
async function restoreSaleImpacts(ctx: StrategyCtx, salePublicId: string, impacts: SnapshotImpact[], note: string): Promise<void> {
  for (const imp of impacts) {
    await applyStockDelta(ctx, imp.inventoryItemId, -imp.quantityConsumed, "reversal", ctx.entry.id, note);
    const res = await ctx.client.query(
      `UPDATE "customer_sale_item_stock_impacts"
          SET "deleted_at" = NULL, "deleted_by_user_id" = NULL,
              "quantity_consumed" = $1, "customer_sale_item_id" = $2,
              "inventory_item_id" = $3, "version" = COALESCE("version",1)+1
        WHERE "organization_id" = $4 AND "public_id" = $5`,
      [imp.quantityConsumed, imp.customerSaleItemId, imp.inventoryItemId, ctx.organizationId, imp.publicId],
    );
    if ((res.rowCount ?? 0) === 0) {
      await ctx.client.query(
        `INSERT INTO "customer_sale_item_stock_impacts"
           ("id","organization_id","public_id","customer_sale_id","customer_sale_item_id",
            "inventory_item_id","quantity_consumed","impact_source","source_product_service_id",
            "source_product_service_public_id","notes","created_at","sync_id","version")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$3,1)
         ON CONFLICT DO NOTHING`,
        [
          crypto.randomUUID(), ctx.organizationId, imp.publicId, salePublicId,
          imp.customerSaleItemId, imp.inventoryItemId, imp.quantityConsumed,
          imp.impactSource ?? "reversal", imp.sourceProductServiceId, imp.sourceProductServicePublicId,
          imp.notes, ctx.now,
        ],
      );
    }
  }
}

/** Restore sale line rows to their snapshot values (un-tombstoned). */
async function restoreSaleItems(ctx: StrategyCtx, salePublicId: string, items: Record<string, any>[]): Promise<void> {
  for (const item of items) {
    const publicId = pick(item, "publicId");
    if (!publicId) continue;
    const vals = [
      pick(item, "productServiceId") ?? null,
      pick(item, "productServicePublicId") ?? null,
      pick(item, "templatePublicId") ?? null,
      Number(pick(item, "quantity") ?? 0),
      Number(pick(item, "unitPrice") ?? 0),
      Number(pick(item, "discountAmount") ?? 0),
      Number(pick(item, "lineTotal") ?? 0),
      pick(item, "vatRate") != null ? Number(pick(item, "vatRate")) : null,
      pick(item, "notes") ?? null,
      pick(item, "name") ?? null,
      pick(item, "unitLabel") ?? null,
      pick(item, "categoryCode") ?? null,
      pick(item, "categoryLabel") ?? null,
    ];
    const res = await ctx.client.query(
      `UPDATE "customer_sale_items" SET
          "customer_sale_id" = $1, "product_service_id" = $2, "product_service_public_id" = $3,
          "template_public_id" = $4, "quantity" = $5, "unit_price" = $6, "discount_amount" = $7,
          "line_total" = $8, "vat_rate" = $9, "notes" = $10, "name" = $11, "unit_label" = $12,
          "category_code" = $13, "category_label" = $14,
          "deleted_at" = NULL, "deleted_by_user_id" = NULL, "version" = COALESCE("version",1)+1,
          "updated_at" = $15, "updated_by_user_id" = $16
        WHERE "organization_id" = $17 AND "public_id" = $18`,
      [salePublicId, ...vals, ctx.now, ctx.actor.userId ?? null, ctx.organizationId, publicId],
    );
    if ((res.rowCount ?? 0) === 0) {
      await ctx.client.query(
        `INSERT INTO "customer_sale_items"
           ("id","organization_id","public_id","customer_sale_id","product_service_id",
            "product_service_public_id","template_public_id","quantity","unit_price",
            "discount_amount","line_total","vat_rate","notes","name","unit_label",
            "category_code","category_label","created_at","sync_id","version")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$3,1)
         ON CONFLICT DO NOTHING`,
        [crypto.randomUUID(), ctx.organizationId, publicId, salePublicId, ...vals, ctx.now],
      );
    }
  }
}

/** Tombstone the sale's live line rows. */
async function tombstoneSaleItems(ctx: StrategyCtx, salePublicId: string): Promise<void> {
  await ctx.client.query(
    `UPDATE "customer_sale_items"
        SET "deleted_at" = $1, "deleted_by_user_id" = $2, "version" = COALESCE("version",1)+1
      WHERE "organization_id" = $3 AND "customer_sale_id" = $4 AND "deleted_at" IS NULL`,
    [ctx.now, ctx.actor.userId ?? null, ctx.organizationId, salePublicId],
  );
}

/** Adjust customer running totals (mirrors applyCustomerDelta + segment rules). */
async function applyCustomerTotalsDelta(
  ctx: StrategyCtx,
  customerPublicId: string | null | undefined,
  amountDelta: number,
  visitDelta: number,
): Promise<void> {
  if (!customerPublicId || (amountDelta === 0 && visitDelta === 0)) return;
  await ctx.client.query(
    `UPDATE "customers" SET
        "total_purchases" = GREATEST(0, COALESCE("total_purchases",0) + $1),
        "total_visits" = GREATEST(0, COALESCE("total_visits",0) + $2),
        "average_purchase_value" = CASE
          WHEN GREATEST(0, COALESCE("total_visits",0) + $2) > 0
          THEN GREATEST(0, COALESCE("total_purchases",0) + $1) / GREATEST(0, COALESCE("total_visits",0) + $2)
          ELSE 0 END,
        "customer_segment" = CASE
          WHEN GREATEST(0, COALESCE("total_visits",0) + $2) <= 0 THEN 'new'
          WHEN GREATEST(0, COALESCE("total_purchases",0) + $1) > 1000 THEN 'vip'
          WHEN GREATEST(0, COALESCE("total_visits",0) + $2) >= 5 THEN 'regular'
          ELSE 'new' END,
        "version" = COALESCE("version",1)+1, "updated_at" = $3, "updated_by_user_id" = $4
      WHERE "organization_id" = $5 AND "public_id" = $6`,
    [amountDelta, visitDelta, ctx.now, ctx.actor.userId ?? null, ctx.organizationId, customerPublicId],
  );
}

type ReversalStrategy = (ctx: StrategyCtx) => Promise<void>;

const REVERSAL_STRATEGIES: Record<string, ReversalStrategy> = {
  // A numbered legal document is never deleted: reverse-of-create CANCELS it,
  // keeping the series unbroken. Updates/deletes restore generically.
  invoice: async (ctx) => {
    const { entry, entityBefore } = ctx;
    if (entry.action === "create") {
      if (!entityBefore || entityBefore.cancelled_at != null) return; // gone/already cancelled
      await ctx.client.query(
        `UPDATE "invoices" SET "cancelled_at" = $1, "cancelled_by_user_id" = $2,
            "version" = COALESCE("version",1)+1, "updated_at" = $1, "updated_by_user_id" = $2
          WHERE "id" = $3`,
        [ctx.now, ctx.actor.userId ?? null, entityBefore.id],
      );
      return;
    }
    if (entry.action === "update" && entityBefore && entry.before) {
      await restoreUpdatedFields(ctx.client, ctx.pool, ctx.desc.table, entityBefore, entry.before, entry.after, ctx.actor, ctx.now);
      return;
    }
    if (entry.action === "delete" && entry.before) {
      await undeleteEntity(ctx.client, ctx.pool, ctx.desc.table, entityBefore, entry.before, ctx.actor, ctx.now);
    }
  },

  // Stock changes reverse via a compensating adjustment movement (stock history
  // stays append-only); every other field restores normally.
  inventory_item: async (ctx) => {
    const { entry, entityBefore } = ctx;
    if (entry.action === "update" && entityBefore && entry.before) {
      const beforeStock = Number(entry.before.current_stock);
      const afterStock = Number(entry.after ? entry.after.current_stock : NaN);
      if (Number.isFinite(beforeStock) && Number.isFinite(afterStock) && beforeStock !== afterStock) {
        await applyStockDelta(
          ctx,
          entityBefore.public_id,
          beforeStock - afterStock,
          "reversal",
          entry.id,
          "History reversal — compensating adjustment",
        );
      }
      const beforeSansStock = { ...entry.before };
      delete beforeSansStock.current_stock;
      const afterSansStock = entry.after ? { ...entry.after } : null;
      if (afterSansStock) delete afterSansStock.current_stock;
      await restoreUpdatedFields(ctx.client, ctx.pool, ctx.desc.table, entityBefore, beforeSansStock, afterSansStock, ctx.actor, ctx.now);
      return;
    }
    if (entry.action === "create") {
      if (entityBefore && entityBefore.deleted_at == null) {
        await softDeleteEntity(ctx.client, ctx.pool, ctx.desc, entityBefore, ctx.actor, ctx.now);
      }
      return;
    }
    if (entry.action === "delete" && entry.before) {
      await undeleteEntity(ctx.client, ctx.pool, ctx.desc.table, entityBefore, entry.before, ctx.actor, ctx.now);
    }
  },

  // Full sale reversal: lines + stock impacts + customer totals move together.
  customer_sale: async (ctx) => {
    const { entry, entityBefore } = ctx;
    const salePub = entry.entity_public_id!;
    if (entry.action === "create") {
      if (!entityBefore || entityBefore.deleted_at != null) return;
      await reverseLiveSaleImpacts(ctx, salePub, "History reversal of sale");
      await tombstoneSaleItems(ctx, salePub);
      await softDeleteEntity(ctx.client, ctx.pool, ctx.desc, entityBefore, ctx.actor, ctx.now);
      await applyCustomerTotalsDelta(ctx, entityBefore.customer_public_id, -Number(entityBefore.amount ?? 0), -1);
      return;
    }
    if (entry.action === "delete" && entry.before) {
      await undeleteEntity(ctx.client, ctx.pool, ctx.desc.table, entityBefore, entry.before, ctx.actor, ctx.now);
      await restoreSaleItems(ctx, salePub, snapshotItems(entry.before));
      await restoreSaleImpacts(ctx, salePub, snapshotImpacts(entry.before), "History restore of deleted sale");
      const beforeAmount = Number(entry.before.amount ?? 0);
      await applyCustomerTotalsDelta(ctx, (entry.before.customer_public_id as string) ?? entityBefore?.customer_public_id, beforeAmount, 1);
      return;
    }
    if (entry.action === "update" && entityBefore && entry.before) {
      // Undo the current state's stock, restore the snapshot's lines + stock,
      // put the sale row's changed fields back, and settle customer totals.
      await reverseLiveSaleImpacts(ctx, salePub, "History reversal of sale update");
      await tombstoneSaleItems(ctx, salePub);
      await restoreSaleItems(ctx, salePub, snapshotItems(entry.before));
      await restoreSaleImpacts(ctx, salePub, snapshotImpacts(entry.before), "History reversal of sale update");
      const beforeSansEmbeds = { ...entry.before };
      delete beforeSansEmbeds.items;
      delete beforeSansEmbeds.stock_impacts;
      delete (beforeSansEmbeds as Record<string, any>).stockImpacts;
      const afterSansEmbeds = entry.after ? { ...entry.after } : null;
      if (afterSansEmbeds) {
        delete afterSansEmbeds.items;
        delete afterSansEmbeds.stock_impacts;
        delete (afterSansEmbeds as Record<string, any>).stockImpacts;
      }
      await restoreUpdatedFields(ctx.client, ctx.pool, ctx.desc.table, entityBefore, beforeSansEmbeds, afterSansEmbeds, ctx.actor, ctx.now);
      const beforeAmount = Number(entry.before.amount ?? 0);
      const afterAmount = Number(entry.after ? entry.after.amount : entityBefore.amount ?? 0);
      // Customer may also have changed between before/after — settle both sides.
      const beforeCustomer = (entry.before.customer_public_id as string) ?? null;
      const afterCustomer = ((entry.after?.customer_public_id as string) ?? entityBefore.customer_public_id) ?? null;
      if (beforeCustomer === afterCustomer) {
        await applyCustomerTotalsDelta(ctx, beforeCustomer, beforeAmount - afterAmount, 0);
      } else {
        await applyCustomerTotalsDelta(ctx, afterCustomer, -afterAmount, -1);
        await applyCustomerTotalsDelta(ctx, beforeCustomer, beforeAmount, 1);
      }
    }
  },
};

export interface ReverseResult {
  reversed: boolean;
  alreadyReversed?: boolean;
  blockers?: ReverseBlocker[];
  reason?: string;
}

/**
 * Apply the inverse of a logged action. Idempotent: re-reversing an
 * already-reversed entry is a no-op. Returns a reason string the RPC layer maps
 * to HTTP codes; never partially applies (single transaction).
 */
export async function applyReverse(
  pool: Pool,
  organizationId: string,
  entryId: string,
  actor: ActivityActor,
  now: number = Date.now(),
): Promise<ReverseResult> {
  const entry = await loadEntry(pool, organizationId, entryId);
  if (!entry) return { reversed: false, reason: "not_found" };
  if (entry.reversed_at != null) return { reversed: false, alreadyReversed: true };
  if (entry.action === "reverse") return { reversed: false, reason: "is_reversal" };

  const desc = descriptorFor(entry.entity_type);
  if (!desc || !desc.reversible) return { reversed: false, reason: "entity_not_reversible" };
  if (!entry.entity_public_id && desc.lookup !== "organizationId") {
    return { reversed: false, reason: "no_entity" };
  }

  // Re-check blockers (state may have changed since analyze).
  {
    const current = await loadDescEntity(pool, desc, organizationId, entry.entity_public_id);
    const selfBlocker = selfBlockerFor(desc, entry, current);
    if (selfBlocker) return { reversed: false, blockers: [selfBlocker], reason: "blocked" };
  }
  if (entry.action === "create" && entry.entity_public_id) {
    const current = await loadEntityRow(pool, desc.table, organizationId, entry.entity_public_id);
    const uuid = (current?.id as string) ?? (entry.after?.id as string) ?? null;
    const blockers = await collectBlockers(pool, entry.entity_type, entry.entity_public_id, uuid);
    if (blockers.length > 0) return { reversed: false, blockers, reason: "blocked" };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const entityBefore = await loadDescEntity(client, desc, organizationId, entry.entity_public_id);

    const strategy = REVERSAL_STRATEGIES[entry.entity_type];
    if (strategy) {
      await strategy({ client, pool, organizationId, entry, desc, entityBefore, actor, now });
    } else if (entry.action === "create") {
      if (entityBefore && entityBefore.deleted_at == null) {
        await softDeleteEntity(client, pool, desc, entityBefore, actor, now);
      }
      // already gone / already tombstoned → inverse is a no-op
    } else if (entry.action === "update") {
      if (entityBefore && entry.before) {
        await restoreUpdatedFields(client, pool, desc.table, entityBefore, entry.before, entry.after, actor, now);
      }
    } else if (entry.action === "delete") {
      if (entry.before) {
        await undeleteEntity(client, pool, desc.table, entityBefore, entry.before, actor, now);
      }
    }

    const entityAfter = await loadDescEntity(client, desc, organizationId, entry.entity_public_id);

    // Mark the original entry reversed.
    await client.query(
      `UPDATE "activity_log" SET "reversed_at" = $1, "reversed_by_user_id" = $2 WHERE "id" = $3 AND "reversed_at" IS NULL`,
      [now, actor.userId ?? null, entry.id],
    );

    // Log the reversal itself (idempotent on the unique cmid index). `id` must be
    // supplied explicitly — the schema's pk() default is Drizzle-level, not a DB
    // default, so raw SQL inserts have no server-side fallback.
    await client.query(
      `INSERT INTO "activity_log"
         ("id","organization_id","created_at","actor_user_id","actor_name","action",
          "entity_type","entity_public_id","entity_label","before","after",
          "client_mutation_id","reversal_of_id")
       VALUES ($1,$2,$3,$4,$5,'reverse',$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12)
       ON CONFLICT ("organization_id","client_mutation_id","entity_public_id","action") DO NOTHING`,
      [
        crypto.randomUUID(),
        organizationId,
        now,
        actor.userId ?? null,
        actor.name ?? null,
        entry.entity_type,
        entry.entity_public_id,
        entry.entity_label,
        JSON.stringify(entityBefore ?? null),
        JSON.stringify(entityAfter ?? null),
        `reverse:${entry.id}`,
        entry.id,
      ],
    );

    await client.query("COMMIT");
    return { reversed: true };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
