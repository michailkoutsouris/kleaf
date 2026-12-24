// History undo on a business file. Undoing a create is blocked while other rows
// still reference the entity; an update restores the changed fields; a delete
// brings the row back. Allow-lists keep it injection-safe:
// tables come only from ENTITY_REGISTRY (./activity.ts) and columns only
// from the table's own schema (pragma_table_info), so a snapshot key becomes an
// identifier only when it names a real column, and user input never does.
// Values are bound: booleans as 0/1 and objects as JSON text, as SQLite stores them.
// It runs on the caller's write transaction, so the inverse and its History
// bookkeeping commit or roll back together.
import { roundQuantity } from "../../../src/shared/rounding";
import { actionStatuses } from "../../../src/shared/vocabulary";
import { eq, sql, type SQL, type SQLChunk } from "drizzle-orm";

import { ENTITY_TYPES, isEntityType, SNAPSHOT_META_FIELDS, type EntityType, type ImportEntityType } from "../../../src/shared/entity-types";
import { descriptorFor, ENTITY_REGISTRY, ownedBy, refersTo, type EntityDescriptor, type EntityRef } from "./activity";
import { guardWhereSql, relink } from "./deleteGuard";
import { applyCustomerDelta } from "./customer-totals";
import { invertTrackedDetail, itemTrackingMode, mergeTrackingDetails, type TrackingDetail } from "./stock";
import type { ChangeSource } from "../routes/types";
import { HttpError } from "../lib/rpc-error";
import type { LocalDb } from "./database";
import { NEXT_VERSION } from "./mutations";
import { changedSections, readProcurementSettings, restoredSections } from "./business-settings";
import { followFirstAnswer } from "./delivery-costs";
import { deleteOwnedChildren } from "./entity-store";
import { settleAfterPaymentUndo, undoRecordPayments } from "./payments";
import { assertSoldBeforeReturns, followReturn, liveReturns, returnLines } from "./sale-returns";
import { customers, saleReturns, SCHEDULE_COLUMNS } from "./schema";
import { assertStockAvailable, insertMovement } from "./stock";

type Row = Record<string, any>;

// Snapshot/meta columns never restored field-by-field on an update reversal.
const META_COLS = new Set<string>(SNAPSHOT_META_FIELDS);

interface ActivityEntryRow {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string | null;
  before: Record<string, any> | null;
  after: Record<string, any> | null;
  client_mutation_id?: string | null;
  reversed_at: number | null;
  reversal_of_id: string | null;
  reversible: number;
}

interface ReverseBlocker {
  label: string; // human kind, e.g. "sale", "appointment"
  count: number; // how many live rows still reference the entity
}

/** Why an entry is not reversed. */
type ReverseReason = "not_found" | "already_reversed" | "is_reversal" | "entity_not_reversible" | "no_entity" | "blocked";

/** What reversing an entry does, for the confirm dialog to say; an import's is named by its entity type. */
type ReverseEffect = "remove_created" | "restore_values" | "restore_deleted" | "cancel_invoice" | `undo_${ImportEntityType}`;

/** Whether reversing `entry` cancels an issued numbered document rather than soft-deleting or restoring values: a draft issued since counts as issued. */
const cancelsNumbered = (entry: ActivityEntryRow, current: Row | null) =>
  descriptorFor(entry.entity_type)?.undo === "numbered" &&
  ((entry.action === "create" && current?.document_number != null) || isIssue(entry));

function effectOf(entry: ActivityEntryRow, current: Row | null): ReverseEffect | null {
  if (cancelsNumbered(entry, current)) return "cancel_invoice";
  if (entry.action === "create") {
    if (isWhole(entry.entity_type)) return `undo_${entry.entity_type as ImportEntityType}`;
    return "remove_created";
  }
  if (entry.action === "update") return "restore_values";
  if (entry.action === "delete") return "restore_deleted";
  return null;
}

export interface ReverseAnalysis {
  entryId: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  alreadyReversed: boolean;
  reversible: boolean; // entity type supports reversal at all
  canReverse: boolean; // reversible AND not blocked AND not already reversed
  blockers: ReverseBlocker[];
  reason: ReverseReason | null; // why it can't be reversed (when canReverse is false)
  effect: ReverseEffect | null;
}

/** What a snapshot's lines say, without the ids and versions every save writes anew. */
function lineContent(entityType: string, snapshot: Row | null) {
  const content = descriptorFor(entityType)?.snapshotLines?.values ?? (({ id: _id, ...rest }: Row) => rest);
  return JSON.stringify(Array.isArray(snapshot?.items) ? snapshot.items.map((line: Row) => content(line)) : null);
}

/** The columns an edit changed (before ≠ after), but for the row's bookkeeping. */
const changedColumns = (before: Row, after: Row | null) =>
  Object.keys(before).filter((column) => !META_COLS.has(column) && JSON.stringify(after?.[column]) !== JSON.stringify(before[column]));

/** Whether an edit changed what the record sells or costs: its lines or its total. */
const changedAmounts = (entry: ActivityEntryRow) =>
  lineContent(entry.entity_type, entry.before) !== lineContent(entry.entity_type, entry.after) ||
  entry.before?.total_amount !== entry.after?.total_amount;

/** Whether an edit moved the dates of what falls due again and again: its repeat, how far it got, or its next date. */
const changedDates = (entry: ActivityEntryRow) =>
  descriptorFor(entry.entity_type)?.recurring === true &&
  SCHEDULE_COLUMNS.some((column) => JSON.stringify(entry.before?.[column]) !== JSON.stringify(entry.after?.[column]));

