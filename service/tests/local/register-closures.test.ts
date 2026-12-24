// Daily register closures on a fresh business file through the local service's
// dispatch. One live closure per date per location; the day's recorded sales
// reconcile against them.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import type { PaymentMethod } from "../../../src/shared/vocabularies";
import { call, mutate, freshBusinessFile, inspect, changeSettings, addLocation } from "./helpers";

const saveClosure = (service: LocalService, args: Record<string, unknown>) =>
  mutate(service, "registerClosures.upsertRegisterClosure", args);

const listed = async (service: LocalService) => (await call(service, "registerClosures.listRegisterClosures")).items;

/** A business file with two stores (Store A is the default location) and a service to sell. */
async function closuresFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  const storeA = await addLocation(service, "Store A", "store");
  const storeB = await addLocation(service, "Store B", "store");
  const consulting = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Consulting",
    defaultPrice: 1,
    itemType: "service",
    manualTemplate: { templateName: "Consulting" },
  });
  /** Records a sale of `amount` on `date`. */
  const sale = (date: string, amount: number, paymentMethod: PaymentMethod) =>
    mutate(service, "customerSales.upsertCustomerSale", {
      date,
      paymentMethod,
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: amount }],
    });
  return { ...file, storeA, storeB, sale };
}

describe("saving a closure", () => {
  it("takes the default location when none is given, and lists it", async () => {
    const { service, storeA } = await closuresFile();
    expect(
      await saveClosure(service, { id: "RCL-AAAA1111", date: "2026-02-03", openingCash: 100, cashSales: 0, cardSales: 50, totalSales: 50, closingCash: 100 }),
    ).toMatchObject({ id: "RCL-AAAA1111", totalSales: 50, version: 1 });

    expect(await listed(service)).toEqual([
      expect.objectContaining({
        id: "RCL-AAAA1111",
        date: "2026-02-03",
        locationId: storeA.publicId,
        openingCash: 100,
        cashSales: 0,
        cardSales: 50,
        totalSales: 50,
        closingCash: 100,
      }),
    ]);
  });
});

const D1 = "2026-06-01";

describe("one closure per date per location", () => {
  it("refuses a second closure for the same date and location with a clear conflict", async () => {
    const { service, path, storeA } = await closuresFile();
    await saveClosure(service, { date: D1, locationId: storeA.publicId, cashSales: 100, cardSales: 40, totalSales: 140, closingCash: 200 });

    await expect(
      saveClosure(service, { date: D1, locationId: storeA.publicId, cashSales: 1, cardSales: 0, totalSales: 1, closingCash: 1 }),
    ).rejects.toMatchObject({ status: 409, message: "A register closure already exists for this date and location" });
    // The default location is the same register, so a closure naming none conflicts too.
    await expect(saveClosure(service, { date: D1, cashSales: 0, cardSales: 0, totalSales: 0, closingCash: 0 })).rejects.toMatchObject({
      status: 409,
    });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM register_closures")).toEqual([{ n: 1 }]);
  });

  it("allows a closure for a different location on the same date", async () => {
    const { service, storeA, storeB } = await closuresFile();
    await saveClosure(service, { date: D1, locationId: storeA.publicId, cashSales: 100, cardSales: 40, totalSales: 140, closingCash: 200 });
    await saveClosure(service, { date: D1, locationId: storeB.publicId, cashSales: 0, cardSales: 10, totalSales: 10, closingCash: 60 });

    expect((await listed(service)).map((c: any) => [c.date, c.locationId]).sort()).toEqual(
      [
        [D1, storeA.publicId],
        [D1, storeB.publicId],
      ].sort(),
    );
  });

  it("lets an edit save over the closure it edits", async () => {
    const { service, storeA } = await closuresFile();
    await saveClosure(service, { id: "RCL-EDIT0001", date: D1, locationId: storeA.publicId, cashSales: 30, cardSales: 0, totalSales: 30, closingCash: 130 });
    await saveClosure(service, {
      id: "RCL-EDIT0001",
      expectedVersion: 1,
      date: D1,
      locationId: storeA.publicId,
      cashSales: 30,
      cardSales: 0,
      totalSales: 30,
      closingCash: 131,
      notes: "edited",
    });

    expect(await listed(service)).toEqual([expect.objectContaining({ id: "RCL-EDIT0001", closingCash: 131, notes: "edited", version: 2 })]);
  });

  it("returns the same closure for a repeated client mutation id and writes no second row", async () => {
    const { service, path, storeB } = await closuresFile();
    const args = { date: D1, locationId: storeB.publicId, openingCash: 50, cashSales: 0, cardSales: 10, totalSales: 10, closingCash: 60, clientMutationId: "rcl-c2" };
    const first = await call(service, "registerClosures.upsertRegisterClosure", args);
    expect(await call(service, "registerClosures.upsertRegisterClosure", args)).toEqual(first);

    expect(await listed(service)).toHaveLength(1);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM register_closures")).toEqual([{ n: 1 }]);
    expect(db.all("SELECT count(*) AS n FROM activity_log WHERE entity_type = 'register_closure'")).toEqual([{ n: 1 }]);
  });
});

