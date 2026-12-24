// Customer sales with their lines, per-line stock impacts and payment fields,
// on a fresh business file through the local service's dispatch. Register
// closures are in register-closures.test.ts.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { call, mutate, freshBusinessFile, inspect, addLocation } from "./helpers";

/**
 * A business file with a customer Alice, 100 Steel in stock, a made-in-house
 * Widget that takes 2 Steel each and a Consulting service.
 */
async function salesFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  await addLocation(service, "HQ", "warehouse");
  const customer = await mutate(service, "customers.upsertCustomer", { fullName: "Alice", country: "GRC" });
  const steel = await mutate(service, "inventory.upsertInventoryItem", { sku: "STEEL", name: "Steel", currentStock: 100, costPrice: 2 });
  const widget = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Widget",
    defaultPrice: 10,
    vatRate: 24,
    unitLabel: "pcs",
    itemType: "product",
    isMadeInHouse: true,
    manualTemplate: { templateName: "Widget" },
  });
  await mutate(service, "productComponents.upsertProductComponent", { productId: widget.id, inventoryItemId: steel.id, quantityRequired: 2 });
  const consulting = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Consulting",
    defaultPrice: 50,
    vatRate: 24,
    unitLabel: "hour",
    itemType: "service",
    manualTemplate: { templateName: "Consulting" },
  });
  const stock = async () => (await call(service, "inventory.getInventoryItem", { id: steel.id })).currentStock;
  const purchases = async () => (await call(service, "customers.getCustomer", { id: customer.publicId })).totalPurchases;
  return { ...file, customer, steel, widget, consulting, stock, purchases };
}

const widgetSale = (widget: { id: string }, customerId: string | undefined, quantity: number, extra: Record<string, unknown> = {}) => ({
  id: "SAL-AAAA1111",
  customerId,
  date: "2026-02-01",
  paymentMethod: "cash",
  items: [{ id: "SLI-AAAA1111", catalogItemId: widget.id, quantity, unitPrice: 10 }],
  ...extra,
});

describe("saving a sale", () => {
  it("takes the made-in-house components out of stock and adds to the customer's purchases", async () => {
    const { service, customer, widget, stock, purchases } = await salesFile();
    expect(await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3))).toEqual((await call(service, "customerSales.listCustomerSales"))[0]);

    expect(await stock()).toBe(94);
    expect(await purchases()).toBe(30);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([
      expect.objectContaining({
        id: "SAL-AAAA1111",
        customerId: customer.publicId,
        customerName: "Alice",
        date: "2026-02-01",
        amount: 30,
        paymentStatus: "paid",
        paidAmount: 30,
        items: [expect.objectContaining({ id: "SLI-AAAA1111", catalogItemId: widget.id, quantity: 3, unitPrice: 10, lineTotal: 30 })],
      }),
    ]);
    // A customer's own sales are asked for by id; another customer has none.
    expect(await call(service, "customerSales.listCustomerSales", { customerId: customer.publicId })).toHaveLength(1);
    expect(await call(service, "customerSales.listCustomerSales", { customerId: "CUS-NOBODY00" })).toEqual([]);
  });

  it("moves the purchases to the new customer when an edit changes the customer, and back when it is undone", async () => {
    const { service, customer, widget, purchases } = await salesFile();
    const bob = await mutate(service, "customers.upsertCustomer", { fullName: "Bob", country: "GRC" });
    const bobsPurchases = async () => (await call(service, "customers.getCustomer", { id: bob.publicId })).totalPurchases;
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, bob.publicId, 3, { expectedVersion: 1 }));
    expect([await purchases(), await bobsPurchases()]).toEqual([0, 30]);

    const edit = (await call(service, "activity.list")).entries.find((e: any) => e.entityType === "customer_sale" && e.action === "update");
    await mutate(service, "activity.reverse", { id: edit.id });
    expect([await purchases(), await bobsPurchases()]).toEqual([30, 0]);
  });

  it("lists a sale's lines in the order they were entered, not by their ids", async () => {
    const { service, customer, widget, consulting } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", {
      ...widgetSale(widget, customer.publicId, 1),
      items: [
        { id: "SLI-ZZZZ0001", catalogItemId: consulting.id, quantity: 1, unitPrice: 50 },
        { id: "SLI-AAAA0002", catalogItemId: widget.id, quantity: 1, unitPrice: 10 },
      ],
    });
    const [sale] = await call(service, "customerSales.listCustomerSales");
    expect(sale.items.map((line: any) => line.id)).toEqual(["SLI-ZZZZ0001", "SLI-AAAA0002"]);
  });

  it("makes a big spender a VIP, and undoing the sale takes the segment back by the same rule", async () => {
    const { service, customer, widget, consulting } = await salesFile();
    const segment = async () => (await call(service, "customers.getCustomer", { id: customer.publicId })).customerSegment;
    await mutate(service, "customerSales.upsertCustomerSale", {
      ...widgetSale(widget, customer.publicId, 1),
      items: [{ catalogItemId: consulting.id, quantity: 21, unitPrice: 50 }],
    });
    expect(await segment()).toBe("vip");

    // A save does not set it: the segment is the sales' alone.
    const saved = await call(service, "customers.getCustomer", { id: customer.publicId });
    await mutate(service, "customers.upsertCustomer", {
      id: customer.publicId,
      expectedVersion: saved.version,
      fullName: saved.fullName,
      country: saved.country,
      customerSegment: "new",
    });
    expect(await segment()).toBe("vip");

    const created = (await call(service, "activity.list")).entries.find((e: any) => e.entityType === "customer_sale" && e.action === "create");
    await mutate(service, "activity.reverse", { id: created.id });
    expect(await segment()).toBe("new");
  });
});

