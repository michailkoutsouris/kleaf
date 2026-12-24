// Vehicles, repair orders and check-in entries in History: each change is an
// entry with the desktop app as its change source, and undoing it from History
// restores what it changed.
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createLocalService } from "../../src/local/service";
import { PASSPHRASE, tempFolder, versionOf, clientOf } from "./helpers";

type Entry = { id: string; action: string; entityType: string; entityId: string; changeSource: string; reversible: boolean };

/** A Greek garage (automatic check-in entries on) with a customer, a plated vehicle, a part and a labour service. */
async function garage() {
  const path = join(await tempFolder(), "Test business.kleaf");
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  await service.create(path, PASSPHRASE, { country: "GR" });
  onTestFinished(async () => void (await service.lock()));
  const { call, mutate } = clientOf(service);
  await mutate("locations.upsertLocation", { name: "Garage", type: "garage" });
  const vehicle = await mutate("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "VW", model: "Golf", licensePlate: "ABX-1234" });
  const part = await mutate("inventory.upsertInventoryItem", { sku: "BRK", name: "Brake Pad", currentStock: 20, costPrice: 5 });
  const labor = await mutate("catalog.upsertCatalogItem", {
    customName: "Labor",
    defaultPrice: 50,
    itemType: "service",
    manualTemplate: { templateName: "Labor" },
  });
  return {
    service,
    call,
    mutate,
    vehicleId: vehicle.id as string,
    partId: part.id as string,
    laborId: labor.id as string,
    /** The History entries about one record, oldest first. */
    history: async (publicId: string) =>
      ((await call("activity.list")).entries as Entry[]).filter((entry) => entry.entityId === publicId).reverse(),
    undo: (entry: Entry) => mutate("activity.reverse", { id: entry.id }),
  };
}

const stripLine = ({ lineType, productServiceId, inventoryItemId, description, quantity, unitPrice, taxGroupId, netAmount, taxAmount, taxes }: any) => ({
  lineType,
  productServiceId,
  inventoryItemId,
  description,
  quantity,
  unitPrice,
  taxGroupId,
  netAmount,
  taxAmount,
  taxes,
});

describe("vehicles in History", () => {
  it("records a vehicle's create, edit and delete from the desktop app, and undoes each", async () => {
    const { service, call, mutate, history, undo, vehicleId } = await garage();
    await mutate("vehicles.upsertVehicle", { id: vehicleId, expectedVersion: await versionOf(service, "vehicles.getVehicle", vehicleId), ownership: "dealer_stock", make: "VW", model: "Polo", licensePlate: "ABX-1234" });
    await mutate("vehicles.deleteVehicle", { id: vehicleId });

    const [created, edited, deleted] = await history(vehicleId);
    for (const [entry, action] of [[created, "create"], [edited, "update"], [deleted, "delete"]] as const) {
      expect(entry).toMatchObject({ action, entityType: "vehicle", changeSource: "desktop", reversible: true });
    }

    expect(await undo(deleted)).toEqual({ reversed: true });
    expect(await call("vehicles.getVehicle", { id: vehicleId })).toMatchObject({ model: "Polo" });
    expect(await undo(edited)).toEqual({ reversed: true });
    expect(await call("vehicles.getVehicle", { id: vehicleId })).toMatchObject({ model: "Golf" });
    expect(await undo(created)).toEqual({ reversed: true });
    expect(await call("vehicles.getVehicle", { id: vehicleId })).toBeNull();
  });
});

describe("repair orders in History", () => {
  it("undoes an edit with its lines and totals, and undoes the creation with its automatic check-in entry", async () => {
    const { service, call, mutate, history, undo, vehicleId, partId, laborId } = await garage();
    const order = await mutate("repairOrders.upsertRepairOrder", {
      vehicleId,
      status: "in_progress",
      items: [
        { lineType: "labor", productServiceId: laborId, quantity: 1, unitPrice: 50 },
        { lineType: "part", inventoryItemId: partId, quantity: 2, unitPrice: 10 },
      ],
    });
    const [labor] = order.items;
    await mutate("repairOrders.upsertRepairOrder", {
      id: order.id,
      expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id),
      vehicleId,
      status: "in_progress",
      items: [{ ...labor, id: labor.publicId, quantity: 3 }],
    });
    const [created, edited] = await history(order.id);
    expect(created).toMatchObject({ action: "create", entityType: "repair_order", changeSource: "desktop", reversible: true });
    expect(edited).toMatchObject({ action: "update", entityType: "repair_order", changeSource: "desktop" });

    expect(await undo(edited)).toEqual({ reversed: true });
    const restored = await call("repairOrders.getRepairOrder", { id: order.id });
    expect(restored.items.map(stripLine)).toEqual(order.items.map(stripLine));
    // Greek catalog prices include VAT 24% on repair orders too, as on sales (#45).
    expect(restored).toMatchObject({ subtotalAmount: 56.45, vatAmount: 13.55, totalAmount: 70 });

    expect(await call("checkInLog.listEntries")).toHaveLength(1);
    expect(await undo(created)).toEqual({ reversed: true });
    expect(await call("repairOrders.getRepairOrder", { id: order.id })).toBeNull();
    expect(await call("checkInLog.listEntries")).toEqual([]);
  });

  it("undoes an approval with what the customer accepted by it", async () => {
    const { call, mutate, history, undo, vehicleId, laborId } = await garage();
    const order = await mutate("repairOrders.upsertRepairOrder", { vehicleId, items: [{ lineType: "labor", productServiceId: laborId, quantity: 1, unitPrice: 50 }] });
    expect(await mutate("repairOrders.updateRepairOrderStatus", { id: order.id, expectedVersion: order.version, status: "approved" })).toMatchObject({ acceptedTotal: 50 });
    const [, approval] = await history(order.id);
    expect(await undo(approval)).toEqual({ reversed: true });
    expect(await call("repairOrders.getRepairOrder", { id: order.id })).toMatchObject({ status: "estimate", acceptedAt: null, acceptedTotal: null });
  });

  it("takes what the customer accepted along when an older status change is undone", async () => {
    const { service, call, mutate, history, undo, vehicleId, laborId } = await garage();
    const line = { lineType: "labor", productServiceId: laborId, quantity: 1, unitPrice: 50 };
    /** Moves a new order through these statuses, then undoes its first change of status. */
    const undone = async (first: string, ...rest: string[]) => {
      const { id } = await mutate("repairOrders.upsertRepairOrder", { vehicleId, status: first, items: [line] });
      const version = () => versionOf(service, "repairOrders.getRepairOrder", id);
      for (const status of rest) {
        // Every yes is to a total of its own.
        if (status === "approved") await mutate("repairOrders.upsertRepairOrder", { id, expectedVersion: await version(), vehicleId, notes: "More work", items: [{ ...line, unitPrice: 80 }] });
        await mutate("repairOrders.updateRepairOrderStatus", { id, expectedVersion: await version(), status });
      }
      const change = (await history(id)).find((entry: any) => entry.action === "update" && entry.before.status !== entry.after.status)!;
      expect(await undo(change)).toEqual({ reversed: true });
      const { status, acceptedAt, acceptedTotal } = await call("repairOrders.getRepairOrder", { id });
      return [status, acceptedAt != null, acceptedTotal];
    };
    // Back to a draft or an estimate, nothing is accepted.
    expect(await undone("draft", "estimate", "approved")).toEqual(["draft", false, null]);
    expect(await undone("estimate", "in_progress", "approved", "awaiting_parts")).toEqual(["estimate", false, null]);
    // Back to approved, the yes a later estimate cleared is there again, and a newer one stays.
    expect(await undone("approved", "in_progress", "estimate")).toEqual(["approved", true, 50]);
    expect(await undone("approved", "in_progress", "approved")).toEqual(["approved", true, 80]);
    expect(await undone("in_progress", "awaiting_parts", "approved")).toEqual(["in_progress", true, 80]);
  });

  it("records a completion, which History does not undo once it took parts out of stock, and undoes a delete", async () => {
    const { service, call, mutate, history, undo, vehicleId, partId } = await garage();
    const order = await mutate("repairOrders.upsertRepairOrder", {
      vehicleId,
      status: "in_progress",
      items: [{ lineType: "part", inventoryItemId: partId, quantity: 2, unitPrice: 10 }],
    });
    await mutate("repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) });
    const completion = (await history(order.id))[1];
    expect(completion).toMatchObject({ action: "update", entityType: "repair_order", changeSource: "desktop" });
    expect(await call("activity.reverseAnalyze", { id: completion.id })).toMatchObject({
      canReverse: false,
      blockers: [{ label: "Completed or invoiced repair order", count: 1 }],
    });

    const draft = await mutate("repairOrders.upsertRepairOrder", { vehicleId, status: "draft", items: [] });
    await mutate("repairOrders.deleteRepairOrder", { id: draft.id });
    const [, deleted] = await history(draft.id);
    expect(deleted).toMatchObject({ action: "delete", entityType: "repair_order", changeSource: "desktop" });
    expect(await undo(deleted)).toEqual({ reversed: true });
    expect(await call("repairOrders.getRepairOrder", { id: draft.id })).toMatchObject({ status: "draft" });
  });
});

describe("check-in entries in History", () => {
  it("records adding, closing and deleting an entry, and undoes each", async () => {
    const { service, call, mutate, history, undo } = await garage();
    const entry = await mutate("checkInLog.addEntry", { vehiclePlate: "ZZZ-9999", entryType: "wash" });
    await mutate("checkInLog.closeEntry", { id: entry.id, expectedVersion: await versionOf(service, "checkInLog.listEntries", entry.id) });
    await mutate("checkInLog.deleteEntry", { id: entry.id });

    const [added, closed, deleted] = await history(entry.id);
    for (const [row, action] of [[added, "create"], [closed, "update"], [deleted, "delete"]] as const) {
      expect(row).toMatchObject({ action, entityType: "vehicle_check_in", changeSource: "desktop", reversible: true });
    }

    expect(await undo(deleted)).toEqual({ reversed: true });
    expect(await call("checkInLog.listEntries")).toMatchObject([{ id: entry.id, checkedOutAt: expect.any(Number) }]);
    expect(await undo(closed)).toEqual({ reversed: true });
    expect(await call("checkInLog.listEntries")).toMatchObject([{ id: entry.id, checkedOutAt: null }]);
    expect(await undo(added)).toEqual({ reversed: true });
    expect(await call("checkInLog.listEntries")).toEqual([]);
  });
});
