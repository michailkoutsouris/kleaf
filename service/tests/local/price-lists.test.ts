// Price lists with quantity tiers and a percentage adjustment, their assignment
// to customers, customer credit limits and the price oracle, on a fresh
// business file through the local service's dispatch.
import { describe, expect, it } from "vitest";

import { resolveUnitPrice } from "../../src/routes/priceLists";
import type { LocalService } from "../../src/local/service";
import { call, mutate, freshBusinessFile, inspect, changeSettings, versionOf } from "./helpers";

type Tier = { id: string; catalogItemId: string; minQuantity: number; unitPrice: number };
type PriceList = { id: string; name: string; adjustmentPercent: number; pricesIncludeTax: boolean; notes: string | null; items: Tier[] };

const saveList = (service: LocalService, args: Record<string, unknown>) =>
  mutate(service, "priceLists.upsertPriceList", args) as Promise<PriceList>;

const saveCustomer = (service: LocalService, args: Record<string, unknown>) =>
  mutate(service, "customers.upsertCustomer", {
    customerType: "business",
    fullName: "Buyer",
    companyName: "Buyer SA",
    email: "b@x.example",
    country: "GRC",
    preferredContactMethod: "email",
    marketingConsent: false,
    ...args,
  });

/** A business file with a location and two catalog items: Widget (100) and Gadget (50). */
async function pricedFile() {
  const file = await freshBusinessFile();
  // The business default the lists take: tax-included catalog prices.
  await changeSettings(file.service, "settings.updateCountrySettings", { pricesIncludeTax: true });
  await mutate(file.service, "locations.upsertLocation", { name: "HQ", type: "warehouse" });
  const item = (customName: string, defaultPrice: number) =>
    mutate(file.service, "catalog.upsertCatalogItem", {
      customName,
      defaultPrice,
      vatRate: 24,
      unitLabel: "pcs",
      itemType: "product",
      manualTemplate: { categoryCode: "46", categoryLabel: "Trade", templateName: customName },
    }) as Promise<{ id: string }>;
  return { ...file, widget: await item("Widget", 100), gadget: await item("Gadget", 50) };
}

describe("price resolution", () => {
  const tiers = [
    { minQuantity: 1, unitPrice: 90 },
    { minQuantity: 10, unitPrice: 80 },
    { minQuantity: 50, unitPrice: 70 },
  ];

  it("takes the highest matching quantity tier first", () => {
    expect(resolveUnitPrice({ tiers, quantity: 1, defaultPrice: 100, adjustmentPercent: -5 }).unitPrice).toBe(90);
    expect(resolveUnitPrice({ tiers, quantity: 9, defaultPrice: 100, adjustmentPercent: null }).unitPrice).toBe(90);
    expect(resolveUnitPrice({ tiers, quantity: 10, defaultPrice: 100, adjustmentPercent: null }).unitPrice).toBe(80);
    expect(resolveUnitPrice({ tiers, quantity: 200, defaultPrice: 100, adjustmentPercent: null })).toEqual({
      unitPrice: 70,
      source: "tier",
      minQuantity: 50,
    });
    // A missing or zero quantity counts as 1.
    expect(resolveUnitPrice({ tiers, quantity: 0, defaultPrice: 100, adjustmentPercent: null }).unitPrice).toBe(90);
  });

  it("then the list's adjustment on the default price, then the default price, rounded to 2 decimals", () => {
    expect(resolveUnitPrice({ tiers: [], quantity: 5, defaultPrice: 100, adjustmentPercent: -10 })).toEqual({
      unitPrice: 90,
      source: "adjustment",
    });
    expect(resolveUnitPrice({ tiers: [], quantity: 1, defaultPrice: 100, adjustmentPercent: 5 }).unitPrice).toBe(105);
    expect(resolveUnitPrice({ tiers: [], quantity: 5, defaultPrice: 100, adjustmentPercent: 0 })).toEqual({
      unitPrice: 100,
      source: "default",
    });
    expect(resolveUnitPrice({ tiers: [], quantity: 1, defaultPrice: null, adjustmentPercent: -10 }).unitPrice).toBeNull();
    expect(resolveUnitPrice({ tiers: [], quantity: 1, defaultPrice: 9.99, adjustmentPercent: -12.5 }).unitPrice).toBe(8.74);
    expect(resolveUnitPrice({ tiers: [], quantity: 1, defaultPrice: 33.33, adjustmentPercent: -10 }).unitPrice).toBe(30);
  });
});

