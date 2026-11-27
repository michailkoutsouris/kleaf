// Rental agreement and vehicle sales listing writes on the business file, and
// their invoices: the RPC name and arguments, a fresh client mutation id per
// submit, and the rental, listing, vehicle and invoice queries each one
// invalidates.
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

const VEHICLES = ["pageData.getVehiclesPageData", "vehicles.listVehicles"];
const LISTINGS = "vehicleSalesListings.listVehicleSalesListings";
const RENTALS = "rentalAgreements.listRentalAgreements";
const CALENDAR = "calendar.listCalendarPageData";
const CHECK_IN_LOG = "checkInLog.listEntries";
const INVOICES = ["invoices.listInvoices", "customerSales.listCustomerSales", "pageData.getReportsPageData", "receivables.getAging"];

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));
/** Every query name the writes invalidated, in one set. */
const invalidated = () => new Set(invalidateRpcMock.mock.calls.flatMap(([names]) => names as string[]));

/** Runs a write twice: both submits carry their own client mutation id. */
async function twice(write: () => Promise<unknown>) {
  rpcMutationMock.mockClear();
  mutationIds = 0;
  await write();
  await write();
  const [first, second] = calls();
  expect(first.args.clientMutationId).toBe("cmid-1");
  expect(second.args.clientMutationId).toBe("cmid-2");
  expect({ ...second.args, clientMutationId: "cmid-1" }).toEqual(first.args);
  return first;
}

describe("vehicle sales listing and rental agreement writes", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({ id: "X-1", publicId: "X-1", success: true });
    invalidateRpcMock.mockReset();
  });

  it("save, change the status of and delete a sales listing", async () => {
    const { saveVehicleSalesListing, updateVehicleSalesListingStatus, deleteVehicleSalesListing } = await import("./vehicles-storage");

    expect(
      await twice(() => saveVehicleSalesListing({ vehicleId: "VEH-1", listingStatus: "available", askingPrice: 15000, taxGroupId: "vat-24" }, { id: "VSL-1" })),
    ).toEqual({
      name: "vehicleSalesListings.upsertVehicleSalesListing",
      args: { id: "VSL-1", syncId: "VSL-1", vehicleId: "VEH-1", listingStatus: "available", askingPrice: 15000, taxGroupId: "vat-24", clientMutationId: "cmid-1" },
    });
    expect(await twice(() => updateVehicleSalesListingStatus("VSL-1", "reserved"))).toEqual({
      name: "vehicleSalesListings.updateVehicleSalesListingStatus",
      args: { id: "VSL-1", listingStatus: "reserved", clientMutationId: "cmid-1" },
    });
    expect(await twice(() => deleteVehicleSalesListing("VSL-1"))).toEqual({
      name: "vehicleSalesListings.deleteVehicleSalesListing",
      args: { id: "VSL-1", clientMutationId: "cmid-1" },
    });
    expect(invalidated()).toEqual(new Set([...VEHICLES, LISTINGS, RENTALS, CALENDAR]));
  });

  it("save, change the status of and delete a rental, refreshing the check-in log a new rental opens an entry in", async () => {
    const { saveRentalAgreement, updateRentalAgreementStatus, deleteRentalAgreement } = await import("./vehicles-storage");

    const rental = {
      vehicleId: "VEH-1",
      customerId: "CUS-1",
      pickupAt: "2026-07-02",
      expectedReturnAt: "2026-07-05",
      dailyRate: 40,
      taxGroupId: "vat-13",
      paymentStatus: "unpaid" as const,
      agreementStatus: "reserved" as const,
    };
    expect(await twice(() => saveRentalAgreement(rental, { id: "RNT-1" }))).toEqual({
      name: "rentalAgreements.upsertRentalAgreement",
      args: { id: "RNT-1", syncId: "RNT-1", ...rental, clientMutationId: "cmid-1" },
    });
    expect(await twice(() => updateRentalAgreementStatus("RNT-1", "active"))).toEqual({
      name: "rentalAgreements.updateRentalAgreementStatus",
      args: { id: "RNT-1", agreementStatus: "active", clientMutationId: "cmid-1" },
    });
    expect(await twice(() => deleteRentalAgreement("RNT-1"))).toEqual({
      name: "rentalAgreements.deleteRentalAgreement",
      args: { id: "RNT-1", clientMutationId: "cmid-1" },
    });
    expect(invalidated()).toEqual(new Set([...VEHICLES, LISTINGS, RENTALS, CALENDAR, CHECK_IN_LOG]));
  });

  it("invoice a sold vehicle, refreshing its documents, the sale it records and the listing, vehicle and rental views", async () => {
    const { createVehicleSaleInvoice } = await import("./invoices-storage");
    expect(
      await twice(() =>
        createVehicleSaleInvoice("VSL-1", { soldToCustomerId: "CUS-1", soldPrice: 14000, soldAt: "2026-06-10", paymentMethod: "transfer", taxGroupId: "vat-24", language: "en" }),
      ),
    ).toEqual({
      name: "invoices.createVehicleSaleInvoice",
      args: { id: "VSL-1", soldToCustomerId: "CUS-1", soldPrice: 14000, soldAt: "2026-06-10", paymentMethod: "transfer", taxGroupId: "vat-24", language: "en", clientMutationId: "cmid-1" },
    });
    const names = invalidated();
    for (const name of [...INVOICES, ...VEHICLES, LISTINGS, RENTALS, CALENDAR]) expect(names).toContain(name);
  });

  it("invoice a rental, refreshing its documents, the sale it records, the rental, vehicle and listing views and the check-in entry it closes", async () => {
    const { createVehicleRentalInvoice } = await import("./invoices-storage");
    expect(
      await twice(() => createVehicleRentalInvoice("RNT-1", { actualReturnAt: "2026-07-05T10:00", returnMileage: 9000, finalAmount: 120, paymentMethod: "card" })),
    ).toEqual({
      name: "invoices.createVehicleRentalInvoice",
      args: { id: "RNT-1", actualReturnAt: "2026-07-05T10:00", returnMileage: 9000, finalAmount: 120, paymentMethod: "card", clientMutationId: "cmid-1" },
    });
    const names = invalidated();
    for (const name of [...INVOICES, ...VEHICLES, LISTINGS, RENTALS, CALENDAR, CHECK_IN_LOG]) expect(names).toContain(name);
  });
});
