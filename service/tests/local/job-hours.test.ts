// The hours staff worked on repair orders, through the local service's dispatch: who, which day,
// how long. They change nothing else of the order, and are neither shifts nor money.
import { describe, expect, it } from "vitest";

import { PROFILE } from "./document-fixture";
import { addLocation, call, freshBusinessFile, inspect, invoiceSource, mutate, refused } from "./helpers";

/** A garage with two mechanics and an order for one vehicle: two hours of labour at 50. */
async function garage() {
  const file = await freshBusinessFile();
  const { service } = file;
  await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);
  await addLocation(service, "Garage", "garage");
  const staff = async (firstName: string, lastName: string) =>
    (await mutate(service, "personnel.upsertPersonnel", { firstName, lastName, employmentType: "full_time", employmentStatus: "active" })).publicId as string;
  const customer = await mutate(service, "customers.upsertCustomer", { fullName: "Acme Ltd", companyName: "Acme Ltd", customerType: "business", taxId: "123456789", country: "GRC" });
  const vehicle = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId: customer.publicId, make: "VW", model: "Golf" });
  const open = () =>
    mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.id, status: "in_progress", items: [{ lineType: "labor", description: "Brakes", quantity: 2, unitPrice: 50 }] });
  const nikos = await staff("Nikos", "Mastoras");
  const order = await open();
  const record = (more: Record<string, unknown> = {}) =>
    mutate(service, "repairOrders.upsertJobHours", { repairOrderId: order.id, personnelId: nikos, date: "2026-07-06", hours: 1.5, ...more });
  const history = async (type = "job_hours") =>
    ((await call(service, "activity.list")).entries as any[]).filter((entry) => entry.entityType === type);
  return {
    ...file, vehicle, order, open, nikos, maria: await staff("Maria", "Papadaki"), record, history,
    list: (args: Record<string, unknown> = {}) => call(service, "repairOrders.listJobHours", args) as Promise<any[]>,
    undo: (id: string) => mutate(service, "activity.reverse", { id }),
    readOrder: () => call(service, "repairOrders.getRepairOrder", { id: order.id }),
  };
}

describe("job hours", () => {
  it("are recorded for a person and a day, replayed, listed by order, person and period, edited and deleted", async () => {
    const { service, order, open, vehicle, nikos, maria, record, list } = await garage();
    const args = { repairOrderId: order.id, personnelId: nikos, date: "2026-07-06", hours: 1.5, notes: " Front axle ", clientMutationId: "h1" };
    const first = await call(service, "repairOrders.upsertJobHours", args);
    expect(first).toMatchObject({ id: expect.stringMatching(/^JHR-/), repairOrderId: order.id, vehicleId: vehicle.id, personnelId: nikos, personName: "Nikos Mastoras", date: "2026-07-06", hours: 1.5, notes: "Front axle", version: 1 });
    expect(await call(service, "repairOrders.upsertJobHours", args)).toEqual(first);
    const second = await record({ personnelId: maria, date: "2026-07-07", hours: 0.333 });
    expect(second.hours).toBe(0.33);
    const other = await open();
    const elsewhere = await record({ repairOrderId: other.id, date: "2026-07-08" });

    const ids = async (filter: Record<string, unknown>) => (await list(filter)).map((entry) => entry.id);
    expect(await list({ repairOrderId: order.id })).toEqual([second, first]);
    expect(await ids({})).toEqual([elsewhere.id, second.id, first.id]);
    expect(await ids({ personnelId: nikos })).toEqual([elsewhere.id, first.id]);
    expect(await ids({ from: "2026-07-07", to: "2026-07-07" })).toEqual([second.id]);
    expect(await ids({ to: "2026-07-06" })).toEqual([first.id]);
    // A name in place of an id is a mistake, never everybody's hours.
    expect(await refused(list({ personnelId: "Nikos" }))).toMatchObject({ status: 400 });

    // The save is the whole entry: a note left out is emptied, and it may move to another order.
    const moved = await record({ id: first.id, expectedVersion: first.version, repairOrderId: other.id, hours: 2 });
    expect(moved).toMatchObject({ id: first.id, repairOrderId: other.id, hours: 2, notes: null, version: 2 });
    expect(await refused(record({ id: first.id, expectedVersion: 1 }))).toMatchObject({ code: "VERSION_CONFLICT" });

    await mutate(service, "repairOrders.deleteJobHours", { id: first.id });
    expect(await ids({})).toEqual([elsewhere.id, second.id]);
  });

  it("refuse no time, more than a day, and an order or a person that is not there", async () => {
    const { record, list } = await garage();
    for (const wrong of [{ hours: 0 }, { hours: 24.5 }, { date: "2026-02-30" }]) {
      expect(await refused(record(wrong))).toMatchObject({ code: "VALIDATION_ERROR" });
    }
    expect(await refused(record({ repairOrderId: "ROR-NOPE0000" }))).toMatchObject({ code: "RECORD_NOT_FOUND", message: "Repair order not found" });
    expect(await refused(record({ personnelId: "PER-NOPE0000" }))).toMatchObject({ code: "RECORD_NOT_FOUND", message: "Personnel not found" });
    expect(await list()).toEqual([]);
  });

  it("go on an invoiced order without touching it, and on no cancelled one", async () => {
    const { service, order, readOrder, record, list } = await garage();
    await invoiceSource(service, "invoices.createRepairOrderInvoice", { id: order.id, paymentMethod: "cash" });
    const before = await readOrder();
    const [sale] = await call(service, "customerSales.listCustomerSales");
    await record({ hours: 7 });
    expect(await readOrder()).toEqual(before);
    expect(await call(service, "customerSales.listCustomerSales")).toEqual([sale]);

    const dropped = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: order.vehicleId, status: "cancelled" });
    expect(await refused(record({ repairOrderId: dropped.id }))).toMatchObject({ status: 409, message: "A cancelled repair order takes no hours: reopen it first" });
    expect(await list()).toHaveLength(1);
  });

  it("are no shifts: neither the accountant's hours nor the profit count them", async () => {
    const { service, record } = await garage();
    const period = { from: "2026-07-01", to: "2026-07-31" };
    const profit = await call(service, "reports.getProfit", period);
    await record();
    expect(await call(service, "shifts.listShifts", period)).toEqual([]);
    expect(await call(service, "accountant.getExport", period)).toMatchObject({ shifts: [], hoursRows: [] });
    expect(await call(service, "reports.getProfit", period)).toEqual(profit);
  });
});