/** The sale movements on an item, oldest first: quantity and stock after. */
const movements = async (service: LocalService, itemId: string) =>
  ((await call(service, "inventory.listStockMovements", { itemId })) as any[])
    .filter((m) => m.movementType === "sale")
    .reverse()
    .map((m) => [m.quantity, m.stockAfter]);

describe("what was paid of a sale", () => {
  it("says the payment status when none is sent: a new sale is paid, and an edit keeps the sale's", async () => {
    const { service, customer, widget } = await salesFile();
    const save = (extra: Record<string, unknown>) => mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3, extra)); // 30
    const paid = await save({});
    expect(paid).toMatchObject({ paymentStatus: "paid", paidAmount: 30 });

    const part = await save({ paidAmount: 10, expectedVersion: paid.version });
    expect(part).toMatchObject({ paymentStatus: "partial", paidAmount: 10 });
    const noted = await save({ notes: "Pays the rest on Friday", expectedVersion: part.version });
    expect(noted).toMatchObject({ paymentStatus: "partial", paidAmount: 10 });
    const none = await save({ paidAmount: 0, expectedVersion: noted.version });
    expect(none).toMatchObject({ paymentStatus: "unpaid", paidAmount: 0 });
    expect(await save({ paidAmount: 30, expectedVersion: none.version })).toMatchObject({ paymentStatus: "paid", paidAmount: 30 });
  });

  it("is refused for a customer there is not, naming the id", async () => {
    const { service, widget } = await salesFile();
    await expect(mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, "CUS-NOTTHERE", 1))).rejects.toMatchObject({
      code: "RECORD_NOT_FOUND",
      message: "Customer not found",
      details: { id: "CUS-NOTTHERE" },
    });
  });
});

describe("a line sent twice in one sale", () => {
  it("is refused, leaving the total and the stock as they were", async () => {
    const { service, customer, widget, stock, purchases } = await salesFile();
    const sale = widgetSale(widget, customer.publicId, 3);
    await mutate(service, "customerSales.upsertCustomerSale", sale);
    await expect(mutate(service, "customerSales.upsertCustomerSale", { ...sale, expectedVersion: 1, items: [...sale.items, ...sale.items] })).rejects.toMatchObject({
      status: 400,
      message: "Sale line SLI-AAAA1111 appears more than once",
    });
    expect(await stock()).toBe(94);
    expect(await purchases()).toBe(30);
  });
});

describe("a line's price", () => {
  it("may be zero (a free item) but never negative, on a sale as on every document line", async () => {
    const { service, customer, consulting } = await salesFile();
    const sale = (unitPrice: number) =>
      mutate(service, "customerSales.upsertCustomerSale", {
        customerId: customer.publicId,
        date: "2026-02-01",
        paymentMethod: "cash",
        items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 50 }, { catalogItemId: consulting.id, quantity: 1, unitPrice }],
      });

    await sale(0);
    const [saved] = await call(service, "customerSales.listCustomerSales");
    expect(saved.items[1]).toMatchObject({ unitPrice: 0, lineTotal: 0 });
    await expect(sale(-5)).rejects.toThrow("Unit price cannot be negative");
    await expect(
      mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: -5 }] }),
    ).rejects.toThrow("Unit price cannot be negative");
  });
});

