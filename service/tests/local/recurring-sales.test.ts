// Seam 1: recurring sales on a fresh business file. A recurring sale keeps its
// customer, its lines at the price typed and its next due date; creating a due
// one saves an unpaid sale and moves the date on, in one write transaction.
// Nothing is made on its own.
import { describe, expect, it } from "vitest";

import { addDays, dateInTimeZone } from "../../../src/shared/business-dates";
import { addLocation, call, changeSettings, freshBusinessFile, mutate, saveCustomer, stockOf, versionOf } from "./helpers";

/** The business date `days` from today (the file is on UTC). */
const day = (days: number) => addDays(dateInTimeZone("UTC"), days);
const monthly = { frequency: "monthly", interval: 1 } as const;

/** Tax settings with a group per rate, named by its key; the first is the default. */
const taxes = (rates: Record<string, number>, pricesIncludeTax: boolean) => {
  const ids = Object.keys(rates);
  return {
    taxCodes: ids.map((id) => ({ id, label: { en: id }, rate: rates[id], kind: "standard", note: {}, applyOnTop: false })),
    taxGroups: ids.map((id) => ({ id, label: { en: id }, codes: [id] })),
    defaultTaxGroup: ids[0],
    pricesIncludeTax,
  };
};

/** A business file with a customer, a Hosting service and a Filter that takes one of 3 in stock. */
async function recurringFile() {
  const { service } = await freshBusinessFile();
  await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
  await addLocation(service);
  const customer = await saveCustomer(service, "Jane");
  const catalogItem = (customName: string, itemType: string, extra: Record<string, unknown> = {}) =>
    mutate(service, "catalog.upsertCatalogItem", { customName, defaultPrice: 100, itemType, manualTemplate: { templateName: customName }, ...extra });
  const editItem = ({ id, customName, itemType, templateId }: any, expectedVersion: number, fields: Record<string, unknown>) =>
    mutate(service, "catalog.upsertCatalogItem", { id, expectedVersion, customName, itemType, templateId, ...fields });
  const hosting = await catalogItem("Hosting", "service");
  const stock = await mutate(service, "inventory.upsertInventoryItem", { sku: "FLT", name: "Filter", currentStock: 3 });
  const filter = await catalogItem("Filter", "product", { inventoryItemId: stock.id });

  const contract = { customerId: customer.publicId, paymentMethod: "transfer", recurrence: monthly, nextDueDate: "2026-01-31", items: [{ catalogItemId: hosting.id, quantity: 2, unitPrice: 80, discountAmount: 10 }] };
  const save = (fields: Record<string, unknown> = {}) => mutate(service, "recurringSales.upsertRecurringSale", { ...contract, ...fields });
  const read = (id: string) => call(service, "recurringSales.getRecurringSale", { id });
  const create = async (id: string) => mutate(service, "recurringSales.generateSale", { id, expectedVersion: (await read(id)).version });
  const sales = () => call(service, "customerSales.listCustomerSales");
  /** One record's edits in History, oldest first. */
  const editsOf = async (entityId: string) =>
    (await call(service, "activity.list", { entityId })).entries.filter((entry: any) => entry.action === "update").reverse() as Array<{ id: string }>;
  const undo = (entry: { id: string }) => mutate(service, "activity.reverse", { id: entry.id });
  return { service, customer, catalogItem, editItem, hosting, stock, filter, contract, save, read, create, sales, editsOf, undo };
}