describe("price lists", () => {
  it("are created with sorted tiers, edited with their tiers replaced, and refuse unknown items and duplicate tiers", async () => {
    const { service, widget } = await pricedFile();

    const list = await saveList(service, {
      name: "Wholesale",
      adjustmentPercent: -5,
      items: [
        { catalogItemId: widget.id, minQuantity: 10, unitPrice: 80 },
        { catalogItemId: widget.id, minQuantity: 1, unitPrice: 90 },
      ],
    });
    expect(list.id).toMatch(/^PLS-/);
    expect(list).toMatchObject({ name: "Wholesale", adjustmentPercent: -5, notes: null });
    expect(list.items.map((t) => [t.minQuantity, t.unitPrice])).toEqual([
      [1, 90],
      [10, 80],
    ]);
    expect(list.items.every((t) => /^PLI-/.test(t.id))).toBe(true);
    expect(await call(service, "priceLists.listPriceLists")).toEqual([list]);

    const edited = await saveList(service, {
      id: list.id,
      expectedVersion: await versionOf(service, "priceLists.listPriceLists", list.id),
      name: "Wholesale v2",
      adjustmentPercent: -10,
      items: [{ catalogItemId: widget.id, minQuantity: 5, unitPrice: 85 }],
    });
    expect(edited).toMatchObject({ id: list.id, name: "Wholesale v2", adjustmentPercent: -10 });
    expect(edited.items).toEqual([expect.objectContaining({ catalogItemId: widget.id, minQuantity: 5, unitPrice: 85 })]);

    await expect(
      saveList(service, { name: "Bad", items: [{ catalogItemId: "PSV-NOPE0000", unitPrice: 5 }] }),
    ).rejects.toMatchObject({ status: 404, code: "RECORD_NOT_FOUND", message: "Product / service not found", details: { id: "PSV-NOPE0000" } });
    await expect(
      saveList(service, {
        name: "Dup",
        items: [
          { catalogItemId: widget.id, minQuantity: 1, unitPrice: 5 },
          { catalogItemId: widget.id, minQuantity: 1, unitPrice: 6 },
        ],
      }),
    ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/has two tiers from quantity/) });
    // A tier starts at quantity 1: a lower one is refused, never raised to 1 behind the owner's back.
    await expect(
      saveList(service, { name: "Half", items: [{ catalogItemId: widget.id, minQuantity: 0.5, unitPrice: 5 }] }),
    ).rejects.toMatchObject({ status: 400 });
    expect((await call(service, "priceLists.listPriceLists")).map((l: PriceList) => l.name)).toEqual(["Wholesale v2"]);
  });

  it("undoing a list's creation removes its tiers with it, each with a new version", async () => {
    const { service, path, widget } = await pricedFile();
    const list = await saveList(service, { name: "Wholesale", items: [{ catalogItemId: widget.id, minQuantity: 1, unitPrice: 90 }] });
    const entries = (await call(service, "activity.list")).entries as Array<{ id: string; entityId: string; action: string }>;
    const created = entries.find((e) => e.entityId === list.id && e.action === "create")!;
    expect(await mutate(service, "activity.reverse", { id: created.id })).toEqual({ reversed: true });

    const { all } = await inspect(path);
    const [parent] = all("SELECT deleted_at FROM price_lists WHERE public_id = ?", list.id);
    expect(all("SELECT deleted_at, version FROM price_list_items WHERE price_list_id = ?", list.id)).toEqual([
      { deleted_at: parent.deleted_at, version: 2 },
    ]);
  });

  it("price a customer's lines through their list, and others at the default price", async () => {
    const { service, widget, gadget } = await pricedFile();
    const list = await saveList(service, {
      name: "Wholesale",
      adjustmentPercent: -10,
      items: [{ catalogItemId: widget.id, minQuantity: 5, unitPrice: 85 }],
    });
    const customer = await saveCustomer(service, { priceListId: list.id, creditLimit: 500 });
    expect(customer).toMatchObject({ priceListId: list.id, creditLimit: 500 });

    const resolved = await call(service, "priceLists.getResolvedPrices", {
      customerId: customer.publicId,
      lines: [
        { catalogItemId: widget.id, quantity: 3 }, // below the tier: -10% of 100
        { catalogItemId: widget.id, quantity: 7 }, // the 5+ tier
        { catalogItemId: gadget.id, quantity: 1 }, // no tier: -10% of 50
      ],
    });
    expect(resolved).toEqual({
      priceListId: list.id,
      priceListName: "Wholesale",
      prices: [
        { catalogItemId: widget.id, quantity: 3, unitPrice: 90, source: "adjustment", pricesIncludeTax: true },
        { catalogItemId: widget.id, quantity: 7, unitPrice: 85, source: "tier", minQuantity: 5, pricesIncludeTax: true },
        { catalogItemId: gadget.id, quantity: 1, unitPrice: 45, source: "adjustment", pricesIncludeTax: true },
      ],
    });

    expect(
      await call(service, "priceLists.getResolvedPrices", { lines: [{ catalogItemId: widget.id, quantity: 3 }] }),
    ).toEqual({
      priceListId: null,
      priceListName: null,
      prices: [{ catalogItemId: widget.id, quantity: 3, unitPrice: 100, source: "default", pricesIncludeTax: true }],
    });

    await expect(saveCustomer(service, { fullName: "X", priceListId: "PLS-NOPE0000" })).rejects.toMatchObject({
      status: 404,
      message: "Price list not found",
    });
  });
});

