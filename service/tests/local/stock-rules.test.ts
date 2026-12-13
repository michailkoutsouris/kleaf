// The shared stock rules: movement signs, the below-zero guard and low stock.
import { describe, expect, it } from "vitest";

import { assertStockAvailable, isLowStock, movementDelta } from "../../src/local/stock";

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