describe("a price sent empty", () => {
  it("takes the catalog's price, as a price left out does, on a sale and on a quote", async () => {
    const { service, customer, consulting } = await salesFile();
    const items = [{ catalogItemId: consulting.id, quantity: 1, unitPrice: null }];
    await mutate(service, "customerSales.upsertCustomerSale", { customerId: customer.publicId, date: "2026-02-01", paymentMethod: "cash", items });
    expect((await call(service, "customerSales.listCustomerSales"))[0]).toMatchObject({ amount: 50, items: [{ unitPrice: 50 }] });
    expect(await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items })).toMatchObject({ items: [{ unitPrice: 50 }] });
  });
});

describe("saving a sale as it already is", () => {
  it("changes nothing: no new version, no stock movement, no History entry, and sending a new one twice is no clash", async () => {
    const { service, customer, widget, steel } = await salesFile();
    const args = widgetSale(widget, customer.publicId, 3);
    await mutate(service, "customerSales.upsertCustomerSale", args);
    const before = { moves: await movements(service, steel.id), entries: (await call(service, "activity.list")).entries.length };

    await mutate(service, "customerSales.upsertCustomerSale", { ...args, expectedVersion: 1 });
    await mutate(service, "customerSales.upsertCustomerSale", { ...args, notes: "", expectedVersion: 1 });

    expect((await call(service, "customerSales.listCustomerSales"))[0].version).toBe(1);
    expect({ moves: await movements(service, steel.id), entries: (await call(service, "activity.list")).entries.length }).toEqual(before);
  });
});

describe("a repeated client mutation id", () => {
  it("returns the same sale and writes no second line, stock impact or stock movement", async () => {
    const { service, path, customer, widget, steel, stock } = await salesFile();
    const args = { ...widgetSale(widget, customer.publicId, 3), clientMutationId: "sale1" };
    const first = await call(service, "customerSales.upsertCustomerSale", args);
    expect(await call(service, "customerSales.upsertCustomerSale", args)).toEqual(first);

    expect(await stock()).toBe(94);
    expect(await movements(service, steel.id)).toEqual([[-6, 94]]);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM customer_sales")).toEqual([{ n: 1 }]);
    expect(db.all("SELECT count(*) AS n FROM customer_sale_items")).toEqual([{ n: 1 }]);
    expect(db.all("SELECT count(*) AS n FROM customer_sale_item_stock_impacts")).toEqual([{ n: 1 }]);
  });

  it("with other details is refused, changing nothing", async () => {
    const { service, customer, widget, stock } = await salesFile();
    await call(service, "customerSales.upsertCustomerSale", { ...widgetSale(widget, customer.publicId, 3), clientMutationId: "sale1" });
    await expect(
      call(service, "customerSales.upsertCustomerSale", { ...widgetSale(widget, customer.publicId, 999), clientMutationId: "sale1" }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
    expect(await stock()).toBe(94);
  });
});

describe("stock", () => {
  it("refuses a sale that needs more than is in stock, writing nothing", async () => {
    const { service, path, customer, widget, stock } = await salesFile();
    await expect(
      mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 1000)),
    ).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/^Not enough stock for this sale \(in stock \/ needed\): Steel/) });
    expect(await stock()).toBe(100);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM customer_sales")).toEqual([{ n: 0 }]);
  });

  it("follows an edit: the old lines' stock comes back and the new lines' goes out", async () => {
    const { service, customer, widget, steel, stock, purchases } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 5, { expectedVersion: 1 }));

    expect(await stock()).toBe(90);
    expect(await purchases()).toBe(50);
    expect(await movements(service, steel.id)).toEqual([
      [-6, 94],
      [6, 100],
      [-10, 90],
    ]);
    expect((await call(service, "customerSales.listCustomerSales"))[0]).toMatchObject({ amount: 50, items: [{ quantity: 5 }] });
  });

  it("comes back when the sale is deleted, and the customer's purchases go back down", async () => {
    const { service, customer, widget, steel, stock, purchases } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 5));
    expect(await mutate(service, "customerSales.deleteCustomerSale", { id: "SAL-AAAA1111" })).toEqual({ success: true });

    expect(await stock()).toBe(100);
    expect(await purchases()).toBe(0);
    expect(await movements(service, steel.id)).toEqual([
      [-10, 90],
      [10, 100],
    ]);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([]);
  });

  it("is untouched by a service sale with no customer", async () => {
    const { service, consulting, stock } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", {
      date: "2026-02-03",
      paymentMethod: "card",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 50 }],
    });
    expect(await stock()).toBe(100);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([
      expect.objectContaining({ id: expect.stringMatching(/^SAL-/), customerId: null, amount: 50 }),
    ]);
  });

  it("goes out for each bundle child's components, and comes back when the bundle sale is deleted", async () => {
    const { service, widget, stock } = await salesFile();
    const combo = await mutate(service, "catalog.upsertCatalogItem", {
      customName: "Combo",
      defaultPrice: 99,
      itemType: "bundle",
      manualTemplate: { templateName: "Combo" },
    });
    await mutate(service, "productBundles.upsertBundleComponent", { productId: combo.id, childProductId: widget.id, quantityRequired: 2 });
    const sale = { id: "SAL-CCCC3333", date: "2026-02-04", paymentMethod: "cash", items: [{ catalogItemId: combo.id, quantity: 1, unitPrice: 99 }] };

    await mutate(service, "customerSales.upsertCustomerSale", sale);
    expect(await stock()).toBe(96);
    await mutate(service, "customerSales.deleteCustomerSale", { id: sale.id });
    expect(await stock()).toBe(100);
  });
});

