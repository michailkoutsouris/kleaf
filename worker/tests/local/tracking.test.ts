// Parity fixture ported from scripts/tracking-test.ts, on a fresh business
// file: serial and lot registers with their strict rules. The cases that need
// purchase-order receiving, customer sales or repair orders stay in that script
// until those modules are on the business file.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { MUTATION_NAMES } from "../../src/routes/registry";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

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
    expect(await mutate(service, "inventory.upsertInventoryItem", { id: camera.id, sku: "SER-1", name: "Camera 2" })).toMatchObject({
      trackingMode: "serial",
    });
  });

  it("cannot change while the item holds stock, nor can an edit change a tracked item's stock", async () => {
    const { service, item } = await serialFile();
    const edit = (args: Record<string, unknown>) =>
      mutate(service, "inventory.upsertInventoryItem", { id: item.id, sku: "SER-1", name: "Camera", ...args });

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

    await expect(receive({ quantity: 3 })).rejects.toMatchObject(refusal(400, "provide exactly 3 serial"));
    await expect(receive({ quantity: 3, serials: ["B1", "B2"] })).rejects.toMatchObject(refusal(400, "provide exactly 3"));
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

    await expect(move({ movementType: "in", quantity: 10 })).rejects.toMatchObject(refusal(400, "lot allocations totalling 10"));
    await expect(
      move({ movementType: "in", quantity: 10, lots: [{ lotNumber: "L-1", quantity: 4 }] }),
    ).rejects.toMatchObject(refusal(400, "totalling 10 (got 4)"));
    await move({ movementType: "in", quantity: 5, lots: [{ lotNumber: "L-AUG", quantity: 5, expiryDate: "2026-08-01" }] });
    await move({ movementType: "in", quantity: 10, lots: [{ lotNumber: "L-SEP", quantity: 10, expiryDate: "2026-09-15" }] });

    await expect(move({ movementType: "out", quantity: 2 })).rejects.toMatchObject(refusal(400, "allocate 2 across lots"));
    await expect(
      move({ movementType: "out", quantity: 6, lots: [{ lotNumber: "L-AUG", quantity: 6 }] }),
    ).rejects.toMatchObject(refusal(409, "has only 5 remaining"));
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
});

describe("serial lookup", () => {
  it("finds a serial across items with its item and warranty, as a read", async () => {
    const { service, item } = await serialFile();
    expect(MUTATION_NAMES.has("tracking.lookupSerial")).toBe(false);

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
      await mutate(service, "tracking.updateSerial", { id: a1.id, warrantyUntil: "2027-01-31", notes: "Scratched lid" }),
    ).toMatchObject({ serialNumber: "A1", warrantyUntil: "2027-01-31", notes: "Scratched lid", status: "in_stock" });
    await expect(mutate(service, "tracking.updateSerial", { id: "SER-ZZZZ9999", notes: "x" })).rejects.toMatchObject({
      status: 404,
    });
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 3 });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements")).toEqual([{ n: 1 }]);
  });
});

describe("a transfer", () => {
  it("moves the named serials to the same SKU at the other location, and needs them named", async () => {
    const { service, path, item } = await serialFile();
    const shop = await mutate(service, "locations.upsertLocation", { name: "Shop", type: "store" });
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
    const shop = await mutate(service, "locations.upsertLocation", { name: "Shop", type: "store" });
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
    await expect(undo(service, received1.id)).rejects.toMatchObject(refusal(409, "Lot L-1 has only 9 remaining"));
    expect(await call(service, "tracking.listLots", { itemId: item.id })).toEqual([
      expect.objectContaining({ lotNumber: "L-1", quantityRemaining: 9 }),
      expect.objectContaining({ lotNumber: "L-3", quantityRemaining: 5 }),
    ]);
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 14 });
  });
});
