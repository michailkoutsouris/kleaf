// Seam 1: the tools an agent grant allows, run through the local service's
// dispatch with the grant's change source (spec stories 131 and 136, #81).
// Catalog search and the stock summary are written by hand and never carry a
// price; the general tools reach what the grant's switches allow (how they
// read and change records: agent-records.test.ts). Each is capped in rows. The concurrency cases put an agent's read beside a revoke,
// a lock and a window's save.
import { describe, expect, it } from "vitest";

import { AGENT_CALLS_PER_MINUTE } from "../../src/local/agents";
import { AGENT_ROW_CAP } from "../../src/local/agent-records";
import { AGENT_TOOLS, runAgentTool } from "../../src/local/agent-tools";
import type { LocalService } from "../../src/local/service";
import { isWriteRpc } from "../../../src/shared/rpc-catalogue";
import { mutate, freshBusinessFile, inspect, type ServiceOptions, addLocation } from "./helpers";

const grantToken = async (service: LocalService, agentName = "Claude Desktop") =>
  ((await mutate(service, "agentGrants.createGrant", { agentName })) as { id: string; token: string });

const search = async (service: LocalService, token: string, input: Record<string, unknown>) =>
  (await runAgentTool(service, { token, tool: "search_catalog", input })).items as Array<Record<string, unknown>>;

/**
 * A business file with a location and a few catalog items that have prices and
 * a supplier cost. The sweeps below make more calls a minute than a grant's limit.
 */
async function catalogFile() {
  const file = await freshBusinessFile({ agentCallsPerMinute: 1_000 });
  await mutate(file.service, "locations.upsertLocation", { name: "Shop", type: "store" });
  const save = (customName: string, extra: Record<string, unknown> = {}) =>
    mutate(file.service, "catalog.upsertCatalogItem", {
      customName,
      defaultPrice: 12.5,
      itemType: "product",
      manualTemplate: { templateName: customName },
      ...extra,
    });
  const coffee = await save("Ελληνικός καφές", { unitLabel: "pcs" });
  const beans = await save("Coffee beans 1kg", { manualTemplate: { categoryCode: "10.83", categoryLabel: "Coffee processing", templateName: "Beans" } });
  const repair = await save("Espresso machine repair", { itemType: "service", unitLabel: "hour", defaultPrice: 40 });
  return { ...file, coffee, beans, repair };
}

describe("the agent's tools", () => {
  it("are six that only read and two that change records, marked so for the agent's client", () => {
    const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
    const changes = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };
    expect(AGENT_TOOLS.map((tool) => [tool.name, tool.annotations])).toEqual([
      ["business_overview", readOnly],
      ["find_records", readOnly],
      ["search_catalog", readOnly],
      ["stock_summary", readOnly],
      ["list_operations", readOnly],
      ["read_records", readOnly],
      ["change_records", changes],
      ["update_record", changes],
    ]);
    expect(AGENT_TOOLS.filter((tool) => tool.rpc && isWriteRpc(tool.rpc))).toEqual([]);
  });
});

