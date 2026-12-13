// Serial and lot registers with their strict rules, and customer sales of
// tracked items, on a fresh business file. Purchase-order receiving is in
// purchase-orders.test.ts, repair-order consumption in repair-orders.test.ts.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { isWriteRpc } from "../../../src/shared/rpc-catalogue";
import { call, mutate, freshBusinessFile, inspect, versionOf, addLocation } from "./helpers";

/** A business file with a default location. */
async function trackingFile() {
  const file = await freshBusinessFile();
  const location = await mutate(file.service, "locations.upsertLocation", { name: "HQ", type: "warehouse" });
  return { ...file, location };
}

/** A business file with an empty lot-tracked item "Oil 5W30". */
async function lotFile() {
  const file = await trackingFile();
  const item = await mutate(file.service, "inventory.upsertInventoryItem", {
    sku: "LOT-1",
    name: "Oil 5W30",
    currentStock: 0,
    trackingMode: "lot",
  });
  return { ...file, item };
}

/** A business file with a serial-tracked item "Camera" (12 months' warranty) holding A1, A2 and A3. */
async function serialFile() {
  const file = await trackingFile();
  const item = await mutate(file.service, "inventory.upsertInventoryItem", {
    sku: "SER-1",
    name: "Camera",
    currentStock: 0,
    trackingMode: "serial",
    warrantyMonths: 12,
  });
  await mutate(file.service, "inventory.createStockMovement", {
    itemId: item.id,
    movementType: "in",
    quantity: 3,
    serials: ["A1", "A2", "A3"],
  });
  return { ...file, item };
}

const refusal = (status: number, message: string | RegExp) => ({
  status,
  message: typeof message === "string" ? expect.stringContaining(message) : expect.stringMatching(message),
});

describe("tracking mode", () => {
  it("is kept on the item with its warranty, and a tracked item starts with no stock", async () => {
    const { service } = await trackingFile();
    await expect(
      mutate(service, "inventory.upsertInventoryItem", { sku: "SER-1", name: "Camera", currentStock: 5, trackingMode: "serial" }),
    ).rejects.toMatchObject(refusal(400, "start at 0 stock"));

    const camera = await mutate(service, "inventory.upsertInventoryItem", {
      sku: "SER-1",
      name: "Camera",
      currentStock: 0,
      trackingMode: "serial",
      warrantyMonths: 12,
    });
    expect(camera).toMatchObject({ trackingMode: "serial", warrantyMonths: 12 });
    // An edit that does not name a tracking mode keeps it.
    expect(await mutate(service, "inventory.upsertInventoryItem", { id: camera.id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", camera.id), sku: "SER-1", name: "Camera 2" })).toMatchObject({
      trackingMode: "serial",
    });
  });

  it("cannot change while the item holds stock, nor can an edit change a tracked item's stock", async () => {
    const { service, item } = await serialFile();
    const edit = async (args: Record<string, unknown>) =>
      mutate(service, "inventory.upsertInventoryItem", { id: item.id, expectedVersion: await versionOf(service, "inventory.getInventoryItem", item.id), sku: "SER-1", name: "Camera", ...args });

    await expect(edit({ trackingMode: null, currentStock: 3 })).rejects.toMatchObject(
      refusal(409, "only change while the item's stock is 0"),
    );
    await expect(edit({ trackingMode: "lot", currentStock: 3 })).rejects.toMatchObject(
      refusal(409, "only change while the item's stock is 0"),
    );
    await expect(edit({ currentStock: 10 })).rejects.toMatchObject(refusal(409, "movement carrying serial/lot detail"));
    expect(await edit({ name: "Camera X", currentStock: 3 })).toMatchObject({ name: "Camera X", trackingMode: "serial", currentStock: 3 });
  });
});

describe("serials", () => {
  it("enter only with exactly one serial number per unit, never twice in stock", async () => {
    const { service, item } = await serialFile();
    const receive = (args: Record<string, unknown>) =>
      mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "in", ...args });

    await expect(receive({ quantity: 3 })).rejects.toMatchObject(refusal(400, "give 3 serial numbers"));
    await expect(receive({ quantity: 3, serials: ["B1", "B2"] })).rejects.toMatchObject(refusal(400, "give 3 serial numbers (2 given)"));
    await expect(receive({ quantity: 1.5, serials: ["B1"] })).rejects.toMatchObject(refusal(400, "whole units"));
    await expect(receive({ quantity: 1, serials: ["A1"] })).rejects.toMatchObject(refusal(409, "already in stock"));

    const serials = await call(service, "tracking.listSerials", { itemId: item.id });
    expect(serials.map((s: any) => [s.serialNumber, s.status, s.warrantyMonths]).sort()).toEqual([
      ["A1", "in_stock", 12],
      ["A2", "in_stock", 12],
      ["A3", "in_stock", 12],
    ]);
    expect(serials[0].id).toMatch(/^SER-/);
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 3 });
  });

  it("leave a manual movement only when picked by number", async () => {
    const { service, item } = await serialFile();
    const takeOut = (args: Record<string, unknown>) =>
      mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "out", quantity: 1, ...args });

    await expect(takeOut({})).rejects.toMatchObject(refusal(400, "pick 1 serial"));
    await expect(takeOut({ serials: ["Z9"] })).rejects.toMatchObject(refusal(409, "Serial Z9 is not in stock"));
    expect(await takeOut({ serials: ["A2"] })).toMatchObject({ stockAfter: 2 });

    const byNumber = Object.fromEntries(
      (await call(service, "tracking.listSerials", { itemId: item.id })).map((s: any) => [s.serialNumber, s.status]),
    );
    expect(byNumber).toEqual({ A1: "in_stock", A2: "removed", A3: "in_stock" });
    expect(await call(service, "tracking.listSerials", { itemId: item.id, status: "removed" })).toHaveLength(1);
  });
});