describe("a line sold without a price", () => {
  it("takes the customer's price, on a sale and on a quote alike", async () => {
    const { service, widget } = await pricedFile();
    const list = await saveList(service, { name: "Wholesale", adjustmentPercent: -10, items: [] });
    const customer = await saveCustomer(service, { priceListId: list.id });
    const line = { catalogItemId: widget.id, quantity: 2 };

    await mutate(service, "customerSales.upsertCustomerSale", { customerId: customer.publicId, date: "2026-06-01", paymentMethod: "cash", items: [line] });
    const [sale] = await call(service, "customerSales.listCustomerSales");
    expect(sale.items[0]).toMatchObject({ unitPrice: 90, quantity: 2 });
    const quote = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [line] });
    expect(quote.items[0]).toMatchObject({ unitPrice: 90, quantity: 2 });
  });
});

describe("customer credit limits", () => {
  it("report what unpaid and partly paid sales leave of the limit", async () => {
    const { service, widget } = await pricedFile();
    const customer = await saveCustomer(service, { creditLimit: 500 });
    const sale = (id: string, amount: number, paymentStatus: string, paidAmount = 0) =>
      mutate(service, "customerSales.upsertCustomerSale", {
        id,
        customerId: customer.publicId,
        date: "2026-06-01",
        paymentMethod: "transfer",
        paymentStatus,
        paidAmount,
        items: [{ catalogItemId: widget.id, quantity: 1, unitPrice: amount }],
      });
    await sale("SAL-PLST0001", 300, "unpaid");
    await sale("SAL-PLST0002", 200, "partial", 50);
    await sale("SAL-PLST0003", 999, "paid");

    expect(await call(service, "customers.getCreditStatus", { customerId: customer.publicId })).toEqual({
      currency: "EUR",
      creditLimit: 500,
      outstanding: 450,
      available: 50,
      exceeded: false,
    });

    // Editing an existing unpaid sale excludes its stored balance, so keeping it at 300 stays under the 500 limit.
    expect(
      await call(service, "customers.getCreditStatus", {
        customerId: customer.publicId,
        excludeSaleId: "SAL-PLST0001",
        draftBalance: 300,
      }),
    ).toEqual({
      currency: "EUR",
      creditLimit: 500,
      outstanding: 150,
      available: 350,
      exceeded: false,
    });
    // Raising that same sale past what remains trips exceeded.
    expect(
      await call(service, "customers.getCreditStatus", {
        customerId: customer.publicId,
        excludeSaleId: "SAL-PLST0001",
        draftBalance: 400,
      }),
    ).toEqual({
      currency: "EUR",
      creditLimit: 500,
      outstanding: 150,
      available: 350,
      exceeded: true,
    });
    // A sale in another currency never gets summed into the EUR balance, nor compared to the EUR limit.
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 200, currency: "USD" });
    await sale("SAL-PLST0004", 600, "unpaid");
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 200, currency: "EUR" });
    expect(await call(service, "customers.getCreditStatus", { customerId: customer.publicId })).toEqual({
      currency: "EUR",
      creditLimit: 500,
      outstanding: 450,
      available: 50,
      exceeded: false,
    });
    expect(await call(service, "customers.getCreditStatus", { customerId: customer.publicId, currency: "USD", draftBalance: 100 })).toEqual({
      currency: "USD",
      creditLimit: null,
      outstanding: 600,
      available: null,
      exceeded: false,
    });
  });
});

