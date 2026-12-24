// Bulk changes: the same fields or price on many records of one kind, from the
// ticked rows of a list (src/shared/bulk-change.ts works out each record). One
// write transaction with an idempotency receipt, every record or none; each
// changed record gets its own History entry, and one more stands for the whole
// change, undone as one (the `changes` types in src/shared/entity-types.ts).
import { bulkPatch } from "../../../src/shared/bulk-change";
import { MONEY_MAX } from "../../../src/shared/currency";
import { ENTITY_TYPES, type BulkEntityType } from "../../../src/shared/entity-types";
import { HttpError } from "../lib/rpc-error";
import type { LocalSession } from "../routes/types";
import { logEntityActivity } from "./activity";
import { readSettings } from "./business-settings";
import type { LocalDb, LocalPool } from "./database";
import { requireRecord, updateVersioned, type EntityTable } from "./entity-store";
import { runMutation } from "./mutations";

/** Runs a bulk change of `bulkChangeArgs` (src/shared/rpc-schemas/common.ts). Returns how many records changed: one it leaves as it was is not written. */
export async function runBulkChange<T extends EntityTable>(
  { pool, session, args }: { pool: LocalPool; session: LocalSession; args: Record<string, any> },
  {
    table,
    entityType,
    fields,
  }: {
    table: T;
    /** The History entry type that stands for the whole change, e.g. "inventory_item_bulk". */
    entityType: BulkEntityType;
    /** What the request's `set` stores, checked in the change's transaction; an undefined field stays as it is. */
    fields: (tx: LocalDb) => Promise<Partial<T["$inferInsert"]>>;
  },
) {
  const kind = ENTITY_TYPES[entityType].changes;
  const { items, price } = args;
  return await runMutation({ pool, args }, async ({ tx }) => {
    const ctx = { db: tx, session, args };
    const { currency } = await readSettings(tx);
    const set = await fields(tx);
    const publicIds: string[] = [];
    for (const { id, expectedVersion } of items) {
      const before = await requireRecord(tx, table, id, kind, expectedVersion);
      const patch = bulkPatch(before, { set, price }, currency);
      if (Object.keys(patch).length === 0) continue;
      if (price && Number(patch[price.field] ?? 0) > MONEY_MAX) throw new HttpError(400, "Amount too large");
      const after = await updateVersioned(tx, table, before, expectedVersion, patch as Partial<T["$inferInsert"]>);
      await logEntityActivity(ctx, { action: "update", entityType: kind, before, after });
      publicIds.push(before.publicId);
    }
    if (publicIds.length > 0) {
      const { percent, amount } = price ?? {};
      await logEntityActivity(ctx, {
        action: "update",
        entityType,
        before: {},
        // What was asked for, which the History page unfolds: "Selling price: +10%".
        after: { changed: publicIds.length, publicIds, ...set, ...(price ? { [price.field]: amount ?? `${percent > 0 ? "+" : ""}${percent}%` } : {}) },
      });
    }
    return { result: { changed: publicIds.length } };
  });
}