describe("lots", () => {
  it("enter only with allocations totalling the quantity, and leave a manual movement only from named lots", async () => {
    const { service, item } = await lotFile();
    const move = (args: Record<string, unknown>) =>
      mutate(service, "inventory.createStockMovement", { itemId: item.id, ...args });

    await expect(move({ movementType: "in", quantity: 10 })).rejects.toMatchObject(refusal(400, "lot allocations must total 10"));
    await expect(
      move({ movementType: "in", quantity: 10, lots: [{ lotNumber: "L-1", quantity: 4 }] }),
    ).rejects.toMatchObject(refusal(400, "must total 10 (4 given)"));
    await move({ movementType: "in", quantity: 5, lots: [{ lotNumber: "L-AUG", quantity: 5, expiryDate: "2026-08-01" }] });
    await move({ movementType: "in", quantity: 10, lots: [{ lotNumber: "L-SEP", quantity: 10, expiryDate: "2026-09-15" }] });

    await expect(move({ movementType: "out", quantity: 2 })).rejects.toMatchObject(refusal(400, "allocate 2 across its lots"));
    await expect(
      move({ movementType: "out", quantity: 6, lots: [{ lotNumber: "L-AUG", quantity: 6 }] }),
    ).rejects.toMatchObject(refusal(409, "has only 5 left"));
    expect(await move({ movementType: "out", quantity: 5, lots: [{ lotNumber: "L-AUG", quantity: 5 }] })).toMatchObject({
      stockAfter: 10,
    });
    // An emptied lot leaves the listing unless asked for.
    expect(await call(service, "tracking.listLots", { itemId: item.id })).toEqual([
      expect.objectContaining({ lotNumber: "L-SEP", quantityRemaining: 10 }),
    ]);
    expect(await call(service, "tracking.listLots", { itemId: item.id, includeEmpty: true })).toEqual([
      expect.objectContaining({ lotNumber: "L-AUG", quantityReceived: 5, quantityRemaining: 0 }),
      expect.objectContaining({ lotNumber: "L-SEP", quantityRemaining: 10 }),
    ]);
  });

  it("keep their expiry dates and come back in lot listings, earliest expiry first", async () => {
    const { service, item } = await lotFile();
    expect(item.trackingMode).toBe("lot");
    const receive = (lotNumber: string, quantity: number, expiryDate?: string) =>
      mutate(service, "inventory.createStockMovement", {
        itemId: item.id,
        movementType: "in",
        quantity,
        lots: [{ lotNumber, quantity, ...(expiryDate ? { expiryDate } : {}) }],
      });

    expect(await receive("L-SEP", 10, "2026-09-15")).toMatchObject({ stockAfter: 10 });
    await receive("L-AUG", 5, "2026-08-01");
    await receive("L-NONE", 2);

    expect(await call(service, "tracking.listLots", { itemId: item.id })).toEqual([
      expect.objectContaining({ lotNumber: "L-AUG", expiryDate: "2026-08-01", quantityReceived: 5, quantityRemaining: 5 }),
      expect.objectContaining({ lotNumber: "L-SEP", expiryDate: "2026-09-15", quantityReceived: 10, quantityRemaining: 10 }),
      expect.objectContaining({ lotNumber: "L-NONE", expiryDate: null, quantityRemaining: 2 }),
    ]);
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 17 });
  });

  it("say which lots expired with stock left, by the rule reminders use", async () => {
    const { service, item } = await lotFile();
    for (const [lotNumber, expiryDate] of [["L-OLD", "2000-01-01"], ["L-NEW", "2999-12-31"]])
      await mutate(service, "inventory.createStockMovement", {
        itemId: item.id,
        movementType: "in",
        quantity: 1,
        lots: [{ lotNumber, quantity: 1, expiryDate }],
      });
    expect(await call(service, "tracking.listLots", { itemId: item.id })).toEqual([
      expect.objectContaining({ lotNumber: "L-OLD", expired: true }),
      expect.objectContaining({ lotNumber: "L-NEW", expired: false }),
    ]);
  });
});