describe("whether a price list's prices include tax", () => {
  it("is saved with the list, starts from the business default, and an edit that leaves it out keeps it", async () => {
    const { service, widget } = await pricedFile();
    const retail = await saveList(service, { name: "Retail", pricesIncludeTax: true, items: [] });
    const wholesale = await saveList(service, { name: "Wholesale", pricesIncludeTax: false, items: [] });
    expect([retail.pricesIncludeTax, wholesale.pricesIncludeTax]).toEqual([true, false]);
    expect((await call(service, "priceLists.listPriceLists")).map((l: PriceList) => [l.name, l.pricesIncludeTax])).toEqual([
      ["Retail", true],
      ["Wholesale", false],
    ]);

    const renamed = await saveList(service, { id: wholesale.id, expectedVersion: await versionOf(service, "priceLists.listPriceLists", wholesale.id), name: "Trade", items: [{ catalogItemId: widget.id, unitPrice: 80 }] });
    expect(renamed).toMatchObject({ name: "Trade", pricesIncludeTax: false });

    await changeSettings(service, "settings.updateCountrySettings", { pricesIncludeTax: false });
    expect(await saveList(service, { name: "Export", items: [] })).toMatchObject({ pricesIncludeTax: false });
  });
});

describe("deleting a price list", () => {
  it("is refused while customers use it, saying how many, and goes through once they are unassigned", async () => {
    const { service, path, widget } = await pricedFile();
    const list = await saveList(service, {
      name: "Wholesale",
      items: [{ catalogItemId: widget.id, minQuantity: 1, unitPrice: 90 }],
    });
    const first = await saveCustomer(service, { fullName: "First", priceListId: list.id });
    const second = await saveCustomer(service, { fullName: "Second", priceListId: list.id });

    await expect(mutate(service, "priceLists.deletePriceList", { id: list.id })).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      message: expect.stringContaining("2 customers"),
    });
    expect(await call(service, "priceLists.listPriceLists")).toHaveLength(1);

    await saveCustomer(service, { id: first.publicId, expectedVersion: await versionOf(service, "customers.getCustomer", first.publicId), fullName: "First" });
    await expect(mutate(service, "priceLists.deletePriceList", { id: list.id })).rejects.toMatchObject({
      message: expect.stringContaining("1 customer"),
    });
    await saveCustomer(service, { id: second.publicId, expectedVersion: await versionOf(service, "customers.getCustomer", second.publicId), fullName: "Second" });

    expect(await mutate(service, "priceLists.deletePriceList", { id: list.id })).toEqual({ success: true });
    expect(await call(service, "priceLists.listPriceLists")).toEqual([]);
    const db = await inspect(path);
    expect(db.all("SELECT deleted_at IS NOT NULL AS gone FROM price_list_items")).toEqual([{ gone: 1 }]);
  });
});

