import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const upsertRpcPageRowMock = vi.hoisted(() => vi.fn());
const removeRpcPageRowMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  class RpcAuthUnavailableError extends Error {
    sessionExpired: boolean;
    constructor(message = "Authentication is unavailable", sessionExpired = false) {
      super(message);
      this.sessionExpired = sessionExpired;
    }
  }
  return {
    rpcApi: api,
    isRpcConfigured: true,
    RpcAuthUnavailableError,
    createClientMutationId: () => "cmid-test",
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: (...args: unknown[]) => upsertRpcPageRowMock(...args),
  removeRpcPageRow: (...args: unknown[]) => removeRpcPageRowMock(...args),
}));

const VEHICLES_QUERIES = ["pageData.getVehiclesPageData", "vehicles.listVehicles"];
const APPOINTMENTS_QUERIES = [
  "pageData.getVehiclesPageData",
  "pageData.getAppointmentsPageData",
  "serviceAppointments.getAvailableSlots",
  "calendar.listCalendarPageData",
];

describe("vehicles server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcPageRowMock.mockReset();
    removeRpcPageRowMock.mockReset();
  });

  it("creates vehicles with a client VEH id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "VEH-1", publicId: "VEH-1" });
    const { saveVehicle } = await import("./vehicles-storage");

    const saved = await saveVehicle({
      ownership: "customer",
      make: "Toyota",
      model: "Corolla",
    });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("vehicles.upsertVehicle");
    expect(String(args.id)).toMatch(/^VEH-/);
    expect(args.clientMutationId).toBe("cmid-test");
    expect(saved.id).toBe("VEH-1");
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getVehiclesPageData",
      "vehicles",
      expect.objectContaining({ id: "VEH-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(VEHICLES_QUERIES);
  });

  it("deletes vehicles with id, cascade flag and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteVehicle } = await import("./vehicles-storage");

    await deleteVehicle("VEH-1", true);
    expect(rpcMutationMock.mock.calls[0][0]).toBe("vehicles.deleteVehicle");
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "VEH-1",
      cascade: true,
      clientMutationId: "cmid-test",
    });
    expect(removeRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getVehiclesPageData",
      "vehicles",
      "VEH-1",
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith([...VEHICLES_QUERIES, ...APPOINTMENTS_QUERIES.slice(1)]);
  });

  it("updates vehicle mileage with a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "VEH-1", publicId: "VEH-1" });
    const { updateVehicleMileage } = await import("./vehicles-storage");

    await updateVehicleMileage("VEH-1", 42000);
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "vehicles.updateVehicleMileage",
    );
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "VEH-1",
      mileage: 42000,
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(VEHICLES_QUERIES);
  });

  it("creates repair orders with a client ROR id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "ROR-1", publicId: "ROR-1" });
    const { saveRepairOrder } = await import("./vehicles-storage");

    await saveRepairOrder({
      vehicleId: "VEH-1",
      status: "draft",
      items: [],
    });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("repairOrders.upsertRepairOrder");
    expect(String(args.id)).toMatch(/^ROR-/);
    expect(args.vehicleId).toBe("VEH-1");
    expect(args.clientMutationId).toBe("cmid-test");
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getVehiclesPageData",
      "repairOrders",
      expect.objectContaining({ id: "ROR-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith([...VEHICLES_QUERIES, "checkInLog.listEntries"]);
  });

  it("updates repair order status via the status mutation", async () => {
    rpcMutationMock.mockResolvedValue({ id: "ROR-1", publicId: "ROR-1" });
    const { updateRepairOrderStatus } = await import("./vehicles-storage");

    await updateRepairOrderStatus("ROR-1", "in_progress");
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "repairOrders.updateRepairOrderStatus",
    );
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "ROR-1",
      status: "in_progress",
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith([...VEHICLES_QUERIES, "checkInLog.listEntries"]);
  });

  it("creates service appointments with a client APT id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "APT-1", publicId: "APT-1" });
    const { saveServiceAppointment } = await import("./vehicles-storage");

    await saveServiceAppointment({
      vehicleId: "VEH-1",
      scheduledStart: "2026-07-02T09:00:00.000Z",
      status: "scheduled",
      appointmentType: "service",
    });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("serviceAppointments.upsertServiceAppointment");
    expect(String(args.id)).toMatch(/^APT-/);
    expect(args.clientMutationId).toBe("cmid-test");
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getVehiclesPageData",
      "appointments",
      expect.objectContaining({ id: "APT-1" }),
    );
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getAppointmentsPageData",
      "appointments",
      expect.objectContaining({ id: "APT-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(APPOINTMENTS_QUERIES);
  });

  it("updates sales listing status via the status mutation", async () => {
    rpcMutationMock.mockResolvedValue({ id: "VSL-1", publicId: "VSL-1" });
    const { updateVehicleSalesListingStatus } = await import(
      "./vehicles-storage"
    );

    await updateVehicleSalesListingStatus("VSL-1", "available");
    expect(rpcMutationMock.mock.calls[0][0]).toBe(
      "vehicleSalesListings.updateVehicleSalesListingStatus",
    );
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "VSL-1",
      listingStatus: "available",
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(VEHICLES_QUERIES);
  });

  it("creates rental agreements with a client RNT id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "RNT-1", publicId: "RNT-1" });
    const { saveRentalAgreement } = await import("./vehicles-storage");

    await saveRentalAgreement({
      vehicleId: "VEH-1",
      customerId: "CUS-1",
      pickupAt: "2026-07-02",
      expectedReturnAt: "2026-07-05",
      dailyRate: 40,
      paymentStatus: "unpaid",
      agreementStatus: "reserved",
    });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("rentalAgreements.upsertRentalAgreement");
    expect(String(args.id)).toMatch(/^RNT-/);
    expect(args.vehicleId).toBe("VEH-1");
    expect(args.customerId).toBe("CUS-1");
    expect(args.clientMutationId).toBe("cmid-test");
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getVehiclesPageData",
      "rentals",
      expect.objectContaining({ id: "RNT-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(VEHICLES_QUERIES);
  });
});
