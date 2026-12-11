// Parity fixture ported from scripts/stock-transfer-test.ts: stock moves between
// locations on the business file. The source item gives up the quantity and
// the same SKU at the destination receives it, in one write transaction.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, changeSettings } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

/** Two locations and a "Widget" with 10 in stock at the first. */
async function twoLocations() {
  const file = await freshBusinessFile();
  const { service } = file;
  const locA = await mutate(service, "locations.upsertLocation", { name: "Warehouse A", type: "warehouse" });
  const locB = await mutate(service, "locations.upsertLocation", { name: "Store B", type: "store" });
  const item = await mutate(service, "inventory.upsertInventoryItem", {
    sku: "XFER-1",
    name: "Widget",
    currentStock: 10,
    costPrice: 5,
    sellingPrice: 9,
    locationId: locA.publicId,
  });
  const transfer = (args: Record<string, unknown>) =>
    mutate(service, "inventory.transferStock", { itemId: item.id, toLocationId: locB.publicId, ...args });
  return { ...file, locA, locB, item, transfer };
}

/** Each item's location and stock, and every movement, straight from the business file. */
async function stockState(path: string) {
  const db = await inspect(path);
  return {
    items: db.all("SELECT public_id, location_id, current_stock FROM inventory_items ORDER BY rowid"),
    movements: db.all(
      "SELECT inventory_item_id, movement_type, quantity, stock_before, stock_after, reference_id FROM inventory_stock_movements ORDER BY rowid",
    ),
  };
}

describe("a stock transfer", () => {
  it("moves the quantity out of one location and into a new item with the same SKU at the other", async () => {
    const { service, path, locB, item, transfer } = await twoLocations();

    const result = await transfer({ quantity: 4, notes: "Restock the store" });

    expect(result).toMatchObject({ sourceItemId: item.id, sourceStock: 6, destinationStock: 4, destinationCreated: true });
    expect(result.destinationItemId).not.toBe(item.id);
    expect(await call(service, "inventory.getInventoryItem", { id: result.destinationItemId })).toMatchObject({
      sku: "XFER-1",
      name: "Widget",
      locationId: locB.publicId,
      costPrice: 5,
      sellingPrice: 9,
      currentStock: 4,
    });
    const { movements } = await stockState(path);
    expect(movements.slice(1)).toEqual([
      {
        inventory_item_id: item.id,
        movement_type: "transfer_out",
        quantity: -4,
        stock_before: 10,
        stock_after: 6,
        reference_id: result.transferReference,
      },
      {
        inventory_item_id: result.destinationItemId,
        movement_type: "transfer_in",
        quantity: 4,
        stock_before: 0,
        stock_after: 4,
        reference_id: result.transferReference,
      },
    ]);
  });

  it("copies the tax group to a new destination item, but not the source's bin, storage notes or reserved stock", async () => {
    const { service, path, item, transfer } = await twoLocations();
    const taxGroupId = "vat-24";
    await changeSettings(service, "settings.updateCountrySettings", {
      taxCodes: [{ id: "vat", label: { en: "VAT" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
      taxGroups: [{ id: taxGroupId, label: { en: "VAT 24%" }, codes: ["vat"] }],
      defaultTaxGroup: taxGroupId,
    });
    const db = await inspect(path, { writable: true });
    db.run(
      "UPDATE inventory_items SET tax_group_id = ?, warehouse_location = 'Aisle 3', storage_notes = 'Keep dry', reserved_stock = 2 WHERE public_id = ?",
      taxGroupId,
      item.id,
    );

    const result = await transfer({ quantity: 4 });

    const destination = await call(service, "inventory.getInventoryItem", { id: result.destinationItemId });
    expect(destination).toMatchObject({ taxGroupId, reservedStock: 0 });
    expect(destination.location).toBeUndefined();
    expect(destination.notes).toBeUndefined();
  });

  it("adds to the item already at the destination on the next transfer", async () => {
    const { transfer } = await twoLocations();
    const first = await transfer({ quantity: 4 });

    const second = await transfer({ quantity: 2 });

    expect(second).toMatchObject({
      sourceStock: 4,
      destinationStock: 6,
      destinationCreated: false,
      destinationItemId: first.destinationItemId,
    });
  });

  it("is not applied twice: a repeated client mutation id replays the result and moves nothing", async () => {
    const { path, transfer } = await twoLocations();
    const first = await transfer({ quantity: 4, clientMutationId: "cmid-transfer" });
    const before = await stockState(path);

    expect(await transfer({ quantity: 4, clientMutationId: "cmid-transfer" })).toEqual(first);

    expect(await stockState(path)).toEqual(before);
    expect(before.movements).toHaveLength(3); // initial, transfer_out, transfer_in
  });

  it("leaves both locations untouched when it is refused", async () => {
    const { path, locA, transfer } = await twoLocations();
    const before = await stockState(path);

    await expect(transfer({ quantity: 999 })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/^Insufficient stock for "/) });
    await expect(transfer({ toLocationId: locA.publicId, quantity: 1 })).rejects.toMatchObject({
      status: 409,
      message: "The item is already at that location",
    });
    await expect(transfer({ toLocationId: "LOC-NOPE0000", quantity: 1 })).rejects.toMatchObject({
      status: 400,
      message: "Location not found",
    });
    await expect(transfer({ quantity: 0 })).rejects.toMatchObject({ status: 400 });

    expect(await stockState(path)).toEqual(before);
  });

  it("rolls back the source when the destination side fails, in one transaction", async () => {
    const { path, transfer } = await twoLocations();
    const before = await stockState(path);
    // The destination's movement fails, after the source was decremented and
    // the destination item created.
    const db = await inspect(path, { writable: true });
    db.run(`CREATE TRIGGER fail_transfer_in BEFORE INSERT ON inventory_stock_movements
            WHEN NEW.movement_type = 'transfer_in' BEGIN SELECT RAISE(ABORT, 'destination failed'); END`);
    db.close();

    await expect(transfer({ quantity: 4 })).rejects.toBeTruthy();

    expect(await stockState(path)).toEqual(before);
  });
});