describe("serial lookup", () => {
  it("finds a serial across items with its item and warranty, as a read", async () => {
    const { service, item } = await serialFile();
    expect(isWriteRpc("tracking.lookupSerial")).toBe(false);

    // A read takes no client mutation id.
    const found = await call(service, "tracking.lookupSerial", { serialNumber: "A1" });
    expect(found).toEqual({
      found: true,
      matches: [expect.objectContaining({ serialNumber: "A1", itemId: item.id, itemName: "Camera", sku: "SER-1", status: "in_stock" })],
    });
    expect(await call(service, "tracking.lookupSerial", { serialNumber: "NOPE" })).toEqual({ found: false, matches: [] });
  });
});

describe("a serial's warranty and notes", () => {
  it("are edited without touching stock", async () => {
    const { service, path, item } = await serialFile();
    const [a1] = await call(service, "tracking.listSerials", { itemId: item.id }).then((rows) =>
      rows.filter((s: any) => s.serialNumber === "A1"),
    );

    expect(
      await mutate(service, "tracking.updateSerial", { id: a1.id, expectedVersion: a1.version, warrantyUntil: "2027-01-31", notes: "Scratched lid" }),
    ).toMatchObject({ serialNumber: "A1", warrantyUntil: "2027-01-31", notes: "Scratched lid", status: "in_stock" });
    await expect(mutate(service, "tracking.updateSerial", { id: "SER-ZZZZ9999", notes: "x" })).rejects.toMatchObject({
      status: 404,
    });
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 3 });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements")).toEqual([{ n: 1 }]);
  });

  it("are recorded in History and undone from it", async () => {
    const { service, item } = await serialFile();
    const [a1] = (await call(service, "tracking.listSerials", { itemId: item.id })).filter((s: any) => s.serialNumber === "A1");
    await mutate(service, "tracking.updateSerial", { id: a1.id, expectedVersion: a1.version, warrantyUntil: "2027-01-31", notes: "Scratched lid" });

    const entry = (await call(service, "activity.list")).entries.find((e: any) => e.entityType === "inventory_serial");
    expect(entry).toMatchObject({ action: "update", entityId: a1.id, entityLabel: "A1", reversible: true });
    expect(await mutate(service, "activity.reverse", { id: entry.id })).toEqual({ reversed: true });
    const [undone] = (await call(service, "tracking.listSerials", { itemId: item.id })).filter((s: any) => s.id === a1.id);
    expect(undone).toMatchObject({ warrantyUntil: a1.warrantyUntil ?? null, notes: a1.notes ?? null, status: "in_stock" });
  });
});