describe("a grant's switches", () => {
  const update = (service: LocalService, id: string, switches: Record<string, unknown>) => mutate(service, "agentGrants.updateGrant", { id, ...switches });
  const run = (service: LocalService, token: string, tool: string, operation?: string, args?: Record<string, unknown>) =>
    runAgentTool(service, { token, tool, input: operation ? { operation, arguments: args } : {} }) as Promise<any>;
  const customer = { fullName: "Agent Made Co", country: "GR" };

  it("open only reading the stock area until the person switches more on", async () => {
    const { service, bolt } = await stockFile();
    const { id, token } = await grantToken(service);

    const { operations, seesPrices } = await run(service, token, "list_operations");
    expect(seesPrices).toBe(false);
    expect(new Set(operations.map((op: { area: string; kind: string }) => `${op.area} ${op.kind}`))).toEqual(new Set(["stock read"]));
    expect((await run(service, token, "read_records", "inventory.getInventoryItem", { id: bolt.id })).result).toMatchObject({ name: "Bolt M8" });
    await expect(run(service, token, "read_records", "customers.listCustomers")).rejects.toMatchObject({
      code: "AGENT_NOT_ALLOWED",
      message: expect.stringContaining("does not include the sales area"),
    });
    await expect(run(service, token, "change_records", "inventory.upsertInventoryCategory", { name: "Bolts" })).rejects.toMatchObject({
      message: expect.stringContaining("does not allow adding or changing records"),
    });

    await update(service, id, { areas: ["sales"], canRead: false, canChange: true });
    await expect(run(service, token, "read_records", "customers.listCustomers")).rejects.toMatchObject({
      message: expect.stringContaining("does not allow reading records"),
    });
    // The two hand-written tools read the stock area, which is off now.
    await expect(stock(service, token)).rejects.toMatchObject({ code: "AGENT_NOT_ALLOWED" });
    // What it adds it is told only the id of: an answer with the record would be reading it.
    const added = await run(service, token, "change_records", "customers.upsertCustomer", customer);
    expect(added.result).toEqual({ id: expect.stringMatching(/^CUS-/), version: 1 });
    expect(added.notes).toEqual(["Only ids and versions are shown: reading records is off for you."]);
  });

  it("apply a change at once under the agent's name and count it by the day", async () => {
    let clock = Date.parse("2026-12-05T10:00:00Z");
    const { service } = await freshBusinessFile({ now: () => new Date(clock) });
    const { id, token } = await grantToken(service);
    await update(service, id, { areas: ["sales"], canChange: true });
    const grant = async () => ((await mutate(service, "agentGrants.listGrants")) as Array<Record<string, unknown>>)[0];

    // The same arguments twice are two changes: an agent's repeat is not a retry.
    const first = (await run(service, token, "change_records", "customers.upsertCustomer", customer)).result;
    const second = (await run(service, token, "change_records", "customers.upsertCustomer", customer)).result;
    expect(second.id).not.toBe(first.id);
    const { entries } = await mutate(service, "activity.list");
    expect(entries.slice(0, 2).map((entry: { changeSource: string }) => entry.changeSource)).toEqual(["mcp:Claude Desktop", "mcp:Claude Desktop"]);
    expect(await grant()).toMatchObject({ changesToday: 2, changesTotal: 2 });

    // A refused or failed change is not counted.
    await expect(run(service, token, "change_records", "customers.upsertCustomer", {})).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await grant()).toMatchObject({ changesToday: 2, changesTotal: 2 });

    clock += 24 * 60 * 60 * 1000;
    expect(await grant()).toMatchObject({ changesToday: 0, changesTotal: 2 });
    await run(service, token, "change_records", "customers.upsertCustomer", customer);
    expect(await grant()).toMatchObject({ changesToday: 1, changesTotal: 3 });
  });

  it("close a rental and sell a listing through their documents, with the workshop area and changes switched on", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Lot", "site");
    const buyer = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Buyer", country: "GRC" });
    const fleet = await mutate(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", licensePlate: "KHO-5678" });
    const dealer = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4", year: 2021 });
    const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", {
      vehicleId: fleet.id, customerId: buyer.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, agreementStatus: "active",
    });
    const listing = await mutate(service, "vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealer.id, listingStatus: "available", askingPrice: 15000 });
    const close = { id: rental.id, expectedVersion: rental.version, actualReturnAt: "2026-06-05", returnMileage: 12345, paymentMethod: "card", draft: true };
    const sell = { id: listing.id, expectedVersion: listing.version, soldToCustomerId: buyer.publicId, soldPrice: 14000, soldAt: "2026-06-10", paymentMethod: "transfer", draft: true };
    const { id, token } = await grantToken(service);

    await update(service, id, { areas: ["workshop"], canChange: false, canSeePrices: true });
    await expect(run(service, token, "change_records", "invoices.createVehicleRentalInvoice", close)).rejects.toMatchObject({
      message: expect.stringContaining("does not allow adding or changing records"),
    });
    await update(service, id, { areas: ["sales"], canChange: true, canSeePrices: true });
    await expect(run(service, token, "change_records", "invoices.createVehicleSaleInvoice", sell)).rejects.toMatchObject({
      message: expect.stringContaining("does not include the workshop area"),
    });

    await update(service, id, { areas: ["workshop"], canChange: true, canSeePrices: true });
    expect((await run(service, token, "change_records", "invoices.createVehicleRentalInvoice", close)).result).toMatchObject({ documentKind: "receipt" });
    expect((await run(service, token, "change_records", "invoices.createVehicleSaleInvoice", sell)).result).toMatchObject({ documentKind: "receipt" });
    expect(await mutate(service, "rentalAgreements.getRentalAgreement", { id: rental.id })).toMatchObject({ agreementStatus: "completed" });
    expect(await mutate(service, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id })).toMatchObject({ listingStatus: "sold" });
    const { entries } = await mutate(service, "activity.list");
    expect(entries.filter((entry: { changeSource: string }) => entry.changeSource === "mcp:Claude Desktop").length).toBeGreaterThan(1);
  });

  it("draft a sale's document with the sales area and a repair's with the workshop, only with changes switched on", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Garage", "garage");
    const buyer = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Buyer", country: "GRC" });
    const visit = await mutate(service, "catalog.upsertCatalogItem", { customName: "Visit", itemType: "service", unitLabel: "pcs", defaultPrice: 20, manualTemplate: { templateName: "Visit" } });
    const sale = await mutate(service, "customerSales.upsertCustomerSale", { customerId: buyer.publicId, date: "2026-06-01", paymentMethod: "cash", items: [{ catalogItemId: visit.id, quantity: 1 }] });
    const car = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: buyer.publicId, make: "Fiat", model: "500", licensePlate: "KHO-5678" });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: car.id, customerId: buyer.publicId, status: "in_progress", items: [{ lineType: "labor", productServiceId: visit.id, quantity: 1 }] });
    const { id, token } = await grantToken(service);
    const drafts = [
      ["sales", "workshop", "invoices.createCustomerSaleInvoice", { id: sale.id }],
      ["workshop", "sales", "invoices.createRepairOrderInvoice", { id: order.id, expectedVersion: order.version }],
    ] as const;
    for (const [area, other, operation, args] of drafts) {
      await update(service, id, { areas: [other], canChange: true });
      await expect(run(service, token, "change_records", operation, args)).rejects.toMatchObject({ code: "AGENT_NOT_ALLOWED", message: expect.stringContaining(`does not include the ${area} area`) });
      await update(service, id, { areas: [area], canChange: false });
      await expect(run(service, token, "change_records", operation, args)).rejects.toMatchObject({ code: "AGENT_NOT_ALLOWED", message: expect.stringContaining("does not allow adding or changing records") });
      // Neither takes an amount, so an agent that sees no prices may draft too.
      await update(service, id, { areas: [area], canChange: true, canSeePrices: false });
      expect((await run(service, token, "change_records", operation, args)).result).toMatchObject({ documentKind: "receipt", documentNumber: null });
    }
    expect((await mutate(service, "invoices.listInvoices")).map((one: { documentNumber: string | null }) => one.documentNumber)).toEqual([null, null]);
  });

  it("take back a record just as it was read, its empty fields included", async () => {
    const { service } = await freshBusinessFile();
    const { id, token } = await grantToken(service);
    await update(service, id, { areas: ["sales"], canChange: true });
    const added = (await run(service, token, "change_records", "customers.upsertCustomer", customer)).result;
    const read = (await run(service, token, "read_records", "customers.getCustomer", { id: added.id })).result;
    expect(read.companyName).toBeNull(); // read as null, and refused as null by the save's arguments
    const saved = (await run(service, token, "change_records", "customers.upsertCustomer", { ...read, notes: "Edited" })).result;
    expect(saved).toMatchObject({ id: added.id, fullName: "Agent Made Co", notes: "Edited" });
  });

  it("keep a record's links through an edit, though a read names them otherwise than the save", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const { id, token } = await grantToken(service);
    await update(service, id, { areas: ["sales"], canChange: true, canSeePrices: true });
    const added = (await run(service, token, "change_records", "customers.upsertCustomer", customer)).result;
    const visit = await mutate(service, "catalog.upsertCatalogItem", { customName: "Visit", itemType: "service", unitLabel: "pcs", defaultPrice: 20, manualTemplate: { templateName: "Visit" } });
    const quote = (await run(service, token, "change_records", "quotes.upsertQuote", { customerId: added.id, notes: "First", items: [{ catalogItemId: visit.id, quantity: 1 }] })).result;
    const read = (await run(service, token, "read_records", "quotes.getQuote", { id: quote.id })).result;
    expect(read).toMatchObject({ customerId: added.id }); // the read's name for the save's customerId
    const saved = (await run(service, token, "change_records", "quotes.upsertQuote", { ...read, notes: "Second" })).result;
    expect(saved).toMatchObject({ customerId: added.id, notes: "Second" });
  });

  it("never reach deleting, settings, grants or an operation that does not exist, whatever is switched on", async () => {
    const { service, bolt } = await stockFile();
    const { id, token } = await grantToken(service);
    await update(service, id, { areas: ["sales", "stock", "purchasing", "schedule", "workshop", "stays", "business"], canChange: true, canSeePrices: true });

    for (const [tool, operation, args] of [
      ["change_records", "inventory.deleteInventoryItem", { id: bolt.id }],
      ["change_records", "settings.updateSettings", { businessName: "Mine now" }],
      ["change_records", "agentGrants.updateGrant", { id, canChange: true }],
      ["change_records", "agentGrants.createGrant", { agentName: "Another" }],
      ["read_records", "agentGrants.listGrants", {}],
      ["change_records", "activity.reverse", { id: "1" }],
    ] as const) {
      await expect(run(service, token, tool, operation, args)).rejects.toMatchObject({ code: "AGENT_NOT_ALLOWED", message: expect.stringContaining("No agent may use") });
    }
    await expect(run(service, token, "read_records", "inventory.dropEverything", {})).rejects.toMatchObject({ code: "RPC_NOT_FOUND" });
    // A change cannot be slipped through the reading tool, which the agent's client treats as harmless.
    await expect(run(service, token, "read_records", "inventory.upsertInventoryCategory", { name: "Bolts" })).rejects.toMatchObject({
      message: expect.stringContaining("use change_records"),
    });
    expect((await mutate(service, "inventory.getInventoryItem", { id: bolt.id })).name).toBe("Bolt M8");
    const { operations } = await run(service, token, "list_operations");
    expect(operations.filter((op: { operation: string }) => /delete|^settings\.(save|update)|^agentGrants\./.test(op.operation))).toEqual([]);
  });

  it("leave money out of what is read and refuse it in what is sent, unless the grant sees prices", async () => {
    const { service, bolt } = await stockFile();
    const { id, token } = await grantToken(service);
    await update(service, id, { canChange: true });
    const item = async () => (await run(service, token, "read_records", "inventory.getInventoryItem", { id: bolt.id })).result;

    expect(JSON.stringify(await item())).not.toMatch(/1\.37|4\.19|2\.83|1\.29|price|cost/i);
    expect(await item()).toMatchObject({ name: "Bolt M8", currentStock: 40 });
    await expect(
      run(service, token, "change_records", "inventory.createStockMovement", { itemId: bolt.id, movementType: "in", quantity: 1, unitCost: 0.01 }),
    ).rejects.toMatchObject({ code: "AGENT_NOT_ALLOWED", message: expect.stringContaining("unitCost") });
    // Without the price the same movement goes through, at the item's own cost.
    await run(service, token, "change_records", "inventory.createStockMovement", { itemId: bolt.id, movementType: "in", quantity: 1 });
    await expect(run(service, token, "change_records", "productComponents.upsertProductComponent", { productId: "PSV-1", inventoryItemId: bolt.id, quantityRequired: 1 })).rejects.toMatchObject({
      message: expect.stringContaining("does not allow seeing prices"),
    });

    await update(service, id, { canSeePrices: true });
    expect(await item()).toMatchObject({ costPrice: 1.37, sellingPrice: 4.19, currentStock: 41 });
  });
});