/**
 * An order's edit whose sums changed but whose entry keeps no lines, as 1.0.4
 * wrote them: an undo would put the old total over the new lines.
 */
const lacksItsLines = (entry: ActivityEntryRow) =>
  entry.action === "update" && entry.entity_type === "purchase_order" && entry.before?.kind === "order" && !Array.isArray(entry.before.items) &&
  (entry.before.subtotal !== entry.after?.subtotal || entry.before.tax_amount !== entry.after?.tax_amount);

const isUndoable = (entry: ActivityEntryRow) => isReversible(entry.entity_type) && Boolean(entry.reversible) && !lacksItsLines(entry);

/**
 * The record's own status as a blocker, once a dedicated action reached it (a
 * received order, an accepted quote) or while what that action did still stands
 * (goods in on an order cancelled since). An edit is blocked when it changed
 * the status, or when the record is final now or the edit changed its amounts;
 * any other edit (a payment, a note) can still be undone.
 */
function selfBlockerFor(
  db: LocalDb,
  desc: EntityDescriptor,
  entry: ActivityEntryRow,
  currentRow: Record<string, any> | null,
): ReverseBlocker | null {
  const sb = desc.selfBlock;
  if (!sb) return null;
  const reached = (status: unknown) => actionStatuses(sb.machine).includes(String(status));
  const before = entry.before?.[sb.column];
  const after = entry.after?.[sb.column];
  const current = currentRow?.[sb.column] ?? after ?? before;
  const stands = () => sb.stands !== undefined && currentRow != null && db.get(sql`SELECT 1 WHERE ${sb.stands(currentRow.public_id)}`) !== undefined;
  const blocked =
    entry.action !== "update"
      ? reached(current)
      : before !== after
        ? [before, after, current].some(reached) || stands()
        : (reached(current) || stands()) && (sb.machine.closed?.includes(String(current)) || changedAmounts(entry));
  return blocked ? { label: sb.label, count: 1 } : null;
}

export interface ReverseResult {
  reversed: boolean;
  alreadyReversed?: boolean;
  blockers?: ReverseBlocker[];
  reason?: ReverseReason;
}

/**
 * History entries that stand for a whole import or bulk change, by the entity
 * type of the records it wrote. Undoing one undoes each of those records' own
 * create or update entries written under its client mutation id, all or none.
 * An opening stock import's movements (reference "import", that id) are removed
 * rather than compensated, so it is refused while any other live movement
 * touches one of its items. A bulk change moves no stock: none stands in its
 * way, only a later change of what it changed (changesSince).
 */
const memberType = (entityType: string): EntityType | undefined => {
  const entry = isEntityType(entityType) ? ENTITY_TYPES[entityType] : undefined;
  return entry && "imports" in entry ? entry.imports : entry && "changes" in entry ? entry.changes : undefined;
};
const isWhole = (entityType: string) => memberType(entityType) !== undefined;
/** Whether `entry` stands for an import that recorded stock: an import creates, a bulk change updates. */
const importedStock = (entry: ActivityEntryRow) => entry.action === "create" && descriptorFor(memberType(entry.entity_type)!)?.undo === "compensateStock";

/** Whether History offers an undo for this entity type on a business file. */
export const isReversible = (entityType: string) =>
  isWhole(entityType) || Boolean(descriptorFor(entityType)?.reversible);

const list = (parts: SQLChunk[]) => sql.join(parts, sql.raw(", "));

const bindable = (value: unknown) =>
  typeof value === "boolean" ? Number(value) : value !== null && typeof value === "object" ? JSON.stringify(value) : (value ?? null);

const columnsOf = (db: LocalDb, table: string) =>
  new Set(db.all<{ name: string }>(sql`SELECT name FROM pragma_table_info(${table})`).map((c) => c.name));

/** version + 1 and the update stamp, for the columns this table has. */
const touched = (columns: Set<string>, now: number): SQL[] => [
  ...(columns.has("version") ? [sql`"version" = ${NEXT_VERSION}`] : []),
  ...(columns.has("updated_at") ? [sql`"updated_at" = ${now}`] : []),
];

function loadEntry(db: LocalDb, entryId: string): ActivityEntryRow | null {
  const row = db.get<Row>(sql`SELECT * FROM activity_log WHERE id = ${entryId} LIMIT 1`);
  if (!row) return null;
  const parse = (text: string | null) => (text == null ? null : JSON.parse(text));
  return { ...row, before: parse(row.before), after: parse(row.after) } as ActivityEntryRow;
}

function loadEntity(db: LocalDb, desc: EntityDescriptor, publicId: string | null): Row | null {
  if (desc.lookup === "singleton") {
    return db.get<Row>(sql`SELECT * FROM ${sql.identifier(desc.table)} LIMIT 1`) ?? null;
  }
  if (!publicId) return null;
  return (
    db.get<Row>(sql`
      SELECT * FROM ${sql.identifier(desc.table)} WHERE public_id = ${publicId} LIMIT 1`) ?? null
  );
}