describe("a transfer", () => {
  it("moves the named serials to the same SKU at the other location, and needs them named", async () => {
    const { service, path, item } = await serialFile();
    const shop = await addLocation(service);
    const transfer = (args: Record<string, unknown>) =>
      mutate(service, "inventory.transferStock", { itemId: item.id, toLocationId: shop.publicId, quantity: 1, ...args });

    await expect(transfer({})).rejects.toMatchObject(refusal(400, "pick 1 serial"));
    const moved = await transfer({ serials: ["A3"] });

    expect(moved).toMatchObject({ sourceStock: 2, destinationStock: 1, destinationCreated: true });
    const db = await inspect(path);
    expect(
      db.all("SELECT public_id FROM inventory_items WHERE sku = 'SER-1' AND location_id = ? AND deleted_at IS NULL", shop.publicId),
    ).toEqual([{ public_id: moved.destinationItemId }]);
    expect(await call(service, "inventory.getInventoryItem", { id: moved.destinationItemId })).toMatchObject({
      sku: "SER-1",
      trackingMode: "serial",
      locationId: shop.publicId,
    });
    expect(await call(service, "tracking.listSerials", { itemId: moved.destinationItemId })).toEqual([
      expect.objectContaining({ serialNumber: "A3", status: "in_stock", sourceType: "transfer" }),
    ]);
    expect(await call(service, "tracking.listSerials", { itemId: item.id, status: "in_stock" })).toHaveLength(2);
  });

  it("moves lots with their expiry dates", async () => {
    const { service, item } = await lotFile();
    const shop = await addLocation(service);
    await mutate(service, "inventory.createStockMovement", {
      itemId: item.id,
      movementType: "in",
      quantity: 10,
      lots: [{ lotNumber: "L-SEP", quantity: 10, expiryDate: "2026-09-15" }],
    });

    const moved = await mutate(service, "inventory.transferStock", {
      itemId: item.id,
      toLocationId: shop.publicId,
      quantity: 4,
      lots: [{ lotNumber: "L-SEP", quantity: 4 }],
    });

    expect(await call(service, "tracking.listLots", { itemId: moved.destinationItemId })).toEqual([
      expect.objectContaining({ lotNumber: "L-SEP", expiryDate: "2026-09-15", quantityRemaining: 4 }),
    ]);
    expect(await call(service, "tracking.listLots", { itemId: item.id })).toEqual([
      expect.objectContaining({ lotNumber: "L-SEP", quantityRemaining: 6 }),
    ]);
  });
});

