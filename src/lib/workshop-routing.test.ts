// Vehicle, repair-order and vehicle check-in log writes on the business file:
// the RPC name and arguments, a fresh client mutation id per submit, and the
// vehicle, repair-order, stock and check-in log queries each one invalidates.
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
let mutationIds = 0;

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++mutationIds}`,
    rpcQuery: vi.fn(),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

const VEHICLES = "pageData.getVehiclesPageData";
const VEHICLE_LIST = "vehicles.listVehicles";
const CHECK_IN_LOG = "checkInLog.listEntries";
const STOCK = ["inventory.listInventoryItems", "inventory.getInventoryItem", "inventory.listStockMovements", "pageData.getInventoryPageData"];
const APPOINTMENTS = ["pageData.getAppointmentsPageData", "serviceAppointments.getAvailableSlots", "calendar.listCalendarPageData"];

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));
/** Every query name any write invalidated, in one set. */
const invalidated = () => new Set(invalidateRpcMock.mock.calls.flatMap(([names]) => names as string[]));

/** Runs a write twice: both submits carry their own client mutation id. */
async function twice(write: () => Promise<unknown>) {
  await write();
  await write();
  const [first, second] = calls();
  expect(first.args.clientMutationId).toBe("cmid-1");
  expect(second.args.clientMutationId).toBe("cmid-2");
  expect({ ...second.args, clientMutationId: "cmid-1" }).toEqual(first.args);
  return first;
}

describe("vehicle, repair order and check-in log writes", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ id: "X-1", publicId: "X-1", success: true });
    invalidateRpcMock.mockReset();
  });

  it("save, move the mileage of and delete a vehicle", async () => {
    const { saveVehicle, updateVehicleMileage, deleteVehicle } = await import("./vehicles-storage");

    const save = await twice(() => saveVehicle({ ownership: "customer", customerId: "CUS-1", make: "VW", model: "Golf", licensePlate: "ABX-1234", locationId: "LOC-1" }, { id: "VEH-1" }));
    expect(save).toEqual({
      name: "vehicles.upsertVehicle",
      args: { id: "VEH-1", syncId: "VEH-1", ownership: "customer", customerId: "CUS-1", make: "VW", model: "Golf", licensePlate: "ABX-1234", locationId: "LOC-1", clientMutationId: "cmid-1" },
    });
    expect(invalidated()).toEqual(new Set([VEHICLES, VEHICLE_LIST]));

    rpcMutationMock.mockClear();
    mutationIds = 0;
    expect(await twice(() => updateVehicleMileage("VEH-1", 42000))).toEqual({
      name: "vehicles.updateVehicleMileage",
      args: { id: "VEH-1", mileage: 42000, clientMutationId: "cmid-1" },
    });

    rpcMutationMock.mockClear();
    invalidateRpcMock.mockClear();
    mutationIds = 0;
    expect(await twice(() => deleteVehicle("VEH-1", true))).toEqual({
      name: "vehicles.deleteVehicle",
      args: { id: "VEH-1", cascade: true, clientMutationId: "cmid-1" },
    });
    // A cascade takes the vehicle's open repair orders and upcoming appointments with it.
    expect(invalidated()).toEqual(new Set([VEHICLES, VEHICLE_LIST, ...APPOINTMENTS]));
  });

  it("save a repair order with its lines, refreshing the vehicles page and the check-in log it opens an entry in", async () => {
    const { saveRepairOrder } = await import("./vehicles-storage");
    const save = await twice(() =>
      saveRepairOrder(
        {
          vehicleId: "VEH-1",
          status: "in_progress",
          locationId: "LOC-1",
          items: [{ id: "ROI-1", lineType: "part", inventoryItemId: "ITM-1", quantity: 2, unitPrice: 10, taxGroupId: "vat-13" }],
        },
        { id: "ROR-1" },
      ),
    );
    expect(save).toEqual({
      name: "repairOrders.upsertRepairOrder",
      args: {
        id: "ROR-1",
        syncId: "ROR-1",
        vehicleId: "VEH-1",
        status: "in_progress",
        locationId: "LOC-1",
        items: [{ id: "ROI-1", lineType: "part", inventoryItemId: "ITM-1", quantity: 2, unitPrice: 10, discountAmount: 0, taxGroupId: "vat-13" }],
        clientMutationId: "cmid-1",
      },
    });
    expect(invalidated()).toEqual(new Set([VEHICLES, VEHICLE_LIST, CHECK_IN_LOG]));
  });

  it("change a repair order's status or delete it", async () => {
    const { updateRepairOrderStatus, deleteRepairOrder } = await import("./vehicles-storage");
    expect(await twice(() => updateRepairOrderStatus("ROR-1", "awaiting_parts"))).toEqual({
      name: "repairOrders.updateRepairOrderStatus",
      args: { id: "ROR-1", status: "awaiting_parts", clientMutationId: "cmid-1" },
    });
    rpcMutationMock.mockClear();
    mutationIds = 0;
    expect(await twice(() => deleteRepairOrder("ROR-1"))).toEqual({
      name: "repairOrders.deleteRepairOrder",
      args: { id: "ROR-1", clientMutationId: "cmid-1" },
    });
    expect(invalidated()).toEqual(new Set([VEHICLES, VEHICLE_LIST, CHECK_IN_LOG]));
  });

  it("complete a repair order, refreshing the stock its parts left and the check-in entry it closes", async () => {
    const { completeRepairOrder } = await import("./vehicles-storage");
    expect(await twice(() => completeRepairOrder("ROR-1"))).toEqual({
      name: "repairOrders.completeRepairOrder",
      args: { id: "ROR-1", clientMutationId: "cmid-1" },
    });
    const names = invalidated();
    for (const name of [VEHICLES, CHECK_IN_LOG, ...STOCK]) expect(names).toContain(name);
  });

  it("invoice a repair order, refreshing its documents, the vehicles page and the stock an uncompleted order takes", async () => {
    const { createRepairOrderInvoice } = await import("./invoices-storage");
    expect(await twice(() => createRepairOrderInvoice("ROR-1", { paymentMethod: "card", language: "en" }))).toEqual({
      name: "invoices.createRepairOrderInvoice",
      args: { id: "ROR-1", paymentMethod: "card", language: "en", clientMutationId: "cmid-1" },
    });
    const names = invalidated();
    for (const name of ["invoices.listInvoices", "customerSales.listCustomerSales", VEHICLES, ...STOCK]) expect(names).toContain(name);
  });

  it("convert an appointment to a repair order, refreshing the check-in log too", async () => {
    const { convertAppointmentToRepairOrder } = await import("./vehicles-storage");
    expect(await twice(() => convertAppointmentToRepairOrder("APT-1", { repairOrderPublicId: "ROR-1" }))).toEqual({
      name: "serviceAppointments.convertAppointmentToRepairOrder",
      args: { id: "APT-1", repairOrderId: "ROR-1", syncId: "ROR-1", clientMutationId: "cmid-1" },
    });
    expect(invalidated()).toEqual(new Set([VEHICLES, ...APPOINTMENTS, CHECK_IN_LOG]));
  });

  it("add, close and delete a check-in entry", async () => {
    const { addCheckInEntry, closeCheckInEntry, deleteCheckInEntry } = await import("./vehicles-storage");
    expect(await twice(() => addCheckInEntry({ vehiclePlate: "ZZZ-9999", entryType: "wash", notes: "Walk-in" }))).toEqual({
      name: "checkInLog.addEntry",
      args: { vehiclePlate: "ZZZ-9999", entryType: "wash", notes: "Walk-in", clientMutationId: "cmid-1" },
    });
    rpcMutationMock.mockClear();
    mutationIds = 0;
    expect(await twice(() => closeCheckInEntry("VCI-1"))).toEqual({ name: "checkInLog.closeEntry", args: { id: "VCI-1", clientMutationId: "cmid-1" } });
    rpcMutationMock.mockClear();
    mutationIds = 0;
    expect(await twice(() => deleteCheckInEntry("VCI-1"))).toEqual({ name: "checkInLog.deleteEntry", args: { id: "VCI-1", clientMutationId: "cmid-1" } });
    expect(invalidated()).toEqual(new Set([CHECK_IN_LOG]));
  });

  it("turn the automatic check-in entries on or off", async () => {
    const { setCheckInAutoEntries } = await import("./vehicles-storage");
    expect(await twice(() => setCheckInAutoEntries(false))).toEqual({
      name: "settings.updateCountrySettings",
      args: { vehicleCheckInLog: { autoEntries: false }, clientMutationId: "cmid-1" },
    });
    expect(invalidated()).toEqual(new Set(["settings.getSettings"]));
  });
});