describe("the agent's catalog search", () => {
  it("finds items by name or classification, in any letter case and without accents", async () => {
    const { service, coffee, beans, repair } = await catalogFile();
    const { token } = await grantToken(service);

    expect((await search(service, token, { query: "COFFEE" })).map((item) => item.id)).toEqual([beans.id]);
    expect((await search(service, token, { query: "καφες" })).map((item) => item.id)).toEqual([coffee.id]);
    expect((await search(service, token, { query: "processing" })).map((item) => item.id)).toEqual([beans.id]);
    expect(await search(service, token, { query: "espresso" })).toEqual([
      { id: repair.id, name: "Espresso machine repair", itemType: "service", unit: "hour", category: null, isActive: true },
    ]);
  });

  it("returns no cost or selling prices, and at most the limit asked for", async () => {
    const { service } = await catalogFile();
    const { token } = await grantToken(service);

    const all = await search(service, token, {});
    expect(all).toHaveLength(3);
    expect(JSON.stringify(all)).not.toMatch(/price|cost|12\.5|"40"|:40\b/i);
    expect(await search(service, token, { query: "", limit: 2 })).toHaveLength(2);
  });

  it("is refused without a grant, and for an unknown tool", async () => {
    const { service } = await catalogFile();
    const { token } = await grantToken(service);

    await expect(search(service, "", { query: "coffee" })).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED" });
    await expect(runAgentTool(service, { token, tool: "list_customers", input: {} })).rejects.toMatchObject({
      code: "TOOL_NOT_FOUND",
    });
  });
});