describe("a movement on a tracked item", () => {
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Array<{ id: string; entityType: string }>)
      .filter((e) => e.entityType === "inventory_item")
      .reverse(); // oldest first
  const undo = (service: LocalService, id: string) => mutate(service, "activity.reverse", { id });
  const movements = async (path: string) =>
    (await inspect(path))
      .all("SELECT movement_type, quantity, reference_type, tracking_detail FROM inventory_stock_movements ORDER BY rowid")
      .map((m) => ({ ...m, tracking_detail: JSON.parse(m.tracking_detail) }));

  it("records the serials it carried, and undoing it in History puts exactly those back", async () => {
    const { service, path, item } = await serialFile();
    await mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "out", quantity: 2, serials: ["A3", "A1"] });
    const takenOut = (await history(service)).at(-1)!;

    expect(await undo(service, takenOut.id)).toEqual({ reversed: true });

    expect(await movements(path)).toEqual([
      { movement_type: "in", quantity: 3, reference_type: "manual", tracking_detail: { serials: ["A1", "A2", "A3"] } },
      { movement_type: "out", quantity: -2, reference_type: "manual", tracking_detail: { serials: ["A3", "A1"] } },
      { movement_type: "adjustment", quantity: 2, reference_type: "reversal", tracking_detail: { serials: ["A3", "A1"] } },
    ]);
    const serials = await call(service, "tracking.listSerials", { itemId: item.id });
    expect(serials.map((s: any) => [s.serialNumber, s.status]).sort()).toEqual([
      ["A1", "in_stock"],
      ["A2", "in_stock"],
      ["A3", "in_stock"],
    ]);
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 3 });
  });

  it("records the lots it carried, and undoing it in History restocks or takes out exactly those", async () => {
    const { service, path, item } = await lotFile();
    const move = (args: Record<string, unknown>) => mutate(service, "inventory.createStockMovement", { itemId: item.id, ...args });
    await move({ movementType: "in", quantity: 10, lots: [{ lotNumber: "L-1", quantity: 10, expiryDate: "2026-09-15" }] });
    await move({ movementType: "in", quantity: 5, lots: [{ lotNumber: "L-2", quantity: 5 }] });
    await move({ movementType: "out", quantity: 4, lots: [{ lotNumber: "L-1", quantity: 3 }, { lotNumber: "L-2", quantity: 1 }] });
    const [received1, received2, takenOut] = await history(service).then((entries) => entries.slice(1));

    expect(await undo(service, takenOut.id)).toEqual({ reversed: true });
    expect(await undo(service, received2.id)).toEqual({ reversed: true });

    const lots = await call(service, "tracking.listLots", { itemId: item.id, includeEmpty: true });
    expect(lots.map((l: any) => [l.lotNumber, l.expiryDate, l.quantityRemaining])).toEqual([
      ["L-1", "2026-09-15", 10],
      ["L-2", null, 0],
    ]);
    expect((await movements(path)).slice(3)).toEqual([
      {
        movement_type: "adjustment",
        quantity: 4,
        reference_type: "reversal",
        tracking_detail: { lots: [{ lotNumber: "L-1", quantity: 3, expiryDate: "2026-09-15" }, { lotNumber: "L-2", quantity: 1, expiryDate: null }] },
      },
      { movement_type: "adjustment", quantity: -5, reference_type: "reversal", tracking_detail: { lots: [{ lotNumber: "L-2", quantity: 5, expiryDate: null }] } },
    ]);
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 10 });

    // Undoing the first intake needs all 10 units of L-1 back, though the item holds enough in other lots.
    await move({ movementType: "out", quantity: 1, lots: [{ lotNumber: "L-1", quantity: 1 }] });
    await move({ movementType: "in", quantity: 5, lots: [{ lotNumber: "L-3", quantity: 5 }] });
    await expect(undo(service, received1.id)).rejects.toMatchObject(refusal(409, "Lot L-1 has only 9 left"));
    expect(await call(service, "tracking.listLots", { itemId: item.id })).toEqual([
      expect.objectContaining({ lotNumber: "L-1", quantityRemaining: 9 }),
      expect.objectContaining({ lotNumber: "L-3", quantityRemaining: 5 }),
    ]);
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 14 });
  });
});

