// Parity fixture ported from scripts/tracking-test.ts, on a fresh business
// file: serial and lot registers with their strict rules. The cases that need
// purchase-order receiving, customer sales or repair orders stay in that script
// until those modules are on the business file.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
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