describe("History", () => {
  const saleEntries = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Array<{ id: string; action: string; entityType: string; changeSource: string }>)
      .filter((e) => e.entityType === "customer_sale")
      .reverse(); // oldest first
  const undo = (service: LocalService, id: string) => mutate(service, "activity.reverse", { id });

  it("records creating, editing and deleting a sale with the desktop app as change source", async () => {
    const { service, customer, widget } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 5, { expectedVersion: 1 }));
    await mutate(service, "customerSales.deleteCustomerSale", { id: "SAL-AAAA1111" });

    expect((await saleEntries(service)).map((e) => [e.action, e.changeSource])).toEqual([
      ["create", "desktop"],
      ["update", "desktop"],
      ["delete", "desktop"],
    ]);
  });

  it("undoing a deletion brings back the sale, its lines and the stock it took", async () => {
    const { service, customer, widget, stock, purchases } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.deleteCustomerSale", { id: "SAL-AAAA1111" });
    expect(await stock()).toBe(100);

    expect(await undo(service, (await saleEntries(service))[1].id)).toEqual({ reversed: true });
    expect(await stock()).toBe(94);
    expect(await purchases()).toBe(30);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([
      expect.objectContaining({ id: "SAL-AAAA1111", amount: 30, items: [expect.objectContaining({ id: "SLI-AAAA1111", quantity: 3 })] }),
    ]);
    // Deleting it again gives the stock back once more, from the restored impacts.
    await mutate(service, "customerSales.deleteCustomerSale", { id: "SAL-AAAA1111" });
    expect(await stock()).toBe(100);
  });

  it("undoing a creation removes the sale and gives its stock back", async () => {
    const { service, customer, widget, stock, purchases } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));

    expect(await undo(service, (await saleEntries(service))[0].id)).toEqual({ reversed: true });
    expect(await stock()).toBe(100);
    expect(await purchases()).toBe(0);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([]);
    const undone = (await call(service, "activity.list")).entries[0];
    expect(undone).toMatchObject({ action: "reverse", entityType: "customer_sale", changeSource: "desktop" });
  });

  it("undoing an edit puts back the old lines, amount and stock", async () => {
    const { service, customer, widget, stock, purchases } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 5, { expectedVersion: 1 }));
    expect(await stock()).toBe(90);

    expect(await undo(service, (await saleEntries(service))[1].id)).toEqual({ reversed: true });
    expect(await stock()).toBe(94);
    expect(await purchases()).toBe(30);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([
      expect.objectContaining({ amount: 30, items: [expect.objectContaining({ id: "SLI-AAAA1111", quantity: 3, lineTotal: 30 })] }),
    ]);
  });

  it("undoes edits of the lines newest first: an older one under a newer would leave the customer's purchases wrong", async () => {
    const { service, customer, widget, stock, purchases } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 5, { expectedVersion: 1 }));
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 7, { expectedVersion: 2 }));
    const [, older, newer] = await saleEntries(service);

    expect(await undo(service, older.id)).toMatchObject({ reversed: false, blockers: [{ label: "Later change to its amounts", count: 1 }] });
    expect(await undo(service, newer.id)).toEqual({ reversed: true });
    expect(await undo(service, older.id)).toEqual({ reversed: true });
    expect([await stock(), await purchases()]).toEqual([94, 30]);
  });

  it("undoing a note-only edit leaves the lines and the stock to later edits", async () => {
    const { service, customer, widget, stock } = await salesFile();
    const sale = (quantity: number, extra: Record<string, unknown>) => mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, quantity, extra));
    await sale(3, {});
    await sale(3, { notes: "Call back", expectedVersion: 1 });
    await sale(5, { notes: "Call back", expectedVersion: 2 });
    expect(await stock()).toBe(90);

    expect(await undo(service, (await saleEntries(service))[1].id)).toEqual({ reversed: true });
    expect(await stock()).toBe(90);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([
      expect.objectContaining({ amount: 50, notes: undefined, items: [expect.objectContaining({ quantity: 5, lineTotal: 50 })] }),
    ]);
  });

  it("undoing a date-only edit puts back the customer's last purchase date", async () => {
    const { service, customer, widget } = await salesFile();
    const lastPurchase = async () => (await call(service, "customers.getCustomer", { id: customer.publicId })).lastPurchaseDate;
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3, { date: "2026-03-15", expectedVersion: 1 }));
    expect(await lastPurchase()).toBe("2026-03-15");

    expect(await undo(service, (await saleEntries(service))[1].id)).toEqual({ reversed: true });
    expect(await lastPurchase()).toBe("2026-02-01");
  });

  it("refuses to undo a deletion while the stock it would take is gone, changing nothing", async () => {
    const { service, customer, widget, steel, stock } = await salesFile();
    await mutate(service, "customerSales.upsertCustomerSale", widgetSale(widget, customer.publicId, 3));
    await mutate(service, "customerSales.deleteCustomerSale", { id: "SAL-AAAA1111" });
    await mutate(service, "inventory.createStockMovement", { itemId: steel.id, movementType: "adjustment", quantity: -98 });
    expect(await stock()).toBe(2);

    await expect(undo(service, (await saleEntries(service))[1].id)).rejects.toMatchObject({ status: 409 });
    expect(await stock()).toBe(2);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([]);
  });
});