describe("a customer sale of tracked items", () => {
  /**
   * The serial file's Camera (A1-A3) and an Oil holding lots L-SEP (10, expiring
   * 2026-09-15) and L-AUG (5, 2026-08-01), each sold through a made-in-house
   * catalog product that takes one unit per unit sold.
   */
  async function shopFile() {
    const file = await serialFile();
    const { service, item: camera } = file;
    const oil = await mutate(service, "inventory.upsertInventoryItem", { sku: "LOT-1", name: "Oil 5W30", currentStock: 0, trackingMode: "lot" });
    await mutate(service, "inventory.createStockMovement", {
      itemId: oil.id,
      movementType: "in",
      quantity: 15,
      lots: [
        { lotNumber: "L-SEP", quantity: 10, expiryDate: "2026-09-15" },
        { lotNumber: "L-AUG", quantity: 5, expiryDate: "2026-08-01" },
      ],
    });
    const product = async (name: string, inventoryItemId: string) => {
      const created = await mutate(service, "catalog.upsertCatalogItem", {
        customName: name,
        defaultPrice: 50,
        itemType: "product",
        isMadeInHouse: true,
        manualTemplate: { templateName: name },
      });
      await mutate(service, "productComponents.upsertProductComponent", { productId: created.id, inventoryItemId, quantityRequired: 1 });
      return created.id as string;
    };
    const cameraProduct = await product("Camera (retail)", camera.id);
    const oilProduct = await product("Oil (retail)", oil.id);
    const db = await inspect(file.path);
    const serials = () =>
      Object.fromEntries(db.all("SELECT serial_number, status FROM inventory_serials ORDER BY serial_number").map((s) => [s.serial_number, s.status]));
    const lots = () => Object.fromEntries(db.all("SELECT lot_number, quantity_remaining FROM inventory_lots ORDER BY lot_number").map((l) => [l.lot_number, l.quantity_remaining]));
    const stock = () => Object.fromEntries(db.all("SELECT sku, current_stock FROM inventory_items ORDER BY sku").map((i) => [i.sku, i.current_stock]));
    const sale = (items: Array<Record<string, unknown>>) => ({
      id: "SAL-TRKT0001",
      date: "2026-07-12",
      paymentMethod: "cash",
      items: items.map((line, index) => ({ id: `SLI-TRKT000${index + 1}`, quantity: 1, unitPrice: 50, ...line })),
    });
    return { ...file, db, cameraProduct, oilProduct, serials, lots, stock, sale };
  }
  const saleEntries = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Array<{ id: string; entityType: string; action: string }>).filter(
      (e) => e.entityType === "customer_sale",
    );

  it("takes out exactly the chosen serials and lots, and lists them on the sale's lines", async () => {
    const { service, cameraProduct, oilProduct, serials, lots, stock, sale } = await shopFile();
    await mutate(
      service,
      "customerSales.upsertCustomerSale",
      sale([
        { catalogItemId: cameraProduct, quantity: 2, serials: ["A3", "A2"] },
        { catalogItemId: oilProduct, quantity: 7, lots: [{ lotNumber: "L-SEP", quantity: 7 }] },
      ]),
    );

    expect(serials()).toEqual({ A1: "in_stock", A2: "sold", A3: "sold" });
    expect(lots()).toEqual({ "L-AUG": 5, "L-SEP": 3 });
    expect(stock()).toEqual({ "LOT-1": 8, "SER-1": 1 });
    // The catalog says which lines ask for serials or lots.
    expect((await call(service, "catalog.listCatalogItems")).map((c: any) => [c.customName, c.trackingMode])).toEqual([
      ["Camera (retail)", "serial"],
      ["Oil (retail)", "lot"],
    ]);
    const [listed] = await call(service, "customerSales.listCustomerSales");
    expect(listed.items).toEqual([
      expect.objectContaining({ serials: ["A3", "A2"] }),
      expect.objectContaining({ lots: [{ lotNumber: "L-SEP", quantity: 7, expiryDate: "2026-09-15" }] }),
    ]);
    // The sold serial is found with its sale.
    expect((await call(service, "tracking.lookupSerial", { serialNumber: "A3" })).matches).toEqual([
      expect.objectContaining({ status: "sold", soldRefType: "customer_sale", soldRefId: "SAL-TRKT0001" }),
    ]);
  });

  it("refuses an unknown serial or a short lot, writing nothing", async () => {
    const { service, cameraProduct, oilProduct, serials, lots, stock, sale } = await shopFile();
    const save = (line: Record<string, unknown>) => mutate(service, "customerSales.upsertCustomerSale", sale([line]));

    await expect(save({ catalogItemId: cameraProduct, serials: ["ZZ-9"] })).rejects.toMatchObject(refusal(409, "Serial ZZ-9 is not in stock"));
    await expect(save({ catalogItemId: oilProduct, quantity: 6, lots: [{ lotNumber: "L-AUG", quantity: 6 }] })).rejects.toMatchObject(
      refusal(409, "Lot L-AUG has only 5 left"),
    );
    await expect(save({ catalogItemId: cameraProduct, quantity: 2, serials: ["A1"] })).rejects.toMatchObject(refusal(400, "Give 2 serial numbers (1 given)"));

    expect(serials()).toEqual({ A1: "in_stock", A2: "in_stock", A3: "in_stock" });
    expect(lots()).toEqual({ "L-AUG": 5, "L-SEP": 10 });
    expect(stock()).toEqual({ "LOT-1": 15, "SER-1": 3 });
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([]);
  });

  it("picks the oldest serial and the earliest-expiring lot when none are chosen", async () => {
    const { service, cameraProduct, oilProduct, serials, lots, sale } = await shopFile();
    await mutate(service, "customerSales.upsertCustomerSale", sale([{ catalogItemId: cameraProduct }, { catalogItemId: oilProduct, quantity: 7 }]));

    expect(serials()).toEqual({ A1: "sold", A2: "in_stock", A3: "in_stock" });
    expect(lots()).toEqual({ "L-AUG": 0, "L-SEP": 8 });
  });

  it("moves nothing twice for a repeated client mutation id", async () => {
    const { service, db, cameraProduct, oilProduct, serials, lots, stock, sale } = await shopFile();
    const args = {
      ...sale([
        { catalogItemId: cameraProduct, serials: ["A2"] },
        { catalogItemId: oilProduct, quantity: 2, lots: [{ lotNumber: "L-AUG", quantity: 2 }] },
      ]),
      clientMutationId: crypto.randomUUID(),
    };
    await call(service, "customerSales.upsertCustomerSale", args);
    await call(service, "customerSales.upsertCustomerSale", args);

    expect(serials()).toEqual({ A1: "in_stock", A2: "sold", A3: "in_stock" });
    expect(lots()).toEqual({ "L-AUG": 3, "L-SEP": 10 });
    expect(stock()).toEqual({ "LOT-1": 13, "SER-1": 2 });
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements WHERE movement_type = 'sale'")[0].n).toBe(2);
  });

  it("gives the old units back and takes the new ones when an edit changes the picks, and undoing the edit swaps them back", async () => {
    const { service, cameraProduct, serials, stock, sale } = await shopFile();
    await mutate(service, "customerSales.upsertCustomerSale", sale([{ catalogItemId: cameraProduct, serials: ["A1"] }]));
    await mutate(service, "customerSales.upsertCustomerSale", { ...sale([{ catalogItemId: cameraProduct, serials: ["A3"] }]), expectedVersion: 1 });

    expect(serials()).toEqual({ A1: "in_stock", A2: "in_stock", A3: "sold" });
    expect(stock()).toMatchObject({ "SER-1": 2 });

    // Undoing the edit in History gives A3 back and takes A1 again.
    const edit = (await saleEntries(service)).find((e) => e.action === "update")!;
    expect(await mutate(service, "activity.reverse", { id: edit.id })).toEqual({ reversed: true });
    expect(serials().A3).toBe("in_stock");
    expect(serials().A1).not.toBe("in_stock");
    expect(stock()).toMatchObject({ "SER-1": 2 });
  });

  it("is undone in History: undoing its creation restores the units, undoing its deletion takes the same ones again", async () => {
    const { service, cameraProduct, oilProduct, serials, lots, stock, sale } = await shopFile();
    const lines = sale([
      { catalogItemId: cameraProduct, serials: ["A2"] },
      { catalogItemId: oilProduct, quantity: 7, lots: [{ lotNumber: "L-SEP", quantity: 4 }, { lotNumber: "L-AUG", quantity: 3 }] },
    ]);
    await mutate(service, "customerSales.upsertCustomerSale", lines);
    const [created] = await saleEntries(service);

    expect(await mutate(service, "activity.reverse", { id: created.id })).toEqual({ reversed: true });
    expect(serials()).toEqual({ A1: "in_stock", A2: "in_stock", A3: "in_stock" });
    expect(lots()).toEqual({ "L-AUG": 5, "L-SEP": 10 });
    expect(stock()).toEqual({ "LOT-1": 15, "SER-1": 3 });

    // Sold again (a new sale id), deleted, and the deletion undone.
    await mutate(service, "customerSales.upsertCustomerSale", {
      ...lines,
      id: "SAL-TRKT0002",
      items: lines.items.map(({ id, ...line }) => line),
    });
    await mutate(service, "customerSales.deleteCustomerSale", { id: "SAL-TRKT0002" });
    expect(serials()).toEqual({ A1: "in_stock", A2: "in_stock", A3: "in_stock" });
    const deleted = (await saleEntries(service)).find((e) => e.action === "delete")!;

    expect(await mutate(service, "activity.reverse", { id: deleted.id })).toEqual({ reversed: true });
    expect(serials()).toMatchObject({ A1: "in_stock", A3: "in_stock" });
    expect(serials().A2).not.toBe("in_stock");
    expect(lots()).toEqual({ "L-AUG": 2, "L-SEP": 6 });
    expect(stock()).toEqual({ "LOT-1": 8, "SER-1": 2 });
  });
});