const stock = (service: LocalService, token: string, input: Record<string, unknown> = {}) =>
  runAgentTool(service, { token, tool: "stock_summary", input }) as Promise<{
    items: Array<Record<string, unknown>>;
    truncated: boolean;
  }>;

/** Two locations, and items with cost, selling and wholesale prices and some stock at each. */
async function stockFile(options?: ServiceOptions) {
  const file = await freshBusinessFile(options);
  const { service } = file;
  const warehouse = await addLocation(service, "Warehouse", "warehouse");
  const shop = await addLocation(service);
  const save = (args: Record<string, unknown>) => mutate(service, "inventory.upsertInventoryItem", { locationId: warehouse.publicId, ...args });
  const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Acme" });
  const bolt = await save({
    sku: "BLT-8",
    name: "Bolt M8",
    unit: "pcs",
    costPrice: 1.37,
    sellingPrice: 4.19,
    wholesalePrice: 2.83,
    currentStock: 40,
    primarySupplierId: supplier.id,
    suppliers: [{ supplierId: supplier.id, costPrice: 1.29, isPrimary: true }],
  });
  const oil = await save({ sku: "OIL-5", name: "Engine oil 5L", unit: "l", costPrice: 21.73, sellingPrice: 38.91, currentStock: 6, locationId: shop.publicId });
  return { ...file, warehouse, shop, bolt, oil };
}