describe("job hours in History", () => {
  it("are named by their day and order, and each change is undone", async () => {
    const { service, order, record, list, history, undo } = await garage();
    const created = await record();
    await record({ id: created.id, expectedVersion: created.version, hours: 3 });
    await mutate(service, "repairOrders.deleteJobHours", { id: created.id });
    const [deleted, edited, added] = await history();
    expect([added, edited, deleted].map((entry) => [entry.action, entry.entityLabel, entry.reversible])).toEqual(
      ["create", "update", "delete"].map((action) => [action, `2026-07-06 ${order.id}`, true]),
    );

    expect(await undo(deleted.id)).toEqual({ reversed: true });
    expect(await list()).toEqual([expect.objectContaining({ id: created.id, hours: 3 })]);
    expect(await undo(edited.id)).toEqual({ reversed: true });
    expect(await list()).toEqual([expect.objectContaining({ id: created.id, hours: 1.5 })]);
    expect(await undo(added.id)).toEqual({ reversed: true });
    expect(await list()).toEqual([]);
  });

  it("go with their deleted order and come back with it, and never come back alone", async () => {
    const { service, path, order, record, list, history, undo } = await garage();
    const kept = await record();
    const removed = await record({ hours: 4 });
    await mutate(service, "repairOrders.deleteJobHours", { id: removed.id });
    await mutate(service, "repairOrders.deleteRepairOrder", { id: order.id });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM job_hours WHERE deleted_at IS NULL")).toEqual([{ n: 0 }]);

    const [deletedHours] = await history();
    expect(await refused(undo(deletedHours.id))).toMatchObject({ status: 409, message: "The record this undo needs is missing" });
    expect(await list()).toEqual([]);

    const [deletedOrder] = await history("repair_order");
    expect(await undo(deletedOrder.id)).toEqual({ reversed: true });
    expect((await list()).map((entry) => entry.id)).toEqual([kept.id]);
  });

  it("hold the undo of their order's and their person's creation, and the person's deletion, until they are gone", async () => {
    const { service, order, nikos, record, list, history, undo } = await garage();
    const entry = await record();
    const creation = async (type: string, id: string) => (await history(type)).find((one) => one.entityId === id && one.action === "create").id;
    const held = { reversed: false, reason: "blocked", blockers: [{ label: "Job hours", count: 1 }] };
    expect(await undo(await creation("repair_order", order.id))).toEqual(held);
    expect(await undo(await creation("personnel", nikos))).toEqual(held);
    const deletion = (cascade: boolean) => mutate(service, "personnel.deletePersonnel", { id: nikos, cascade });
    for (const cascade of [false, true]) {
      expect(await refused(deletion(cascade))).toMatchObject({ code: "DELETE_BLOCKED", details: { manual: [{ key: "job_hours", label: "Job hours", count: 1 }] } });
    }
    expect(await list()).toHaveLength(1);

    await mutate(service, "repairOrders.deleteJobHours", { id: entry.id });
    await deletion(false);
    expect(await undo(await creation("repair_order", order.id))).toEqual({ reversed: true });
  });

  it("never come back for a staff member who is gone, whichever undo would bring them", async () => {
    const { service, order, vehicle, nikos, maria, record, list, history, undo } = await garage();
    const dismiss = () => mutate(service, "personnel.deletePersonnel", { id: maria });
    const refusal = { status: 409, message: "This would bring back job hours of Maria Papadaki, who was deleted: undo that deletion first" };
    // Each way hours leave Maria, by the record whose undo gives them back to her.
    const ways: Array<[type: string, leave: (entry: any) => Promise<unknown>]> = [
      ["job_hours", ({ id }) => mutate(service, "repairOrders.deleteJobHours", { id })],
      ["job_hours", ({ id, version }) => record({ id, expectedVersion: version, personnelId: nikos })],
      ["repair_order", () => mutate(service, "repairOrders.deleteRepairOrder", { id: order.id })],
      ["vehicle", () => mutate(service, "vehicles.deleteVehicle", { id: vehicle.id, cascade: true })],
    ];
    for (const [type, leave] of ways) {
      const entry = await record({ personnelId: maria });
      await leave(entry);
      const [left] = await history(type);
      await dismiss();
      const before = await list();
      expect(await refused(undo(left.id))).toMatchObject(refusal);
      expect(await list()).toEqual(before);

      const [dismissal] = await history("personnel");
      expect(await undo(dismissal.id)).toEqual({ reversed: true });
      expect(await undo(left.id)).toEqual({ reversed: true });
      expect(await list()).toEqual([expect.objectContaining({ id: entry.id, personnelId: maria })]);
      await mutate(service, "repairOrders.deleteJobHours", { id: entry.id });
    }

    const [deletion] = await history();
    const added = (await history("personnel")).find((one) => one.entityId === maria && one.action === "create");
    expect(await undo(added.id)).toEqual({ reversed: true });
    expect(await refused(undo(deletion.id))).toMatchObject(refusal);
    expect(await list()).toEqual([]);
  });
});