const D2 = "2026-06-02";
const D3 = "2026-06-03";
const warningsOf = (closure: { warnings: Array<{ type: string; declared: number; expected: number }> }) =>
  closure.warnings.map((w) => [w.type, w.declared, w.expected]);

describe("reconciling against the day's sales", () => {
  /** D1: 100 cash and 50 card, closed at two stores; D2: 30 cash, closed at one; D3: 10 cash, not closed. */
  async function reconciledFile() {
    const file = await closuresFile();
    const { service, storeA, storeB, sale } = file;
    await sale(D1, 100, "cash");
    await sale(D1, 50, "card");
    await sale(D2, 30, "cash");
    await sale(D3, 10, "cash");
    await saveClosure(service, { date: D1, locationId: storeA.publicId, openingCash: 100, cashSales: 100, cardSales: 40, totalSales: 140, closingCash: 200 });
    await saveClosure(service, { date: D1, locationId: storeB.publicId, openingCash: 50, cashSales: 0, cardSales: 10, totalSales: 10, closingCash: 60 });
    await saveClosure(service, { date: D2, locationId: storeA.publicId, openingCash: 100, cashSales: 30, cardSales: 0, totalSales: 30, closingCash: 131 });
    return file;
  }

  it("on a date with several closures, checks the day's total and each drawer's own arithmetic", async () => {
    const { service, storeA, storeB } = await reconciledFile();
    const day = (await listed(service)).filter((c: any) => c.date === D1);
    const at = (location: { publicId: string }) => day.find((c: any) => c.locationId === location.publicId);

    // Declared 140 + 10 = 150 total and 40 + 10 = 50 card match the day's sales; only B's drawer is off (50 + 0 ≠ 60).
    expect(warningsOf(at(storeA))).toEqual([]);
    expect(warningsOf(at(storeB))).toEqual([["cash_total_mismatch", 60, 50]]);
    expect(at(storeA)).toMatchObject({ expectedTotalSales: 150, expectedCashSales: 100, expectedCardSales: 50 });
  });

  it("flags every closure of a day whose declared total misses the day's sales", async () => {
    const { service, storeA, storeB, sale } = await reconciledFile();
    await sale(D1, 5, "card");
    const day = (await listed(service)).filter((c: any) => c.date === D1);

    for (const location of [storeA, storeB]) {
      expect(warningsOf(day.find((c: any) => c.locationId === location.publicId))).toEqual(
        expect.arrayContaining([
          ["sales_total_mismatch", 150, 155],
          ["card_sales_mismatch", 50, 55],
        ]),
      );
    }
  });

  it("on a date only one of two stores has closed, checks that drawer's own arithmetic only", async () => {
    const { service, sale } = await reconciledFile();
    // The day's sales are the whole business's, so a card sale Store A did not declare is no mismatch yet.
    await sale(D2, 20, "card");
    const closure = (await listed(service)).find((c: any) => c.date === D2);

    expect(warningsOf(closure)).toEqual([["cash_total_mismatch", 131, 130]]);
  });

  it("suggests only the dates with recorded sales and no closure at all", async () => {
    const { service } = await reconciledFile();
    const { suggestions } = await call(service, "registerClosures.listRegisterClosures");

    expect(suggestions).toEqual([{ date: D3, cashSales: 10, cardSales: 0, totalSales: 10 }]);
  });

  it("expects the card sales recorded that day", async () => {
    const { service, sale } = await closuresFile();
    await sale("2026-02-03", 50, "card");
    await saveClosure(service, { id: "RCL-AAAA1111", date: "2026-02-03", openingCash: 100, cashSales: 0, cardSales: 50, totalSales: 50, closingCash: 100 });

    expect(await listed(service)).toEqual([expect.objectContaining({ id: "RCL-AAAA1111", expectedCardSales: 50, warnings: [] })]);
  });
});