describe("the agent's stock summary", () => {
  it("lists each item's identity, unit, location and quantity on hand, as the inventory handlers keep it after stock movements", async () => {
    const { service, warehouse, shop, bolt, oil } = await stockFile();
    const { token } = await grantToken(service);
    await mutate(service, "inventory.createStockMovement", { itemId: bolt.id, movementType: "out", quantity: 15 });
    await mutate(service, "inventory.createStockMovement", { itemId: oil.id, movementType: "in", quantity: 4 });
    const moved = await mutate(service, "inventory.transferStock", { itemId: bolt.id, toLocationId: shop.publicId, quantity: 5 });

    const { items, truncated } = await stock(service, token);

    expect(truncated).toBe(false);
    // By name, then location: the transfer made a second Bolt M8 item at the shop.
    expect(items).toEqual([
      { id: moved.destinationItemId, sku: "BLT-8", name: "Bolt M8", unit: "pcs", location: { id: shop.publicId, name: "Shop" }, quantityOnHand: 5 },
      { id: bolt.id, sku: "BLT-8", name: "Bolt M8", unit: "pcs", location: { id: warehouse.publicId, name: "Warehouse" }, quantityOnHand: 20 },
      { id: oil.id, sku: "OIL-5", name: "Engine oil 5L", unit: "l", location: { id: shop.publicId, name: "Shop" }, quantityOnHand: 10 },
    ]);
    // The same quantities the inventory handlers show for every item.
    const listed = await mutate(service, "inventory.listInventoryItems");
    expect(Object.fromEntries(items.map((row) => [row.id, row.quantityOnHand]))).toEqual(
      Object.fromEntries(listed.map((item: { id: string; currentStock: number }) => [item.id, item.currentStock])),
    );
  });

  it("never returns a cost, selling or other price, whatever the arguments", async () => {
    const { service, bolt } = await stockFile();
    const { token } = await grantToken(service);
    // The seeded prices as JSON writes them, and every price or supplier field's name.
    const prices = /1\.37|4\.19|2\.83|1\.29|21\.73|38\.91|price|cost|wholesale|retail|supplier|acme/i;
    const inputs: Array<Record<string, unknown>> = [
      {},
      { query: "bolt" },
      { query: "BLT-8", limit: 50 },
      { limit: 10_000 },
    ];
    // A price finds nothing, and asking for one is refused.
    expect((await stock(service, token, { query: "1.37" })).items).toEqual([]);
    for (const asked of [{ fields: ["costPrice", "sellingPrice"], includePrices: true, select: "*" }, { query: "", limit: 1, costPrice: true }]) {
      await expect(stock(service, token, asked)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
    for (const input of inputs) {
      const result = await stock(service, token, input);
      expect(JSON.stringify(result)).not.toMatch(prices);
      for (const row of result.items) expect(Object.keys(row).sort()).toEqual(["id", "location", "name", "quantityOnHand", "sku", "unit"]);
    }
    // The inventory handlers do keep those prices.
    expect(await mutate(service, "inventory.getInventoryItem", { id: bolt.id })).toMatchObject({ costPrice: 1.37, sellingPrice: 4.19 });
  });

  it("writes only the grant's last-use time when an agent calls it", async () => {
    const { service, path } = await stockFile();
    const { token } = await grantToken(service);
    const db = await inspect(path);
    const version = () => db.all("PRAGMA data_version")[0].data_version as number;
    const before = { version: version(), history: await mutate(service, "activity.list") };
    const changes: unknown[] = [];
    const unsubscribe = service.onChange((change) => changes.push(change));

    for (const input of [{}, { query: "oil" }, { limit: 10_000 }]) expect((await stock(service, token, input)).items.length).toBeGreaterThan(0);
    // What the agent's client reports about itself is a label kept in memory, not a write (SPE-25).
    for (const clientLabel of ["claude-ai 0.14.1", "claude-ai 0.14.1", "claude-ai 0.15.0"]) {
      await runAgentTool(service, { token, tool: "stock_summary", input: {}, clientLabel });
    }

    unsubscribe();
    // Each call only refreshes the grants list on screen, so the top bar can say which agent was used and when.
    expect(changes).toEqual(Array.from({ length: 6 }, () => ({ kind: "agents", changeSource: "mcp:Claude Desktop" })));
    // One commit only: the grant's last-use time, saved at most once a minute so it outlasts a restart.
    expect(version()).toBe(before.version + 1);
    expect(db.all("SELECT last_used_at FROM agent_grants")[0].last_used_at).not.toBeNull();
    expect(await mutate(service, "activity.list")).toEqual(before.history);
  });
});

describe("every tool's row cap", () => {
  it.each([
    ["search_catalog", (service: LocalService, n: number) =>
      mutate(service, "catalog.upsertCatalogItem", { customName: `Item ${n}`, defaultPrice: 9.99, manualTemplate: { templateName: `Item ${n}` } })],
    ["stock_summary", (service: LocalService, n: number) =>
      mutate(service, "inventory.upsertInventoryItem", { sku: `SKU-${n}`, name: `Item ${n}`, costPrice: 4.44, currentStock: n })],
  ] as const)("returns at most %s rows a call: a larger limit is clamped, and the result says it was truncated", async (tool, save) => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    for (let n = 0; n < AGENT_ROW_CAP + 5; n++) await save(service, n);
    const { token } = await grantToken(service);
    const run = (input: Record<string, unknown>) => runAgentTool(service, { token, tool, input });

    expect(AGENT_ROW_CAP).toBe(50);
    for (const limit of [AGENT_ROW_CAP + 1, 10_000, Number.MAX_SAFE_INTEGER]) {
      const { items, truncated } = await run({ limit });
      expect(items).toHaveLength(50);
      expect(truncated).toBe(true);
    }
    expect(await run({})).toMatchObject({ items: { length: 20 }, truncated: true });
    expect(await run({ limit: 3 })).toMatchObject({ items: { length: 3 }, truncated: true });
    // A request that fits says nothing was left out.
    expect(await run({ query: "Item 7", limit: 50 })).toMatchObject({ items: { length: 1 }, truncated: false });
    await expect(run({ limit: 0 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("each agent grant's rate limit", () => {
  it("refuses a grant's calls past its limit with a clear error, and lets it read again once a minute has passed", async () => {
    let clock = Date.parse("2026-11-25T10:00:00Z");
    const { service } = await stockFile({ now: () => new Date(clock) });
    const { token } = await grantToken(service);

    expect(AGENT_CALLS_PER_MINUTE).toBe(60);
    for (let n = 0; n < 60; n++) {
      await stock(service, token);
      clock += 500;
    }
    // The first call was 30 s ago.
    await expect(stock(service, token)).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      message: "kleaf allows an agent 60 requests a minute, and this agent has made them. Try again in 30 seconds.",
    });
    clock += 29_000;
    await expect(search(service, token, {})).rejects.toMatchObject({ code: "RATE_LIMITED", message: /Try again in 1 second\./ });
    clock += 1_000; // the first call is a minute old now
    expect((await stock(service, token)).items).toHaveLength(2);
    await expect(stock(service, token)).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("does not slow another grant or the app window while one grant is at its limit", async () => {
    const { service } = await stockFile({ now: () => new Date("2026-11-25T10:00:00Z") });
    const claude = await grantToken(service, "Claude Desktop");
    const cursor = await grantToken(service, "Cursor");
    for (let n = 0; n < 60; n++) await stock(service, claude.token);

    const started = performance.now();
    const [limited, other, window] = await Promise.all([
      Promise.allSettled(Array.from({ length: 50 }, () => stock(service, claude.token))),
      Promise.all(Array.from({ length: 50 }, () => stock(service, cursor.token))),
      Promise.all(Array.from({ length: 10 }, () => mutate(service, "inventory.listInventoryItems"))),
    ]);

    // Refused at once: nothing waits for the limited grant's minute to pass.
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(limited.every((r) => r.status === "rejected" && r.reason.code === "RATE_LIMITED")).toBe(true);
    expect(other.every((r) => r.items.length === 2)).toBe(true);
    expect(window.every((items) => items.length === 2)).toBe(true);
  });
});

/** Waits `ticks` event-loop turns, then `turns` microtask turns. */
async function after(ticks: number, turns: number) {
  for (let i = 0; i < ticks; i++) await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < turns; i++) await Promise.resolve();
}

// An agent's call crosses event-loop and microtask turns (the token check,
// the read). Acting after every combination lands before, inside and after it.
const POINTS = [0, 1, 2].flatMap((ticks) => Array.from({ length: 21 }, (_, turns) => [ticks, turns] as const));

describe("an agent's read beside the window", () => {
  it("is refused from the next call once its grant is revoked mid-request", async () => {
    const { service } = await catalogFile();
    for (const [ticks, turns] of POINTS) {
      const grant = await grantToken(service);
      const read = search(service, grant.token, { query: "coffee" });
      await after(ticks, turns);
      await mutate(service, "agentGrants.revokeGrant", { id: grant.id });
      // The call in flight may finish; it never returns another item.
      await read.then(
        (items) => expect(items.map((item) => item.name)).toEqual(["Coffee beans 1kg"]),
        (error) => expect(error).toMatchObject({ code: "AGENT_GRANT_REFUSED" }),
      );
      await expect(search(service, grant.token, { query: "coffee" })).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED" });
    }
  });

  it("answers the locked error and no data when the business file locks during the read", async () => {
    const { service, recoveryKey } = await catalogFile();
    const { token } = await grantToken(service);
    const outcomes: string[] = [];
    for (const [ticks, turns] of POINTS) {
      const read = search(service, token, { query: "coffee" });
      await after(ticks, turns);
      await service.lock();
      const outcome = await read.then(
        (items) => items,
        (error) => error,
      );
      // Either the read was done before the lock, or it gets the locked error and nothing it read.
      if (Array.isArray(outcome)) expect(outcome.map((item) => item.name)).toEqual(["Coffee beans 1kg"]);
      else expect(outcome).toMatchObject({ code: "LOCKED", status: 423 });
      outcomes.push(Array.isArray(outcome) ? "read" : "locked");
      await service.unlock({ recoveryKey });
    }
    // A lock right after the call started always wins, and the sweep reached both sides.
    expect(outcomes[0]).toBe("locked");
    expect(new Set(outcomes)).toEqual(new Set(["read", "locked"]));
  });

  it("gives nothing once the lock has been asked for, before the read has run its query", async () => {
    const { service, recoveryKey } = await catalogFile();
    const { token } = await grantToken(service);
    const { changeSource } = await service.authorizeAgent(token);

    // The read starts, then the lock comes before its query has run.
    const read = service.dispatch("catalog.listCatalogItems", {}, changeSource);
    const locking = service.lock();

    await expect(read).rejects.toMatchObject({ code: "LOCKED", status: 423 });
    await locking;
    await service.unlock({ recoveryKey });
  });

  it("loses no write of a window saving the same records, and reads them before or after the save", async () => {
    const { service, beans } = await catalogFile();
    const { token } = await grantToken(service);
    const seen = new Set<string>();
    let current = beans as { customName: string; version: number };
    for (const readFirst of [true, false]) {
      for (const [ticks, turns] of POINTS) {
        const before = current.customName;
        const next = `Coffee beans ${readFirst ? "r" : "s"}${ticks}.${turns}`;
        const save = () =>
          mutate(service, "catalog.upsertCatalogItem", {
            id: beans.id,
            templateId: beans.templateId,
            customName: next,
            expectedVersion: current.version,
          });
        const read = () => search(service, token, { query: "coffee beans" });
        const first = readFirst ? read() : save();
        await after(ticks, turns);
        const second = readFirst ? save() : read();
        const [items, saved] = (readFirst ? [await first, await second] : [await second, await first]) as [
          Array<{ name: string }>,
          typeof current,
        ];
        expect(saved.customName).toBe(next);
        expect([before, next]).toContain(items[0]!.name);
        seen.add(items[0]!.name === before ? "before" : "after");
        current = saved;
      }
    }
    expect(seen).toEqual(new Set(["before", "after"]));
    // Every save landed once, in order: none was lost to the reads.
    expect(await mutate(service, "catalog.getCatalogItem", { id: beans.id })).toMatchObject({
      customName: current.customName,
      version: 2 * POINTS.length + 1,
    });
  });
});