describe("price list saves", () => {
  it("return the same list for a repeated client mutation id, with no duplicate list or tier rows", async () => {
    const { service, path, widget } = await pricedFile();
    const args = {
      name: "Wholesale",
      adjustmentPercent: -5,
      items: [
        { catalogItemId: widget.id, minQuantity: 1, unitPrice: 90 },
        { catalogItemId: widget.id, minQuantity: 10, unitPrice: 80 },
      ],
      clientMutationId: "pl1",
    };

    const first = await saveList(service, args);
    expect(await saveList(service, args)).toEqual(first);
    await expect(saveList(service, { ...args, name: "Retail" })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });

    const db = await inspect(path);
    expect(db.all("SELECT public_id, name FROM price_lists")).toEqual([{ public_id: first.id, name: "Wholesale" }]);
    expect(db.all("SELECT min_quantity, unit_price FROM price_list_items ORDER BY min_quantity")).toEqual([
      { min_quantity: 1, unit_price: 90 },
      { min_quantity: 10, unit_price: 80 },
    ]);
  });

  it("refuse an edit based on a stale version and change nothing", async () => {
    const { service, path, widget } = await pricedFile();
    const created = await saveList(service, { name: "Wholesale", items: [{ catalogItemId: widget.id, unitPrice: 90 }] });
    expect(created).toMatchObject({ version: 1 });
    const edited = await saveList(service, { id: created.id, name: "Wholesale v2", items: [], expectedVersion: 1 });
    expect(edited).toMatchObject({ version: 2, items: [] });

    await expect(
      saveList(service, { id: created.id, name: "Stale edit", items: [], expectedVersion: 1 }),
    ).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      details: { expectedVersion: 1, currentVersion: 2 },
    });
    await expect(mutate(service, "priceLists.deletePriceList", { id: created.id, expectedVersion: 1 })).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
    const db = await inspect(path);
    expect(db.all("SELECT name, version, deleted_at FROM price_lists")).toEqual([
      { name: "Wholesale v2", version: 2, deleted_at: null },
    ]);
  });
});

describe("price list references", () => {
  it("are public ids the business file enforces: tiers to catalog items and lists, customers to lists", async () => {
    const { service, path, widget } = await pricedFile();
    const list = await saveList(service, { name: "Wholesale", items: [{ catalogItemId: widget.id, unitPrice: 90 }] });
    const customer = await saveCustomer(service, { priceListId: list.id });
    const db = await inspect(path, { writable: true });
    expect(db.all("SELECT price_list_id, catalog_item_id FROM price_list_items")).toEqual([
      { price_list_id: list.id, catalog_item_id: widget.id },
    ]);
    expect(db.all("SELECT price_list_id FROM customers")).toEqual([{ price_list_id: list.id }]);

    const tier = (listId: string, itemId: string) =>
      db.run(
        `INSERT INTO price_list_items (id, public_id, price_list_id, catalog_item_id, min_quantity, unit_price, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, 5, 0, 0)`,
        crypto.randomUUID(),
        `PLI-${crypto.randomUUID().slice(0, 8)}`,
        listId,
        itemId,
      );
    expect(() => tier(list.id, "PSV-NOPE0000")).toThrow(/FOREIGN KEY constraint failed/);
    expect(() => tier("PLS-NOPE0000", widget.id)).toThrow(/FOREIGN KEY constraint failed/);
    expect(() =>
      db.run("UPDATE customers SET price_list_id = 'PLS-NOPE0000' WHERE public_id = ?", customer.publicId),
    ).toThrow(/FOREIGN KEY constraint failed/);
    expect(() => db.run("DELETE FROM price_lists")).toThrow(/FOREIGN KEY constraint failed/);
  });
});

describe("deleting a catalog item in a price list", () => {
  it("reports its tiers, and a cascade delete removes them from the list", async () => {
    const { service, widget, gadget } = await pricedFile();
    await saveList(service, {
      name: "Wholesale",
      items: [
        { catalogItemId: widget.id, minQuantity: 1, unitPrice: 90 },
        { catalogItemId: gadget.id, minQuantity: 1, unitPrice: 45 },
      ],
    });

    await expect(mutate(service, "catalog.deleteCatalogItem", { id: widget.id })).rejects.toMatchObject({
      code: "DELETE_BLOCKED",
      details: { blockers: [{ key: "price_list_tiers", label: "Price list tier", kind: "cascade", count: 1 }] },
    });
    await mutate(service, "catalog.deleteCatalogItem", { id: widget.id, cascade: true });

    const [list] = await call(service, "priceLists.listPriceLists");
    expect(list.items.map((t: Tier) => t.catalogItemId)).toEqual([gadget.id]);
  });
});