describe("sales paid outside the register", () => {
  it("are expected in no closure: a day with a transfer balances, and a day with nothing else suggests none", async () => {
    const { service, sale } = await closuresFile();
    await sale(D1, 100, "cash");
    await sale(D1, 50, "card");
    await sale(D1, 900, "transfer");
    await sale(D1, 40, "other");
    await sale(D2, 700, "transfer");
    await saveClosure(service, { date: D1, openingCash: 0, cashSales: 100, cardSales: 50, totalSales: 150, closingCash: 100 });

    const { items, suggestions } = await call(service, "registerClosures.listRegisterClosures");
    expect(items).toEqual([expect.objectContaining({ expectedCashSales: 100, expectedCardSales: 50, expectedTotalSales: 150, warnings: [] })]);
    expect(suggestions).toEqual([]);
  });
});

describe("amounts", () => {
  it("are stored through the shared rounding money column, so a closure that balances to the cent shows no difference", async () => {
    const { service, path, sale } = await closuresFile();
    // 1.005 is 1.00499999… in binary: rounding by multiplying by 100 would store 1.00, the money column stores 1.01.
    await sale(D1, 1.005, "cash");
    await saveClosure(service, { id: "RCL-CENT0001", date: D1, openingCash: 100, cashSales: 1.005, cardSales: 0, totalSales: 1.005, closingCash: 101.005 });

    expect(await listed(service)).toEqual([
      expect.objectContaining({ cashSales: 1.01, totalSales: 1.01, closingCash: 101.01, expectedCashSales: 1.01, warnings: [] }),
    ]);
    const db = await inspect(path);
    expect(db.all("SELECT opening_cash, cash_sales, card_sales, total_sales, closing_cash FROM register_closures")).toEqual([
      { opening_cash: 100, cash_sales: 1.01, card_sales: 0, total_sales: 1.01, closing_cash: 101.01 },
    ]);
  });
});

describe("the closure's location", () => {
  it("cannot be deleted while a closure refers to it, and the delete guard lists the closure as a dependent", async () => {
    const { service, storeB } = await closuresFile();
    await saveClosure(service, { date: D1, locationId: storeB.publicId, cashSales: 0, cardSales: 0, totalSales: 0, closingCash: 0 });
    const manual = [{ key: "register_closures", label: "Register closure", kind: "manual", count: 1 }];

    expect(await call(service, "entities.deleteAnalyze", { entityType: "location", id: storeB.publicId })).toMatchObject({
      manual,
      canDelete: false,
    });
    await expect(mutate(service, "locations.deleteLocation", { id: storeB.publicId })).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      message: "Cannot delete — still referenced by 1 register closure",
    });
  });

  it("is refused when it does not exist", async () => {
    const { service } = await closuresFile();
    await expect(
      saveClosure(service, { date: D1, locationId: "LOC-NOPE0000", cashSales: 0, cardSales: 0, totalSales: 0, closingCash: 0 }),
    ).rejects.toMatchObject({ status: 404, message: "Location not found" });
  });

  it("is required: a business file with no location refuses a closure", async () => {
    const { service } = await freshBusinessFile();
    await expect(
      saveClosure(service, { date: D1, cashSales: 0, cardSales: 0, totalSales: 0, closingCash: 0 }),
    ).rejects.toMatchObject({ status: 400, message: "Location is required" });
  });
});