describe("recurring sales", () => {
  it("can be created, edited and deleted, and make no sale by themselves", async () => {
    const { service, customer, hosting, filter, save, read, sales } = await recurringFile();
    const created = await save({ notes: "Contract 12" });
    expect(created).toMatchObject({
      id: expect.stringMatching(/^RSL-/),
      customerId: customer.publicId,
      customerName: "Jane",
      items: [{ catalogItemId: hosting.id, name: "Hosting", quantity: 2, unitPrice: 80, pricesIncludeTax: false, discountAmount: 10, taxGroupId: null, notes: null }],
      amount: 150,
      currency: "EUR",
      paymentMethod: "transfer",
      recurrence: monthly,
      firstDueDate: "2026-01-31",
      postedCount: 0,
      nextDueDate: "2026-01-31",
      isActive: true,
      notes: "Contract 12",
      version: 1,
    });
    expect(await call(service, "recurringSales.listRecurringSales")).toEqual([created]);
    // A line with no price takes the customer's usual one now, and keeps it.
    const edited = await save({ id: created.id, expectedVersion: 1, items: [{ catalogItemId: filter.id, quantity: 1 }], notes: null });
    expect(edited).toMatchObject({ items: [{ catalogItemId: filter.id, quantity: 1, unitPrice: 100 }], amount: 100, version: 2 });
    expect(edited.notes).toBeUndefined();
    expect(await sales()).toEqual([]);

    expect(await mutate(service, "recurringSales.deleteRecurringSale", { id: created.id })).toEqual({ success: true });
    expect(await call(service, "recurringSales.listRecurringSales")).toEqual([]);
    expect(await read(created.id)).toBeNull();
  });

  it("make missed sales on their own due dates, unpaid, from the 31st, and stop at their count", async () => {
    const { customer, editItem, hosting, save, read, create, sales } = await recurringFile();
    const { id } = await save({ recurrence: { ...monthly, count: 3 }, notes: "Contract 12" });
    // The price typed stays when the catalog's goes up.
    await editItem(hosting, 1, { defaultPrice: 200 });

    const first = await create(id);
    expect(first).toEqual({ saleId: expect.stringMatching(/^SAL-/), date: "2026-01-31" });
    expect((await sales())[0]).toMatchObject({
      id: first.saleId, customerId: customer.publicId, date: "2026-01-31", amount: 150, paymentStatus: "unpaid", paidAmount: 0, payments: [],
      paymentMethod: "transfer", notes: "Contract 12", items: [{ catalogItemId: hosting.id, quantity: 2, unitPrice: 80, discountAmount: 10, lineTotal: 150 }],
    });
    expect(await read(id)).toMatchObject({ nextDueDate: "2026-02-28", postedCount: 1, isActive: true });
    await create(id);
    await create(id);
    expect((await sales()).map((sale: any) => sale.date)).toEqual(["2026-03-31", "2026-02-28", "2026-01-31"]);

    const ended = await read(id);
    expect(ended).toMatchObject({ isActive: false, postedCount: 3 });
    await expect(create(id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("has ended") });
    // A later end brings it back from where it stopped.
    await save({ id, expectedVersion: ended.version, nextDueDate: ended.nextDueDate, recurrence: { ...monthly, count: 4 } });
    expect(await create(id)).toMatchObject({ date: "2026-04-30" });
    expect(await sales()).toHaveLength(4);
  });

  it("stop at their last date", async () => {
    const { save, read, create } = await recurringFile();
    const { id } = await save({ recurrence: { ...monthly, until: "2026-02-28" } });
    await create(id);
    expect(await read(id)).toMatchObject({ isActive: true, nextDueDate: "2026-02-28" });
    await create(id);
    expect(await read(id)).toMatchObject({ isActive: false });
  });

  it("date a sale made early today, and still move on from the due date", async () => {
    const { save, read, create, sales } = await recurringFile();
    const { id } = await save({ recurrence: { frequency: "weekly", interval: 1 }, nextDueDate: day(5) });
    expect(await create(id)).toMatchObject({ date: day(0) });
    expect(await sales()).toEqual([expect.objectContaining({ date: day(0) })]);
    expect(await read(id)).toMatchObject({ nextDueDate: day(12) });
  });

  it("take stock like any sale, and leave everything as it was when the sale is refused", async () => {
    const { service, editItem, stock, filter, save, read, create, sales } = await recurringFile();
    const { id } = await save({ items: [{ catalogItemId: filter.id, quantity: 2, unitPrice: 9 }] });
    await create(id);
    expect(await stockOf(service, stock.id)).toBe(1);

    const before = await read(id);
    await expect(create(id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Not enough stock") });
    await mutate(service, "inventory.createStockMovement", { itemId: stock.id, movementType: "in", quantity: 10 });
    await editItem(filter, 1, { isActive: false });
    await expect(create(id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("inactive") });
    expect(await read(id)).toEqual(before);
    expect(await sales()).toHaveLength(1);
    expect(await stockOf(service, stock.id)).toBe(11);

    await editItem(filter, 2, { isActive: true });
    await create(id);
    expect(await sales()).toHaveLength(2);
  });

  it("make one sale for a repeated client mutation id", async () => {
    const { service, save, read, sales } = await recurringFile();
    const { id, version } = await save();
    const january = { id, expectedVersion: version, clientMutationId: "january" };
    const first = await call(service, "recurringSales.generateSale", january);
    expect(await call(service, "recurringSales.generateSale", january)).toEqual(first);
    expect(await sales()).toHaveLength(1);
    expect(await read(id)).toMatchObject({ postedCount: 1, version: 2 });
    await expect(mutate(service, "recurringSales.generateSale", { id, expectedVersion: version })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await sales()).toHaveLength(1);
  });

  it("refuse goods with serial numbers or lots, on their own, in a bundle, and once they get them", async () => {
    const { service, catalogItem, stock, filter, contract, save, create, sales } = await recurringFile();
    const camera = await mutate(service, "inventory.upsertInventoryItem", { sku: "CAM", name: "Camera", currentStock: 0, trackingMode: "serial" });
    const sold = await catalogItem("Camera", "product", { inventoryItemId: camera.id });
    const kit = await catalogItem("Camera kit", "bundle");
    await mutate(service, "productBundles.upsertBundleComponent", { productId: kit.id, childProductId: sold.id, quantityRequired: 1 });
    for (const item of [sold, kit]) {
      await expect(save({ items: [...contract.items, { catalogItemId: item.id, quantity: 1, unitPrice: 50 }] })).rejects.toMatchObject({
        status: 409,
        params: { product: item.customName },
        message: expect.stringContaining("serial numbers or lots"),
      });
    }

    const { id } = await save({ items: [{ catalogItemId: filter.id, quantity: 1, unitPrice: 9 }] });
    await mutate(service, "inventory.createStockMovement", { itemId: stock.id, movementType: "out", quantity: 3 });
    await mutate(service, "inventory.upsertInventoryItem", { id: stock.id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", stock.id), sku: "FLT", name: "Filter", trackingMode: "lot" });
    await mutate(service, "inventory.createStockMovement", { itemId: stock.id, movementType: "in", quantity: 5, lots: [{ lotNumber: "L1", quantity: 5 }] });
    await expect(create(id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("serial numbers or lots") });
    expect(await sales()).toEqual([]);
  });

  it("need a customer, a line and an amount", async () => {
    const { contract, save } = await recurringFile();
    await expect(save({ customerId: null })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(save({ items: [] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(save({ items: [{ ...contract.items[0], unitPrice: 0, discountAmount: 0 }] })).rejects.toMatchObject({ status: 400 });
    await expect(save({ customerId: "CUS-NOBODY00" })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
  });

  it("keep their customer and their items: neither can be deleted while one names it", async () => {
    const { service, customer, hosting, save } = await recurringFile();
    const { id } = await save();
    const blocked = { status: 409, code: "DELETE_BLOCKED", details: { manual: [{ key: "recurring_sales", label: "Recurring sale", kind: "manual", count: 1 }] } };
    await expect(mutate(service, "customers.deleteCustomer", { id: customer.publicId, cascade: true })).rejects.toMatchObject(blocked);
    await expect(mutate(service, "catalog.deleteCatalogItem", { id: hosting.id, cascade: true })).rejects.toMatchObject(blocked);
    await mutate(service, "recurringSales.deleteRecurringSale", { id });
    await mutate(service, "catalog.deleteCatalogItem", { id: hosting.id });
    expect(await mutate(service, "customers.deleteCustomer", { id: customer.publicId })).toMatchObject({ success: true });
  });

  it("get their lines back when an edit is undone, and keep an automatic tax group automatic", async () => {
    const { service, editItem, hosting, filter, save, read, create, sales, editsOf, undo } = await recurringFile();
    await changeSettings(service, "settings.updateCountrySettings", taxes({ low: 10, high: 20 }, false));
    const before = await save();
    expect(before).toMatchObject({ amount: 165, items: [{ catalogItemId: hosting.id, taxGroupId: null }] });
    await save({ id: before.id, expectedVersion: 1, items: [{ catalogItemId: filter.id, quantity: 1, unitPrice: 9 }] });
    await undo((await editsOf(before.id))[0]!);
    expect(await read(before.id)).toMatchObject({ items: before.items, amount: 165 });

    // The item is taxed otherwise from now on, and so are the sales to come.
    await editItem(hosting, 1, { taxGroupId: "high" });
    await create(before.id);
    expect(await sales()).toEqual([expect.objectContaining({ amount: 180, taxAmount: 30 })]);
  });

  it("bill the price agreed, with its tax in it or not as it was then, whatever the price list or the business says since", async () => {
    const { service, customer, hosting, save, read, create, sales } = await recurringFile();
    await changeSettings(service, "settings.updateCountrySettings", taxes({ vat: 24 }, true));
    const line = { catalogItemId: hosting.id, quantity: 1 };
    const { id } = await save({ items: [{ ...line, unitPrice: 124 }] });
    const billed = { amount: 124, netAmount: 100, taxAmount: 24 };
    await create(id);

    // The customer gets a list whose prices are without tax, then the business prices without it too.
    const list = await mutate(service, "priceLists.upsertPriceList", { name: "Trade", adjustmentPercent: 0, pricesIncludeTax: false, items: [{ ...line, minQuantity: 1, unitPrice: 90 }] });
    await saveCustomer(service, "Jane", { id: customer.publicId, expectedVersion: await versionOf(service, "customers.getCustomer", customer.publicId), priceListId: list.id });
    await create(id);
    await changeSettings(service, "settings.updateCountrySettings", { pricesIncludeTax: false });
    await create(id);
    expect(await sales()).toEqual([1, 2, 3].map(() => expect.objectContaining(billed)));

    // Read and saved again with a note, it is still that price.
    const { items, nextDueDate, version } = await read(id);
    expect(await save({ id, expectedVersion: version, items, nextDueDate, notes: "Contract 12" })).toMatchObject({ amount: 124, items: [{ unitPrice: 124, pricesIncludeTax: true }] });
    // A price looked up now is as the list has it, whatever is said of the one it replaces.
    const listed = await save({ items: [{ ...line, pricesIncludeTax: true }] });
    expect(listed).toMatchObject({ amount: 111.6, items: [{ unitPrice: 90, pricesIncludeTax: false }] });
  });

  it("keep the currency they were agreed in, and sell in it", async () => {
    const { service, hosting, save, read, create, sales } = await recurringFile();
    const items = [{ catalogItemId: hosting.id, quantity: 1, unitPrice: 124.5 }];
    const { id } = await save({ items });
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "JPY" });
    await create(id);
    expect(await sales()).toEqual([expect.objectContaining({ amount: 124.5, currency: "EUR" })]);

    const { nextDueDate, version } = await read(id);
    expect(await save({ id, expectedVersion: version, items, nextDueDate, notes: "Contract 12" })).toMatchObject({ amount: 124.5, currency: "EUR" });
    const { reminders } = await call(service, "reminders.listReminders");
    expect(reminders.find((one: any) => one.entityId === id)).toMatchObject({ amount: 124.5, currency: "EUR" });
    // One agreed from now on is in the new currency, which has no decimals.
    expect(await save({ items })).toMatchObject({ amount: 125, currency: "JPY" });
  });

  it("keep History from undoing the creation of an item they sell", async () => {
    const { service, catalogItem, save, undo } = await recurringFile();
    const rent = await catalogItem("Rent", "service");
    const { id } = await save({ items: [{ catalogItemId: rent.id, quantity: 1, unitPrice: 50 }] });
    const [created] = (await call(service, "activity.list", { entityId: rent.id })).entries;
    expect(await undo(created)).toMatchObject({ reversed: false, blockers: [{ label: "Recurring sale", count: 1 }] });
    await mutate(service, "recurringSales.deleteRecurringSale", { id });
    expect(await undo(created)).toEqual({ reversed: true });
  });

  it("give back their dates newest first in History, so no period is billed twice or left out", async () => {
    const { save, read, create, editsOf, undo } = await recurringFile();
    const schedule = async (id: string) => {
      const { recurrence, firstDueDate, postedCount, nextDueDate, isActive } = await read(id);
      return { recurrence, firstDueDate, postedCount, nextDueDate, isActive };
    };
    const { id } = await save({ recurrence: { ...monthly, count: 3 } });
    const states = [await schedule(id)];
    const step = async () => {
      await create(id);
      states.push(await schedule(id));
    };
    const edit = async (fields: Record<string, unknown>) => {
      const { recurrence, nextDueDate, version } = await read(id);
      await save({ id, expectedVersion: version, recurrence, nextDueDate, ...fields });
      states.push(await schedule(id));
    };
    await step();
    await edit({ recurrence: { ...monthly, interval: 2 } });
    await step();
    await edit({ nextDueDate: "2026-07-15" });
    await edit({ notes: "Contract 12" });

    const edits = await editsOf(id);
    // A note is no part of it: it can go at any time.
    expect(await undo(edits.pop()!)).toEqual({ reversed: true });
    states.pop();
    for (const [index, older] of edits.slice(0, -1).entries()) {
      expect(await undo(older)).toMatchObject({ reversed: false, blockers: [{ label: "Later change to its due dates", count: edits.length - 1 - index }] });
    }
    while (edits.length) {
      expect(await schedule(id)).toEqual(states.pop());
      expect(await undo(edits.pop()!)).toEqual({ reversed: true });
    }
    expect(await schedule(id)).toEqual(states[0]);
  });

  it("need attention from a week before they are due, until the sale is made", async () => {
    const { service, customer, save, create } = await recurringFile();
    const attention = async () => (await call(service, "reminders.listReminders")).reminders.filter((one: any) => one.category === "recurring_sale");
    await save({ nextDueDate: day(8) });
    const { id } = await save({ nextDueDate: day(7) });
    const late = await save({ nextDueDate: day(-1) });
    expect(await attention()).toEqual([
      expect.objectContaining({ entityId: late.id, severity: "warning", meta: { overdue: true } }),
      { id: `recurring_sale:${id}`, category: "recurring_sale", severity: "info", name: customer.fullName, entityId: id, amount: 150, currency: "EUR", date: day(7), meta: { overdue: false }, link: { to: "sales" } },
    ]);
    await create(id);
    await create(late.id);
    expect(await attention()).toEqual([]);
  });
});