describe("undoing a price list change from History", () => {
  type Entry = { id: string; action: string; entityType: string; entityId: string; reversible: boolean };
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Entry[]).filter((e) => e.entityType === "price_list").reverse(); // oldest first
  const undo = (service: LocalService, id: string) => mutate(service, "activity.reverse", { id });
  const tiersOf = (list: PriceList) => list.items.map((t) => [t.catalogItemId, t.minQuantity, t.unitPrice]);

  it("restores an edited list's name, adjustment, tax setting and tiers", async () => {
    const { service, widget, gadget } = await pricedFile();
    const list = await saveList(service, {
      name: "Wholesale",
      adjustmentPercent: -5,
      items: [
        { catalogItemId: widget.id, minQuantity: 1, unitPrice: 90 },
        { catalogItemId: widget.id, minQuantity: 10, unitPrice: 80 },
      ],
    });
    await saveList(service, {
      id: list.id,
      expectedVersion: await versionOf(service, "priceLists.listPriceLists", list.id),
      name: "Wholesale v2",
      adjustmentPercent: -10,
      pricesIncludeTax: false,
      items: [{ catalogItemId: gadget.id, minQuantity: 5, unitPrice: 40 }],
    });
    const [, edit] = await history(service);
    expect(edit).toMatchObject({ action: "update", entityId: list.id, reversible: true });

    expect(await undo(service, edit.id)).toEqual({ reversed: true });

    const [restored] = await call(service, "priceLists.listPriceLists");
    expect(restored).toMatchObject({ id: list.id, name: "Wholesale", adjustmentPercent: -5, pricesIncludeTax: true });
    expect(tiersOf(restored)).toEqual(tiersOf(list));
    expect(
      (await call(service, "priceLists.getResolvedPrices", { lines: [{ catalogItemId: gadget.id, quantity: 5 }] })).prices[0],
    ).toMatchObject({ unitPrice: 50, source: "default" });
  });

  it("keeps a later edit's tiers when the edit undone did not change them", async () => {
    const { service, widget } = await pricedFile();
    const tier = { catalogItemId: widget.id, minQuantity: 1, unitPrice: 90 };
    const list = await saveList(service, { name: "Wholesale", items: [tier] });
    await saveList(service, { id: list.id, expectedVersion: await versionOf(service, "priceLists.listPriceLists", list.id), name: "Trade", items: [tier] });
    const later = await saveList(service, { id: list.id, expectedVersion: await versionOf(service, "priceLists.listPriceLists", list.id), name: "Trade", items: [{ ...tier, unitPrice: 75 }] });
    const [, rename] = await history(service);

    expect(await undo(service, rename.id)).toEqual({ reversed: true });
    const [restored] = await call(service, "priceLists.listPriceLists");
    expect(restored).toMatchObject({ name: "Wholesale" });
    expect(tiersOf(restored)).toEqual(tiersOf(later));
  });

  it("removes a created list with its tiers, unless a customer uses it", async () => {
    const { service, widget } = await pricedFile();
    const list = await saveList(service, { name: "Wholesale", items: [{ catalogItemId: widget.id, unitPrice: 90 }] });
    const customer = await saveCustomer(service, { priceListId: list.id });
    const [created] = await history(service);

    expect(await call(service, "activity.reverseAnalyze", { id: created.id })).toMatchObject({
      canReverse: false,
      blockers: [{ label: "Customer", count: 1 }],
    });
    await saveCustomer(service, { id: customer.publicId, expectedVersion: await versionOf(service, "customers.getCustomer", customer.publicId), fullName: "Buyer" });

    expect(await undo(service, created.id)).toEqual({ reversed: true });
    expect(await call(service, "priceLists.listPriceLists")).toEqual([]);
  });

  it("brings a deleted list back with its tiers", async () => {
    const { service, widget } = await pricedFile();
    const list = await saveList(service, { name: "Wholesale", items: [{ catalogItemId: widget.id, unitPrice: 90 }] });
    await mutate(service, "priceLists.deletePriceList", { id: list.id });
    const [, deleted] = await history(service);

    expect(await undo(service, deleted.id)).toEqual({ reversed: true });
    const [restored] = await call(service, "priceLists.listPriceLists");
    expect(restored).toMatchObject({ id: list.id, name: "Wholesale" });
    expect(tiersOf(restored)).toEqual(tiersOf(list));
  });
});
