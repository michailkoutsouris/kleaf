import { describe, expect, it } from "vitest";

import { bulkPatch } from "./bulk-change";

const raise = (was: unknown, percent: number, currency = "EUR") => bulkPatch({ price: was }, { price: { field: "price", percent } }, currency);

describe("bulkPatch", () => {
  it("moves a price by a percent and rounds it in the currency, half a cent up", () => {
    expect(raise(10, 10)).toEqual({ price: 11 });
    expect(raise(19.99, -15)).toEqual({ price: 16.99 });
    // 0.115, 0.225 and 0.615 fall just below the half cent when a computer multiplies them.
    expect([raise(0.1, 15), raise(0.18, 25), raise(0.6, 2.5)]).toEqual([{ price: 0.12 }, { price: 0.23 }, { price: 0.62 }]);
    expect(raise(1250, 3, "JPY")).toEqual({ price: 1288 });
    expect(raise(8, -100)).toEqual({ price: 0 });
  });

  it("gives no price by percent to a record without one, and an amount to every record", () => {
    expect([raise(null, 10), raise(undefined, 10), raise(0, 10)]).toEqual([{}, {}, {}]);
    expect(bulkPatch({ price: null }, { price: { field: "price", amount: 4.999 } }, "EUR")).toEqual({ price: 5 });
  });

  it("names only the fields that come out different", () => {
    const row = { price: 5, taxGroupId: "standard", isActive: true };
    expect(bulkPatch(row, { set: { taxGroupId: undefined, isActive: false }, price: { field: "price", amount: 5 } }, "EUR")).toEqual({ isActive: false });
    expect(bulkPatch(row, { set: { taxGroupId: "standard", isActive: true } }, "EUR")).toEqual({});
  });
});