/** Live rows that still reference the entity, by blocker label. */
function collectBlockers(db: LocalDb, desc: EntityDescriptor, publicId: string, deleted: boolean): ReverseBlocker[] {
  const groups = new Map<string, { table: string; label: string; refs: EntityRef[]; where?: string }>();
  for (const ref of desc.blockRefs) {
    if (deleted && ref.whileLive) continue;
    const label = ref.label ?? ref.table;
    const key = `${ref.table}::${label}::${ref.where ?? ""}`;
    const group = groups.get(key) ?? { table: ref.table, label, refs: [], where: ref.where };
    group.refs.push(ref);
    groups.set(key, group);
  }
  const byLabel = new Map<string, number>();
  for (const group of groups.values()) {
    const columns = columnsOf(db, group.table);
    const refers = sql.join(
      group.refs.map((ref) => refersTo(ref, publicId)),
      sql.raw(" OR "),
    );
    const live = columns.has("deleted_at") ? sql` AND "deleted_at" IS NULL` : sql``;
    const extra = group.where ? sql.raw(` AND (${group.where})`) : sql``;
    const n = db.get<{ n: number }>(sql`SELECT count(*) AS n FROM ${sql.identifier(group.table)} WHERE (${refers})${live}${extra}`)?.n ?? 0;
    if (n > 0) byLabel.set(group.label, (byLabel.get(group.label) ?? 0) + n);
  }
  return [...byLabel.entries()].map(([label, count]) => ({ label, count }));
}

function blockersFor(db: LocalDb, desc: EntityDescriptor, entry: ActivityEntryRow, current: Row | null) {
  let blockers: ReverseBlocker[] = [];
  if (entry.action === "create" && entry.entity_id) {
    blockers = collectBlockers(db, desc, entry.entity_id, current?.deleted_at != null);
  }
  const self = selfBlockerFor(db, desc, entry, current);
  if (self) blockers.push(self);
  // An edit put back on a deleted record would not add up with what its deletion gave back, nor with its payments.
  if (entry.action === "update" && current?.deleted_at != null) blockers.push({ label: "Deletion of this record", count: 1 });
  const amounts = laterChanges(db, entry, changedAmounts);
  if (amounts > 0) blockers.push({ label: "Later change to its amounts", count: amounts });
  const dates = laterChanges(db, entry, changedDates);
  if (dates > 0) blockers.push({ label: "Later change to its due dates", count: dates });
  // What came back was worked out from the lines as they are.
  const back = entry.entity_type === "customer_sale" && entry.action === "update" && changedAmounts(entry) ? liveReturns(db, entry.entity_id!).length : 0;
  if (back > 0) blockers.push({ label: "Return", count: back });
  return blockers;
}

/**
 * How many edits since then changed again what this one did (its lines or total,
 * or its due dates) and still stand; none when it changed no such thing. Those are
 * undone first: an older one's lines and sums put back under them would no longer
 * add up (nor would the customer's purchases), and its dates would bill a period
 * twice or leave one out.
 */
function laterChanges(db: LocalDb, entry: ActivityEntryRow, changed: (edit: ActivityEntryRow) => boolean) {
  if (entry.action !== "update" || !changed(entry)) return 0;
  return db
    .all<{ id: string }>(sql`
      SELECT id FROM activity_log
      WHERE entity_type = ${entry.entity_type} AND entity_id = ${entry.entity_id} AND action = 'update' AND reversed_at IS NULL
        AND rowid > (SELECT rowid FROM activity_log WHERE id = ${entry.id})`)
    .filter(({ id }) => changed(loadEntry(db, id)!)).length;
}

const LATER_CHANGE = "Later change to the same values";

/**
 * What changed one of a bulk change's records since, in a field it changed: changes are undone newest
 * first, and never over a value set since. Blocker labels by the change that stands in the way, so a
 * later bulk change of 300 records is one to undo, not 300. A single record's own edits are undone in
 * any order.
 */
function changesSince(db: LocalDb, { id, entity_type, entity_id, before, after }: ActivityEntryRow, current: Row | null): Array<[string, string]> {
  const columns = changedColumns(before!, after);
  const changedAgain = columns.map((column) => sql`json_extract(before, ${`$.${column}`}) IS NOT json_extract(after, ${`$.${column}`})`);
  const edits = db.all<{ change: string }>(sql`
    SELECT coalesce(client_mutation_id, id) AS change FROM activity_log
    WHERE entity_type = ${entity_type} AND entity_id = ${entity_id} AND action = 'update' AND reversed_at IS NULL
      AND rowid > (SELECT rowid FROM activity_log WHERE id = ${id}) AND (${sql.join(changedAgain, sql.raw(" OR "))})`);
  if (edits.length > 0) return edits.map(({ change }) => [change, LATER_CHANGE]);
  // No edit of the record says why its value is another: what it named was deleted, or an edit from before was undone.
  return columns
    .filter((column) => current?.[column] !== bindable(after?.[column]))
    .map((column) => (current?.[column] == null && column.endsWith("_id") ? [after?.[column], "Deletion of the category or supplier it set"] : [id, LATER_CHANGE]));
}

