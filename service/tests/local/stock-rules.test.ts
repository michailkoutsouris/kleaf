// The shared stock rules: movement signs, the below-zero guard and low stock.
import { describe, expect, it } from "vitest";

import { assertStockAvailable, isLowStock, movementDelta } from "../../src/local/stock";
import { addLocation, call, freshBusinessFile, mutate } from "./helpers";

describe("an item's stock and its edits", () => {
  it("tells an edit made from an older version so, not that its stock differs", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "BLT", name: "Bolt", currentStock: 5, costPrice: 1 });
    await mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "in", quantity: 3 });
    const edit = { id: item.id, sku: "BLT", name: "Bolt M8", costPrice: 1 };
    await expect(mutate(service, "inventory.upsertInventoryItem", { ...edit, currentStock: 5, expectedVersion: item.version })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    const now = await call(service, "inventory.getInventoryItem", { id: item.id });
    expect(await mutate(service, "inventory.upsertInventoryItem", { ...edit, expectedVersion: now.version })).toMatchObject({ name: "Bolt M8", currentStock: 8 });
  });

  it("moves by hand only for a reason a person gives: a sale or a transfer has an operation of its own", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "BLT", name: "Bolt", currentStock: 5, costPrice: 1 });
    for (const movementType of ["sale", "transfer_out", "initial"]) {
      await expect(mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType, quantity: 1 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
  });
});

describe("stock rules", () => {
  it("signs a movement by its type, and an adjustment keeps its own sign", () => {
    expect(movementDelta("sale", 3)).toBe(-3);
    expect(movementDelta("out", -3)).toBe(-3);
    expect(movementDelta("return", -2)).toBe(2);
    expect(movementDelta("adjustment", -4)).toBe(-4);
    expect(movementDelta("transfer_in", -1)).toBe(-1);
    expect(movementDelta("initial", -5)).toBe(5);
  });

  it("refuses stock below zero unless the item does not track stock or allows it", () => {
    expect(() => assertStockAvailable({ name: "Bolt" }, -1)).toThrow('Insufficient stock for "Bolt"');
    expect(() => assertStockAvailable({ trackStock: false }, -1)).not.toThrow();
    expect(() => assertStockAvailable({ allowNegativeStock: true }, -1)).not.toThrow();
  });

  it("counts an active, tracked item at or below its reorder point as low", () => {
    expect(isLowStock({ currentStock: 5, minimumStock: 5 })).toBe(true);
    expect(isLowStock({ currentStock: 6, minimumStock: 5 })).toBe(false);
    expect(isLowStock({ currentStock: 0, minimumStock: 5, isActive: false })).toBe(false);
    expect(isLowStock({ currentStock: 0, minimumStock: 5, trackStock: false })).toBe(false);
    // No reorder point, no low stock: an empty item is out of stock, not low.
    expect(isLowStock({ currentStock: 0, minimumStock: 0 })).toBe(false);
  });
});