describe("History", () => {
  it("records creating, editing and deleting a closure with the desktop app as change source, and undoes each", async () => {
    const { service, storeA } = await closuresFile();
    const closure = { id: "RCL-HIST0001", date: D1, locationId: storeA.publicId, openingCash: 100, cashSales: 30, cardSales: 0, totalSales: 30, closingCash: 130 };
    await saveClosure(service, closure);
    await saveClosure(service, { ...closure, expectedVersion: 1, closingCash: 131, notes: "recounted" });
    await mutate(service, "registerClosures.deleteRegisterClosure", { id: closure.id });

    const entries = ((await call(service, "activity.list")).entries as any[]).filter((e) => e.entityType === "register_closure").reverse();
    expect(entries.map((e) => [e.action, e.changeSource, e.reversible, e.entityId, e.entityLabel])).toEqual([
      ["create", "desktop", true, closure.id, D1],
      ["update", "desktop", true, closure.id, D1],
      ["delete", "desktop", true, closure.id, D1],
    ]);
    const undo = (id: string) => mutate(service, "activity.reverse", { id });

    expect(await undo(entries[2].id)).toEqual({ reversed: true });
    expect(await listed(service)).toEqual([expect.objectContaining({ id: closure.id, closingCash: 131, notes: "recounted" })]);
    expect(await undo(entries[1].id)).toEqual({ reversed: true });
    expect(await listed(service)).toEqual([expect.objectContaining({ id: closure.id, closingCash: 130 })]);
    expect((await listed(service))[0].notes).toBeUndefined();
    expect(await undo(entries[0].id)).toEqual({ reversed: true });
    expect(await listed(service)).toEqual([]);
    // The undos are in History too, from the desktop app.
    expect(((await call(service, "activity.list")).entries as any[]).filter((e) => e.action === "reverse").map((e) => e.changeSource)).toEqual([
      "desktop",
      "desktop",
      "desktop",
    ]);
  });

  it("refuses to undo a deletion while another closure holds that date and location, changing nothing", async () => {
    const { service, storeA } = await closuresFile();
    const closure = { date: D1, locationId: storeA.publicId, cashSales: 30, cardSales: 0, totalSales: 30, closingCash: 130 };
    await saveClosure(service, { ...closure, id: "RCL-GONE0001" });
    await mutate(service, "registerClosures.deleteRegisterClosure", { id: "RCL-GONE0001" });
    await saveClosure(service, { ...closure, id: "RCL-NEXT0001", closingCash: 131 });
    const deletion = ((await call(service, "activity.list")).entries as any[]).find((e) => e.action === "delete");

    await expect(mutate(service, "activity.reverse", { id: deletion.id })).rejects.toMatchObject({
      status: 409,
      message: "A register closure already exists for this date and location",
    });
    expect((await listed(service)).map((c: any) => c.id)).toEqual(["RCL-NEXT0001"]);
  });
});

describe("the Register Closure page's read", () => {
  it("carries the reconciled closures, the days to close, the opening float, the business currency and the totals", async () => {
    const { service, storeA, sale } = await closuresFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 150, currency: "GBP" });
    await sale(D1, 30, "cash");
    await sale(D1, 50, "card");
    await sale(D2, 10, "cash");
    await saveClosure(service, { id: "RCL-PD000001", date: D1, locationId: storeA.publicId, openingCash: 100, cashSales: 30, cardSales: 50, totalSales: 80, closingCash: 128 });

    expect(await call(service, "pageData.getRegisterClosurePageData")).toEqual({
      closures: [expect.objectContaining({ id: "RCL-PD000001", warnings: [{ type: "cash_total_mismatch", declared: 128, expected: 130, variance: -2 }] })],
      suggestions: [{ date: D2, cashSales: 10, cardSales: 0, totalSales: 10 }],
      baseRegisterAmount: 150,
      currency: "GBP",
      metrics: {
        totalCashSales: [{ currency: "GBP", amount: 30 }],
        totalDeclaredSales: [{ currency: "GBP", amount: 80 }],
        totalCardSales: [{ currency: "GBP", amount: 50 }],
        totalCashMismatch: [{ currency: "GBP", amount: 2 }],
      },
    });
  });
});