/** The not-yet-undone entries of an import or a bulk change, and what blocks undoing any of them (counts added up by label). */
function membersOf(db: LocalDb, entry: ActivityEntryRow) {
  const type = memberType(entry.entity_type)!;
  const desc = descriptorFor(type)!;
  const members = db
    .all<{ id: string }>(sql`
      SELECT id FROM activity_log
      WHERE client_mutation_id = ${entry.client_mutation_id}
        AND entity_type = ${type} AND action IN ('create', 'update') AND reversed_at IS NULL`)
    .map(({ id }) => loadEntry(db, id)!);
  const counts = new Map<string, number>();
  const since = new Map<string, string>();
  for (const member of members) {
    const current = loadEntity(db, desc, member.entity_id);
    const blockers = blockersFor(db, desc, member, current);
    if (importedStock(entry)) {
      const later = db.get<{ n: number }>(sql`
          SELECT count(*) AS n FROM inventory_stock_movements
          WHERE inventory_item_id = ${member.entity_id} AND deleted_at IS NULL
            AND NOT (reference_type = 'import' AND reference_id = ${entry.client_mutation_id})`)?.n ?? 0;
      if (later > 0) blockers.push({ label: "stock movement", count: later });
    }
    if (entry.action === "update") for (const [change, label] of changesSince(db, member, current)) since.set(change, label);
    for (const { label, count } of blockers) counts.set(label, (counts.get(label) ?? 0) + count);
  }
  for (const label of since.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
  return { members, blockers: [...counts].map(([label, count]) => ({ label, count })) };
}

/** Dry run: can this History entry be undone, and what blocks it. No writes. */
export function analyzeReverse(db: LocalDb, entryId: string): ReverseAnalysis {
  const entry = loadEntry(db, entryId);
  if (!entry) {
    return {
      entryId,
      action: "",
      entityType: "",
      entityId: null,
      entityLabel: null,
      alreadyReversed: false,
      reversible: false,
      canReverse: false,
      blockers: [],
      reason: "not_found",
      effect: null,
    };
  }
  const desc = descriptorFor(entry.entity_type);
  const current = desc ? loadEntity(db, desc, entry.entity_id) : null;
  const base = {
    entryId: entry.id,
    action: entry.action,
    entityType: entry.entity_type,
    entityId: entry.entity_id,
    entityLabel: entry.entity_label,
    alreadyReversed: entry.reversed_at != null,
    effect: effectOf(entry, current),
  };
  const reversible = isUndoable(entry);
  if (entry.reversed_at != null) return { ...base, reversible, canReverse: false, blockers: [], reason: "already_reversed" };
  if (entry.action === "reverse") return { ...base, reversible: false, canReverse: false, blockers: [], reason: "is_reversal" };
  if (!reversible) return { ...base, reversible: false, canReverse: false, blockers: [], reason: "entity_not_reversible" };

  const blockers = desc ? blockersFor(db, desc, entry, current) : membersOf(db, entry).blockers;
  const canReverse = blockers.length === 0;
  return { ...base, reversible: true, canReverse, blockers, reason: canReverse ? null : "blocked" };
}

function softDelete(db: LocalDb, desc: EntityDescriptor, entity: Row, now: number) {
  deleteOwnedChildren(db, desc.type, entity.public_id, now, { includeUndoOnly: true });
  const columns = columnsOf(db, desc.table);
  db.run(sql`UPDATE ${sql.identifier(desc.table)} SET ${list([sql`"deleted_at" = ${now}`, ...touched(columns, now)])} WHERE "id" = ${entity.id}`);
}

/** Puts back only the fields this entry changed (before ≠ after), so later unrelated edits stay, and those its descriptor puts back `alongside`. */
function restoreFields(db: LocalDb, desc: EntityDescriptor, entity: Row, before: Row, after: Row | null, now: number) {
  const { table } = desc;
  const columns = columnsOf(db, table);
  const undone = { ...Object.fromEntries(changedColumns(before, after).map((column) => [column, before[column]])), ...desc.alongside?.(before, after, entity) };
  const sets = Object.entries(undone)
    .filter(([column]) => columns.has(column))
    .map(([column, value]) => sql`${sql.identifier(column)} = ${bindable(value)}`);
  if (sets.length === 0) return;
  db.run(sql`UPDATE ${sql.identifier(table)} SET ${list([...sets, ...touched(columns, now)])} WHERE "id" = ${entity.id}`);
}

/** Puts back the settings sections an edit changed, marked as written now. */
function restoreSettingsSections(db: LocalDb, table: string, entity: Row, before: Row, after: Row | null, now: number) {
  const sections = changedSections(before, after);
  if (sections.length === 0) return;
  const restored = restoredSections(entity, before, sections, Number(entity.version) + 1);
  const sets = Object.entries(restored).map(([column, value]) => sql`${sql.identifier(column)} = ${bindable(value)}`);
  db.run(sql`UPDATE ${sql.identifier(table)} SET ${list([...sets, ...touched(columnsOf(db, table), now)])} WHERE "id" = ${entity.id}`);
  if (sections.includes("procurement")) followFirstAnswer(db, readProcurementSettings(entity).costsIncludeTax);
}

/** Puts back the children listed before an edit, unless the edit left their content as it was. */
function restoreChildren(db: LocalDb, entityType: string, entity: Row, before: Row, after: Row | null, now: number) {
  const children = descriptorFor(entityType)?.replacedChildren;
  if (!children || !Array.isArray(before.items)) return;
  if (lineContent(entityType, before) === lineContent(entityType, after)) return;
  const listed = sql`(SELECT value FROM json_each(${JSON.stringify(before.items.map((item: Row) => item.id))}))`;
  const columns = columnsOf(db, children.table);
  const ofEntity = sql`${sql.identifier(children.column)} = ${entity.public_id}`;
  db.run(sql`
    UPDATE ${sql.identifier(children.table)}
    SET ${list([sql`"deleted_at" = ${now}`, ...touched(columns, now)])}
    WHERE ${ofEntity} AND "deleted_at" IS NULL AND "public_id" NOT IN ${listed}`);
  db.run(sql`
    UPDATE ${sql.identifier(children.table)}
    SET ${list([sql`"deleted_at" = NULL`, ...touched(columns, now)])}
    WHERE ${ofEntity} AND "deleted_at" IS NOT NULL AND "public_id" IN ${listed}`);
}

/**
 * Inserts each snapshot row as a child of `parent` by its public id, or brings
 * the stored one back with these values.
 */
function upsertChildRows(
  tx: LocalDb,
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
      INSERT INTO ${sql.identifier(table)}
        (id, public_id, created_at, updated_at, ${list(columns.map((column) => sql.identifier(column)))})
      VALUES (${crypto.randomUUID()}, ${row.publicId}, ${now}, ${now},
        ${list(Object.values(fields).map((value) => sql`${bindable(value)}`))})
      ON CONFLICT (public_id) DO UPDATE SET
        ${list(columns.map((column) => sql`${sql.identifier(column)} = excluded.${sql.identifier(column)}`))},
        deleted_at = NULL, "version" = ${NEXT_VERSION}, updated_at = ${now}`);
  }
}

/**
 * Puts an edited record's lines back as the entry's snapshot lists them: listed
 * ones as they were, the rest removed. An edit that left them as they were
 * leaves them to later edits.
 */
function restoreSnapshotLines(db: LocalDb, entityType: string, entity: Row, before: Row, after: Row | null, now: number) {
  const lines = descriptorFor(entityType)?.snapshotLines;
  if (!lines || !Array.isArray(before.items) || lineContent(entityType, before) === lineContent(entityType, after)) return;
  const listed = sql`(SELECT value FROM json_each(${JSON.stringify(before.items.map((line: Row) => line.publicId))}))`;
  db.run(sql`
    UPDATE ${sql.identifier(lines.table)}
    SET ${list([sql`"deleted_at" = ${now}`, ...touched(columnsOf(db, lines.table), now)])}
    WHERE ${sql.identifier(lines.parentColumn)} = ${entity.public_id}
      AND "deleted_at" IS NULL AND "public_id" NOT IN ${listed}`);
  upsertChildRows(db, lines.table, { [lines.parentColumn]: entity.public_id }, before.items, lines.values, now);
}

// Every entity delete is soft, so the row is still there to bring back.
function undelete(db: LocalDb, desc: EntityDescriptor, entity: Row | null, now: number) {
  if (!entity) throw new HttpError(409, "The record this undo needs is missing");
  // Owned children deleted with it (same timestamp) come back with it.
  for (const ref of entity.deleted_at == null ? [] : desc.cascadeRefs) {
    const sets = [sql`"deleted_at" = NULL`, ...touched(columnsOf(db, ref.table), now)];
    db.run(sql`
      UPDATE ${sql.identifier(ref.table)} SET ${list(sets)}
      WHERE ${ownedBy(ref, entity.public_id)} AND "deleted_at" = ${entity.deleted_at}`);
  }
  // Dependents removed by guardDelete (cascade: delete) share the same deleted_at and come back with it too.
  for (const rule of entity.deleted_at == null ? [] : desc.deleteBlockers ?? []) {
    if (rule.cascade?.op !== "delete") continue;
    const restoredWhere = rule.where.replace("deleted_at IS NULL", `deleted_at = ${Number(entity.deleted_at)}`);
    const whereSql = guardWhereSql(restoredWhere, entity.public_id);
    const childDesc = Object.values(ENTITY_REGISTRY).find((d) => d.table === rule.table);
    const childRows =
      childDesc && (childDesc.cascadeRefs.length > 0 || childDesc.recheck)
        ? db.all<Row>(sql`SELECT * FROM ${sql.identifier(rule.table)} WHERE ${whereSql}`)
        : [];
    const sets = [sql`"deleted_at" = NULL`, ...touched(columnsOf(db, rule.table), now)];
    db.run(sql`UPDATE ${sql.identifier(rule.table)} SET ${list(sets)} WHERE ${whereSql}`);
    for (const childRow of childRows) {
      for (const ref of childDesc!.cascadeRefs) {
        if (ref.undoOnly) continue;
        const childSets = [sql`"deleted_at" = NULL`, ...touched(columnsOf(db, ref.table), now)];
        db.run(sql`
          UPDATE ${sql.identifier(ref.table)} SET ${list(childSets)}
          WHERE ${ownedBy(ref, childRow.public_id)} AND "deleted_at" = ${entity.deleted_at}`);
      }
      childDesc!.recheck?.(db, childRow);
    }
  }
  db.run(sql`UPDATE ${sql.identifier(desc.table)} SET ${list([sql`"deleted_at" = NULL`, ...touched(columnsOf(db, desc.table), now)])} WHERE "id" = ${entity.id}`);
}

/**
 * The serial or lot detail of the manual movement this entry recorded (its
 * `movement_id`, which a manual movement's History entry carries); null when
 * the entry's stock change was not one such movement of `quantity` (a transfer, say).
 */
function recordedDetail(tx: LocalDb, entry: ActivityEntryRow, item: Row, quantity: number) {
  const movementId = entry.after?.movement_id;
  if (!movementId) return null;
  const movement = tx.get<{ quantity: number; tracking_detail: string | null }>(sql`
    SELECT quantity, tracking_detail FROM inventory_stock_movements
    WHERE public_id = ${movementId} AND inventory_item_id = ${item.public_id} AND deleted_at IS NULL`);
  if (!movement?.tracking_detail || roundQuantity(movement.quantity) !== roundQuantity(quantity)) return null;
  return JSON.parse(movement.tracking_detail) as TrackingDetail;
}

const trackedItem = (item: Row) => ({
  publicId: item.public_id,
  name: item.name,
  trackingMode: item.tracking_mode,
  warrantyMonths: item.warranty_months,
});

/**
 * Moves an inventory item's stock by `delta` with a compensating adjustment
 * movement (reference `reversal`, the History entry's id), so stock history
 * stays append-only. Refuses taking out stock the item no longer has. On a
 * serial- or lot-tracked item it inverts exactly the units `detail` names, and
 * refuses without one. The one stock writer besides moveStock: this engine
 * reads and writes the item as a raw row.
 */
function adjustStock(
  tx: LocalDb,
  entryId: string,
  item: Row | undefined,
  delta: number,
  now: number,
  detail: TrackingDetail | null = null,
) {
  if (!Number.isFinite(delta) || delta === 0) return;
  if (!item) throw new HttpError(409, "An inventory item this undo needs is missing");
  const stockBefore = Number(item.current_stock ?? 0);
  const stockAfter = roundQuantity(stockBefore + delta);
  if (delta < 0) {
    assertStockAvailable(
      { name: item.name, trackStock: item.track_stock !== 0, allowNegativeStock: item.allow_negative_stock === 1 },
      stockAfter,
      'Insufficient stock for "{{item}}" to undo this change',
    );
  }
  const tracked = trackedItem(item);
  if (itemTrackingMode(tracked)) {
    // Only a recorded movement says which units the registers must move back.
    if (!detail) throw new HttpError(409, '"{{item}}" is serial/lot-tracked: correct its stock with a movement instead', { item: item.name });
    invertTrackedDetail(tx, {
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
  insertMovement(tx, { publicId: item.public_id, taxGroupId: item.tax_group_id }, stockBefore, stockAfter, {
    movementType: "adjustment", unitCost: item.cost_price, referenceType: "reversal", referenceId: entryId, trackingDetail: detail,
  });
}

const inventoryItem = (tx: LocalDb, publicId: string) =>
  tx.get<Row>(sql`SELECT * FROM inventory_items WHERE public_id = ${publicId} LIMIT 1`);

/**
 * An inventory item's stock change is undone with a compensating adjustment
 * movement, inverting the units of the recorded movement on a tracked item.
 * Returns the entry's snapshots without the stock, for the other fields to
 * restore as usual.
 */
function compensateStock(tx: LocalDb, entry: ActivityEntryRow, item: Row, now: number) {
  const { current_stock: stockWas, ...before } = entry.before!;
  const { current_stock: stockBecame, ...after } = entry.after ?? {};
  const delta = Number(stockWas) - Number(stockBecame);
  const detail = itemTrackingMode(trackedItem(item)) ? recordedDetail(tx, entry, item, -delta) : null;
  adjustStock(tx, entry.id, item, delta, now, detail);
  return { before, after: entry.after ? after : null };
}

// A sale's lines, the stock they took and the customer's totals move with the
// sale. The entry's snapshots carry the lines (`items`) and stock impacts
// (`stock_impacts`), in the camelCase of the rows they were taken from.

/** Gives back the stock the sale's live impacts took and retires them. */
function returnSaleStock(tx: LocalDb, entryId: string, salePublicId: string, now: number) {
  const taken = tx.all<{ inventory_item_id: string; quantity: number; details: string }>(sql`
    SELECT inventory_item_id, sum(quantity_consumed) AS quantity, json_group_array(json(tracking_detail)) AS details
    FROM customer_sale_item_stock_impacts
    WHERE customer_sale_id = ${salePublicId} AND deleted_at IS NULL
    GROUP BY inventory_item_id`);
  for (const { inventory_item_id, quantity, details } of taken) {
    const item = inventoryItem(tx, inventory_item_id);
    // A tracked item gets back exactly the serials or lots the sale took.
    const detail = item && itemTrackingMode(trackedItem(item)) ? mergeTrackingDetails(JSON.parse(details)) : null;
    adjustStock(tx, entryId, item, quantity, now, detail);
  }
  tx.run(sql`
    UPDATE customer_sale_item_stock_impacts SET deleted_at = ${now}, "version" = ${NEXT_VERSION}, updated_at = ${now}
    WHERE customer_sale_id = ${salePublicId} AND deleted_at IS NULL`);
  tx.run(sql`
    UPDATE customer_sale_items SET deleted_at = ${now}, "version" = ${NEXT_VERSION}, updated_at = ${now}
    WHERE customer_sale_id = ${salePublicId} AND deleted_at IS NULL`);
}

/** Puts back the snapshot's lines (the sale's `snapshotLines`) and stock impacts, taking that stock out again. */
function restoreSaleLines(tx: LocalDb, entryId: string, desc: EntityDescriptor, salePublicId: string, snapshot: Row, now: number) {
  const lines = desc.snapshotLines!;
  upsertChildRows(tx, lines.table, { [lines.parentColumn]: salePublicId }, snapshot.items, lines.values, now);
  const impacts = (Array.isArray(snapshot.stock_impacts) ? (snapshot.stock_impacts as Row[]) : []).filter(
    (i) => i.inventoryItemId && Number(i.quantityConsumed) > 0,
  );
  for (const impact of impacts) {
    const item = inventoryItem(tx, impact.inventoryItemId);
    const detail = item && itemTrackingMode(trackedItem(item)) ? ((impact.trackingDetail as TrackingDetail | null) ?? null) : null;
    adjustStock(tx, entryId, item, -Number(impact.quantityConsumed), now, detail);
  }
  upsertChildRows(tx, "customer_sale_item_stock_impacts", { customer_sale_id: salePublicId }, impacts, (i) => ({
    customer_sale_item_id: i.customerSaleItemId,
    inventory_item_id: i.inventoryItemId,
    quantity_consumed: Number(i.quantityConsumed),
    impact_source: i.impactSource ?? "reversal",
    source_product_service_id: i.sourceProductServiceId ?? null,
    tracking_detail: i.trackingDetail ?? null,
    notes: i.notes ?? null,
  }), now);
}

/** What a sale's snapshot took out of stock, without the ids every save writes anew. */
const impactContent = (snapshot: Row | null) =>
  JSON.stringify(((snapshot?.stock_impacts ?? []) as Row[]).map(({ publicId: _publicId, customerSaleItemId: _line, ...impact }) => impact));

/** Undoes a sale's create, edit or delete: the sale row, its lines, the stock and the customer's totals together. */
function reverseSale(tx: LocalDb, entry: ActivityEntryRow, desc: EntityDescriptor, sale: Row | null, now: number) {
  const salePublicId = entry.entity_id!;
  // What the customer kept of it: what came back is off their totals already.
  const amount = (row: Row | null | undefined) => Number(row?.amount ?? 0) - Number(row?.returned_amount ?? 0);
  const saleCurrency = (sale?.currency ?? entry.before?.currency ?? entry.after?.currency ?? null) as string | null;
  const addToCustomer = (customerId: unknown, amountDelta: number, visits: number, saleDate?: unknown) =>
    applyCustomerDelta(
      tx,
      customerId ? tx.select().from(customers).where(eq(customers.publicId, String(customerId))).get() : null,
      amountDelta,
      visits,
      saleDate == null ? null : String(saleDate),
      saleCurrency,
    );
  if (entry.action === "create") {
    if (!sale || sale.deleted_at != null) return;
    returnSaleStock(tx, entry.id, salePublicId, now);
    softDelete(tx, desc, sale, now);
    addToCustomer(sale.customer_id, -amount(sale), -1);
  } else if (entry.action === "delete" && entry.before) {
    undelete(tx, desc, sale, now);
    restoreSaleLines(tx, entry.id, desc, salePublicId, entry.before, now);
    addToCustomer(entry.before.customer_id ?? sale?.customer_id, amount(entry.before), 1, entry.before.sale_date);
  } else if (entry.action === "update" && sale && entry.before) {
    // An edit of only the header (a note, a payment) leaves the lines and the stock to later edits.
    if (lineContent(entry.entity_type, entry.before) !== lineContent(entry.entity_type, entry.after) || impactContent(entry.before) !== impactContent(entry.after)) {
      returnSaleStock(tx, entry.id, salePublicId, now);
      restoreSaleLines(tx, entry.id, desc, salePublicId, entry.before, now);
    }
    restoreFields(tx, desc, sale, entry.before, entry.after, now);
    // The sale as it is now, later edits included, moves the totals: the edit may also have changed whose it is.
    const restored = loadEntity(tx, desc, salePublicId)!;
    assertSoldBeforeReturns(tx, { publicId: salePublicId, saleDate: restored.sale_date });
    if (restored.customer_id === sale.customer_id) {
      addToCustomer(restored.customer_id, amount(restored) - amount(sale), 0, restored.sale_date);
    } else {
      addToCustomer(sale.customer_id, -amount(sale), -1);
      addToCustomer(restored.customer_id, amount(restored), 1, restored.sale_date);
    }
  }
}

/** Undoes a return's recording or its removal: its goods leave with the sale again, or come back again. */
function reverseReturn(tx: LocalDb, entry: ActivityEntryRow, desc: EntityDescriptor, row: Row | null, now: number) {
  if (!row || (entry.action === "create") !== (row.deleted_at == null)) return;
  const stored = tx.select().from(saleReturns).where(eq(saleReturns.publicId, entry.entity_id!)).get()!;
  if (entry.action === "create") {
    const lines = returnLines(tx, [stored]);
    softDelete(tx, desc, row, now);
    followReturn(tx, stored, lines, true);
  } else {
    undelete(tx, desc, row, now);
    followReturn(tx, stored, returnLines(tx, [stored]), false);
  }
}

/**
 * Applies the inverse of a History entry and records the undo, attributed to
 * `changeSource`. Re-undoing an undone entry changes nothing. Returns why it
 * could not, instead of throwing, so the History page can show blockers.
 */
export function applyReverse(
  tx: LocalDb,
  entryId: string,
  changeSource: ChangeSource,
  now = Date.now(),
  /** Undone as part of an import whose stock movements are removed rather than compensated. */
  ofImport = false,
): ReverseResult {
  const entry = loadEntry(tx, entryId);
  if (!entry) return { reversed: false, reason: "not_found" };
  if (entry.reversed_at != null) return { reversed: false, alreadyReversed: true };
  if (entry.action === "reverse") return { reversed: false, reason: "is_reversal" };
  if (!isUndoable(entry)) return { reversed: false, reason: "entity_not_reversible" };
  if (isWhole(entry.entity_type)) {
    const { members, blockers } = membersOf(tx, entry);
    if (blockers.length > 0) return { reversed: false, blockers, reason: "blocked" };
    // Stock an import recorded is removed with it, not compensated.
    if (importedStock(entry)) {
      tx.run(sql`
        UPDATE inventory_stock_movements SET deleted_at = ${now}
        WHERE reference_type = 'import'
          AND reference_id = ${entry.client_mutation_id} AND deleted_at IS NULL`);
    }
    for (const member of members) applyReverse(tx, member.id, changeSource, now, importedStock(entry));
    recordReverse(tx, entry, changeSource, now, null, null);
    return { reversed: true };
  }
  const desc = descriptorFor(entry.entity_type)!;
  if (!entry.entity_id && desc.lookup !== "singleton") return { reversed: false, reason: "no_entity" };

  const entityBefore = loadEntity(tx, desc, entry.entity_id);
  const blockers = blockersFor(tx, desc, entry, entityBefore);
  if (blockers.length > 0) return { reversed: false, blockers, reason: "blocked" };
  try {
    applyInverse(tx, entry, desc, entityBefore, now, ofImport);
  } catch (error) {
    if (desc.unique && isUniqueClash(error, desc.unique.index)) throw desc.unique.refusal();
    throw error;
  }
  // What was paid of a sale or order follows its entry, and the sums on it follow its payments.
  if (entry.entity_type === "customer_sale" || entry.entity_type === "purchase_order") undoRecordPayments(tx, entry, entry.entity_type, entry.entity_id!);
  if (entry.entity_type === "payment") settleAfterPaymentUndo(tx, loadEntity(tx, desc, entry.entity_id)!);
  const entityAfter = loadEntity(tx, desc, entry.entity_id);
  if (desc.recheck && entityAfter && entityAfter.deleted_at == null) desc.recheck(tx, entityAfter, entry.action);

  recordReverse(tx, entry, changeSource, now, entityBefore, entityAfter);
  return { reversed: true };
}

/** Writes the inverse of one History entry on its entity. */
function applyInverse(tx: LocalDb, entry: ActivityEntryRow, desc: EntityDescriptor, entityBefore: Row | null, now: number, ofImport: boolean) {
  if (desc.undo === "sale") {
    reverseSale(tx, entry, desc, entityBefore, now);
  } else if (desc.undo === "saleReturn") {
    reverseReturn(tx, entry, desc, entityBefore, now);
  } else if (cancelsNumbered(entry, entityBefore)) {
    // A numbered document is never deleted from its series: undoing its creation or its issue cancels it.
    if (entityBefore && entityBefore.cancelled_at == null) {
      tx.run(sql`
        UPDATE ${sql.identifier(desc.table)} SET ${list([sql`cancelled_at = ${now}`, ...touched(columnsOf(tx, desc.table), now)])}
        WHERE id = ${entityBefore.id}`);
    }
  } else if (entry.action === "create") {
    if (entityBefore && entityBefore.deleted_at == null) softDelete(tx, desc, entityBefore, now);
  } else if (desc.undo === "sections" && entry.action === "update") {
    if (entityBefore && entry.before) restoreSettingsSections(tx, desc.table, entityBefore, entry.before, entry.after, now);
  } else if (entry.action === "update") {
    if (entityBefore && entry.before) {
      const { before, after } =
        desc.undo === "compensateStock" && !ofImport
          ? compensateStock(tx, entry, entityBefore, now)
          : { before: entry.before, after: entry.after };
      restoreFields(tx, desc, entityBefore, before, after, now);
      restoreChildren(tx, entry.entity_type, entityBefore, before, after, now);
      restoreSnapshotLines(tx, entry.entity_type, entityBefore, before, after, now);
    }
  } else if (entry.action === "delete") {
    undelete(tx, desc, entityBefore, now);
    if (Array.isArray(entry.before?.unlinked)) relink(tx, entry.entity_id!, entry.before.unlinked, now);
  }
}

/** Whether `error` is SQLite refusing a second row under a unique index that starts with `column` ("table.column"). */
function isUniqueClash(error: unknown, column: string) {
  const e = error as { code?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  const sqlite = e?.code ? e : e?.cause;
  return sqlite?.code === "SQLITE_CONSTRAINT_UNIQUE" && String(sqlite.message).includes(column);
}

/** A draft's issue: the update that gave the document its number. */
const isIssue = (entry: ActivityEntryRow) =>
  entry.action === "update" && entry.before?.document_number == null && entry.after?.document_number != null;

/** Marks the entry undone and records the undo in History, attributed to `changeSource`. */
function recordReverse(
  tx: LocalDb,
  entry: ActivityEntryRow,
  changeSource: ChangeSource,
  now: number,
  entityBefore: Row | null,
  entityAfter: Row | null,
) {
  tx.run(sql`UPDATE activity_log SET reversed_at = ${now} WHERE id = ${entry.id} AND reversed_at IS NULL`);
  tx.run(sql`
    INSERT INTO activity_log
      (id, created_at, change_source, action, entity_type, entity_id,
       entity_label, before, after, client_mutation_id, reversal_of_id)
    VALUES (${crypto.randomUUID()}, ${now}, ${changeSource}, 'reverse', ${entry.entity_type},
      ${entry.entity_id}, ${entry.entity_label}, ${bindable(entityBefore)}, ${bindable(entityAfter)},
      ${`reverse:${entry.id}`}, ${entry.id})
    ON CONFLICT DO NOTHING`);
}
