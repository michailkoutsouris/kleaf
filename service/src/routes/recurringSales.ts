// Recurring sales on the business file (ADR-0002): what a customer is sold again
// and again, at the prices typed, in the currency they were agreed in. Nothing is
// made on its own: the owner creates a due one, which saves an unpaid sale
// (customerSales.ts's createSale: taxes, stock and the customer's totals as on any
// sale) and steps the next due date (../local/recurring.ts) in the same write transaction.
import { and, asc, eq, isNull } from "drizzle-orm";

import { customerDisplayName } from "../../../src/shared/customer-name";
import { HttpError } from "../lib/rpc-error";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { findByPublicId, findForUpsert, findLive, recordNotFound, requireRecord, softDelete, updateVersioned } from "../local/entity-store";
import { runMutation } from "../local/mutations";
import { savedSchedule, steppedSchedule } from "../local/recurring";
import { createStamp, customers, productsServices, recurringSales, type RecurringSaleLine } from "../local/schema";
import { createSale, prepareSaleItems } from "./customerSales";
import { assertNothingTracked } from "./customerSaleStock";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";

/** The live recurring sales as the window and agents read them, the next due first: all, or the one with `id`. */
async function recurringSaleViews(db: Db, id?: string) {
  const [rows, people, catalog] = await Promise.all([
    db.select().from(recurringSales).where(and(isNull(recurringSales.deletedAt), id ? eq(recurringSales.publicId, id) : undefined)).orderBy(asc(recurringSales.nextDueDate)),
    db.select().from(customers),
    db.select({ id: productsServices.publicId, name: productsServices.customName }).from(productsServices),
  ]);
  const customerNames = new Map(people.map((customer) => [customer.publicId, customerDisplayName(customer)]));
  const itemNames = new Map(catalog.map((item) => [item.id, item.name]));
  return rows.map((row) => ({
    id: row.publicId,
    customerId: row.customerId,
    customerName: customerNames.get(row.customerId) ?? "",
    items: row.items.map((line) => ({ ...line, name: itemNames.get(line.catalogItemId) ?? "" })),
    amount: row.amount,
    currency: row.currency,
    paymentMethod: row.paymentMethod,
    recurrence: row.recurrence,
    firstDueDate: row.firstDueDate,
    postedCount: row.postedCount,
    nextDueDate: row.nextDueDate,
    isActive: row.isActive !== false,
    notes: row.notes ?? undefined,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

const getRecurringSale = defineHandler("recurringSales.getRecurringSale", async ({ db, args }) => {
  const row = await findLive(db, recurringSales, args.id);
  return row ? (await recurringSaleViews(db, row.publicId))[0]! : null;
});

const listRecurringSales = defineHandler("recurringSales.listRecurringSales", ({ db }) => recurringSaleViews(db));

const upsertRecurringSale = defineHandler("recurringSales.upsertRecurringSale", async ({ pool, session, args }) =>
  runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(args.id) : null;
      const existing = requestedId ? await findForUpsert(tx, recurringSales, requestedId, expectedVersion) : null;
      const publicId = existing?.publicId ?? requestedId ?? allocatePublicId(tx, "recurringSales");
      const customer = await findLive(tx, customers, args.customerId);
      if (!customer) throw recordNotFound("customer", args.customerId);
      // Checked and priced as the sale will be, so what a sale refuses is refused here.
      const { items: prepared, total, currency } = await prepareSaleItems(tx, args.items, customer, existing?.currency);
      const items = prepared.map((item, index): RecurringSaleLine => ({
        catalogItemId: item.sells.productServiceId!,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        pricesIncludeTax: item.pricesIncludeTax,
        discountAmount: item.discountAmount,
        // As it was chosen: the group worked out today is not kept, so an automatic one follows the customer's and the item's.
        taxGroupId: args.items[index]!.taxGroupId || null,
        notes: item.notes ?? null,
      }));
      await assertNothingTracked(tx, items);
      const payload = {
        customerId: customer.publicId,
        items,
        amount: total,
        currency,
        paymentMethod: args.paymentMethod,
        ...savedSchedule(existing, args),
        notes: toOptionalString(args.notes) ?? null,
      };
      if (!existing) await tx.insert(recurringSales).values({ publicId, ...createStamp(Date.now()), ...payload });
      const saved = existing ? await updateVersioned(tx, recurringSales, existing, expectedVersion, payload) : (await findByPublicId(tx, recurringSales, publicId))!;
      await logEntityActivity({ db: tx, session, args }, { action: existing ? "update" : "create", entityType: "recurring_sale", before: existing, after: saved });
      return { result: (await recurringSaleViews(tx, publicId))[0]! };
    },
  ));

const deleteRecurringSale = defineHandler("recurringSales.deleteRecurringSale", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, recurringSales, { id: args.id, expectedVersion, entityType: "recurring_sale" });
    return { result: { success: true } };
  }));

// Creates the next sale, then steps the next due date. Both commit together, so a sale
// that is refused (too little stock, an inactive item) leaves the date where it was.
const generateSale = defineHandler("recurringSales.generateSale", async ({ pool, session, args }) =>
  runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const rec = await requireRecord(tx, recurringSales, args.id, "recurring_sale", expectedVersion);
      if (rec.isActive === false) throw new HttpError(409, "This recurring sale has ended. Give it a later end to create more sales");
      // Its items may have been given serials or lots since it was saved.
      await assertNothingTracked(tx, rec.items);
      // No sale is dated after the business day: one made early carries today's date.
      const date = rec.nextDueDate < session.today ? rec.nextDueDate : session.today;
      const saleId = await createSale(tx, session, {
        clientMutationId: args.clientMutationId,
        customerId: rec.customerId,
        date,
        paymentMethod: rec.paymentMethod,
        paymentStatus: "unpaid",
        notes: rec.notes,
        items: rec.items,
      }, { currency: rec.currency });
      const advanced = await updateVersioned(tx, recurringSales, rec, expectedVersion, steppedSchedule(rec));
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "recurring_sale", before: rec, after: advanced });
      return { result: { saleId, date } };
    },
  ));

export const recurringSaleHandlers = {
  "recurringSales.getRecurringSale": getRecurringSale,
  "recurringSales.listRecurringSales": listRecurringSales,
  "recurringSales.upsertRecurringSale": upsertRecurringSale,
  "recurringSales.deleteRecurringSale": deleteRecurringSale,
  "recurringSales.generateSale": generateSale,
} satisfies RpcTable<RpcHandler>;