describe("price lists", () => {
  it("a sale to a customer with a price list gets that list's prices, as the sale dialog asks for them", async () => {
    const { service, consulting } = await salesFile();
    const list = await mutate(service, "priceLists.upsertPriceList", {
      name: "Wholesale",
      adjustmentPercent: -10,
      items: [{ catalogItemId: consulting.id, minQuantity: 5, unitPrice: 40 }],
    });
    const buyer = await mutate(service, "customers.upsertCustomer", { fullName: "Buyer SA", country: "GRC", priceListId: list.id });
    const priced = async (quantity: number) =>
      (await call(service, "priceLists.getResolvedPrices", { customerId: buyer.publicId, lines: [{ catalogItemId: consulting.id, quantity }] }))
        .prices[0].unitPrice;
    // The list's adjustment below its tier, the tier from 5 up; the default price (50) for a customer without one.
    expect([await priced(1), await priced(5)]).toEqual([45, 40]);

    await mutate(service, "customerSales.upsertCustomerSale", {
      customerId: buyer.publicId,
      date: "2026-02-05",
      paymentMethod: "cash",
      items: [
        { catalogItemId: consulting.id, quantity: 1, unitPrice: await priced(1) },
        { catalogItemId: consulting.id, quantity: 5, unitPrice: await priced(5) },
      ],
    });
    const [sale] = await call(service, "customerSales.listCustomerSales");
    expect(sale.amount).toBe(245);
    expect(sale.items.map((i: any) => [i.quantity, i.unitPrice, i.lineTotal]).sort()).toEqual([
      [1, 45, 45],
      [5, 40, 200],
    ]);
    expect(
      (await call(service, "priceLists.getResolvedPrices", { lines: [{ catalogItemId: consulting.id, quantity: 1 }] })).prices[0].unitPrice,
    ).toBe(50);
  });
});
