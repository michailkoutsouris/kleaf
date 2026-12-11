// Parity fixture ported from the stock-count cases of the web-era
// scripts/handler-test.ts (the inventory handler script), on a fresh business
// file: reconciling stock counts and the count-due list.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

/** A business file with "Bolt" (15 in stock) and "Nut" (5) at the default location. */
async function countFile() {
  const file = await freshBusinessFile();
  const location = await mutate(file.service, "locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  const add = (sku: string, name: string, currentStock: number, args: Record<string, unknown> = {}) =>
    mutate(file.service, "inventory.upsertInventoryItem", { sku, name, currentStock, costPrice: 2, ...args });
  const bolt = await add("BOLT", "Bolt", 15);
  const nut = await add("NUT", "Nut", 5);
  return { ...file, location, add, bolt, nut };
}

const stockOf = async (service: LocalService, id: string) =>
  (await call(service, "inventory.getInventoryItem", { id })).currentStock as number;

describe("reconciling a stock count", () => {
  it("sets the counted stock and writes one adjusting movement per changed item", async () => {
    const { service, path, location, bolt, nut } = await countFile();

    const result = await mutate(service, "inventory.reconcileStockCount", {
      id: "CNT-AAAA1111",
      countNumber: "Count 1",
      notes: "Shelf A",
      items: [
        { itemId: bolt.id, countItemId: "CTI-AAAA1111", movementId: "MOV-DDDD4444", countedQuantity: 20 },
        { itemId: nut.id, countItemId: "CTI-BBBB2222", movementId: "MOV-EEEE5555", countedQuantity: 5 },
      ],
    });

    expect(result.stockCount).toMatchObject({
      id: "CNT-AAAA1111",
      countNumber: "Count 1",
      status: "reconciled",
      items: [
        expect.objectContaining({ id: "CTI-AAAA1111", itemId: bolt.id, expectedQuantity: 15, countedQuantity: 20, varianceQuantity: 5 }),
        expect.objectContaining({ id: "CTI-BBBB2222", itemId: nut.id, expectedQuantity: 5, countedQuantity: 5, varianceQuantity: 0 }),
      ],
    });
    expect(result.movements).toEqual([
      expect.objectContaining({ id: "MOV-DDDD4444", itemId: bolt.id, movementType: "adjustment", quantity: 5, stockBefore: 15, stockAfter: 20 }),
    ]);
    expect(await stockOf(service, bolt.id)).toBe(20);
    expect(await stockOf(service, nut.id)).toBe(5);
    expect(await call(service, "inventory.listStockCounts")).toEqual([result.stockCount]);

    const db = await inspect(path);
    expect(db.all("SELECT public_id, location_id FROM inventory_stock_counts")).toEqual([
      { public_id: "CNT-AAAA1111", location_id: location.publicId },
    ]);
    expect(
      db.all("SELECT public_id, movement_type, quantity, reference_type, reference_id FROM inventory_stock_movements WHERE movement_type = 'adjustment'"),
    ).toEqual([{ public_id: "MOV-DDDD4444", movement_type: "adjustment", quantity: 5, reference_type: "stock_count", reference_id: "CNT-AAAA1111" }]);
    expect(
      db.all("SELECT action, entity_public_id, change_source FROM activity_log WHERE entity_type = 'inventory_item' AND action = 'update' ORDER BY rowid"),
    ).toEqual([
      { action: "update", entity_public_id: bolt.id, change_source: "desktop" },
      { action: "update", entity_public_id: nut.id, change_source: "desktop" },
    ]);
  });

  it("is not applied twice: a repeated client mutation id or count id writes no further movement", async () => {
    const { service, path, bolt } = await countFile();
    const args = {
      id: "CNT-AAAA1111",
      items: [{ itemId: bolt.id, countItemId: "CTI-AAAA1111", movementId: "MOV-DDDD4444", countedQuantity: 20 }],
      clientMutationId: "cmid-count",
    };

    const first = await call(service, "inventory.reconcileStockCount", args);
    expect(await call(service, "inventory.reconcileStockCount", args)).toEqual(first);
    // The same count from another submit returns it as stored.
    const again = await mutate(service, "inventory.reconcileStockCount", {
      id: "CNT-AAAA1111",
      items: [{ itemId: bolt.id, countItemId: "CTI-AAAA1111", countedQuantity: 999 }],
    });
    expect(again.stockCount).toEqual(first.stockCount);

    expect(await stockOf(service, bolt.id)).toBe(20);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements WHERE reference_type = 'stock_count'")).toEqual([{ n: 1 }]);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_count_items")).toEqual([{ n: 1 }]);
  });

  it("cannot adjust a serial- or lot-tracked item, and writes nothing", async () => {
    const { service, path, add, bolt } = await countFile();
    const oil = await add("OIL", "Oil", 0, { trackingMode: "lot" });

    await expect(
      mutate(service, "inventory.reconcileStockCount", {
        id: "CNT-AAAA1111",
        items: [
          { itemId: bolt.id, countItemId: "CTI-AAAA1111", countedQuantity: 20 },
          { itemId: oil.id, countItemId: "CTI-BBBB2222", countedQuantity: 10 },
        ],
      }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("serial/lot-tracked") });

    expect(await stockOf(service, bolt.id)).toBe(15);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_counts")).toEqual([{ n: 0 }]);
  });

  it("takes each item's expectedVersion; one for a count of several items is refused", async () => {
    const { service, bolt, nut } = await countFile();
    await expect(
      mutate(service, "inventory.reconcileStockCount", {
        id: "CNT-AAAA1111",
        expectedVersion: bolt.version,
        items: [
          { itemId: bolt.id, countItemId: "CTI-AAAA1111", countedQuantity: 20 },
          { itemId: nut.id, countItemId: "CTI-BBBB2222", countedQuantity: 4 },
        ],
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await stockOf(service, bolt.id)).toBe(15);
    await expect(
      mutate(service, "inventory.reconcileStockCount", {
        id: "CNT-AAAA1111",
        items: [
          { itemId: bolt.id, countItemId: "CTI-AAAA1111", countedQuantity: 20, expectedVersion: bolt.version + 1 },
          { itemId: nut.id, countItemId: "CTI-BBBB2222", countedQuantity: 4 },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("refuses a negative count", async () => {
    const { service, bolt } = await countFile();
    await expect(
      mutate(service, "inventory.reconcileStockCount", {
        id: "CNT-AAAA1111",
        items: [{ itemId: bolt.id, countItemId: "CTI-AAAA1111", countedQuantity: -1 }],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("a stock count's location", () => {
  it("is the counted item's when none is given; an explicit one wins", async () => {
    const { service, path, add, bolt } = await countFile();
    const shop = await mutate(service, "locations.upsertLocation", { name: "Shop", type: "store" });
    const shelf = await add("WASH", "Washer", 3, { locationId: shop.publicId });
    const count = (id: string, itemId: string, extra: Record<string, unknown> = {}) =>
      mutate(service, "inventory.reconcileStockCount", {
        id,
        items: [{ itemId, countItemId: id.replace("CNT", "CTI"), countedQuantity: 1 }],
        ...extra,
      });

    await count("CNT-AAAA1111", shelf.id);
    await count("CNT-BBBB2222", bolt.id, { locationId: shop.publicId });

    const db = await inspect(path);
    expect(db.all("SELECT public_id, location_id FROM inventory_stock_counts ORDER BY public_id")).toEqual([
      { public_id: "CNT-AAAA1111", location_id: shop.publicId },
      { public_id: "CNT-BBBB2222", location_id: shop.publicId },
    ]);
  });
});

describe("the count-due list", () => {
  it("lists active stocked items never counted or last counted before the period, oldest first", async () => {
    const { service, path, add, bolt, nut } = await countFile();
    await add("LBL", "Label", 0, { trackStock: false });
    await add("OLD", "Old gasket", 1, { status: "inactive" });
    await add("CAM", "Camera", 0, { trackingMode: "serial" });
    const count = (id: string, itemId: string) =>
      mutate(service, "inventory.reconcileStockCount", {
        id,
        items: [{ itemId, countItemId: id.replace("CNT", "CTI"), countedQuantity: 1 }],
      });
    await count("CNT-AAAA1111", bolt.id);
    await count("CNT-BBBB2222", nut.id);
    // The bolt's count was 100 days ago.
    (await inspect(path, { writable: true })).run(
      "UPDATE inventory_stock_counts SET completed_at = ? WHERE public_id = 'CNT-AAAA1111'",
      Date.now() - 100 * 86_400_000,
    );

    const due = await call(service, "inventory.listCountDueItems", { days: 90 });
    expect(due.map((i: any) => [i.name, i.daysSinceCount])).toEqual([["Bolt", 100]]);
    expect(due[0]).toMatchObject({ id: bolt.id, sku: "BOLT", currentStock: 1, lastCountedAt: expect.any(Number) });

    const nothingCounted = await countFile();
    expect((await call(nothingCounted.service, "inventory.listCountDueItems", {})).map((i: any) => [i.name, i.lastCountedAt])).toEqual([
      ["Bolt", null],
      ["Nut", null],
    ]);
  });
});
