// Story 114: an edit saves on the version the record was opened at, so a save
// from a window that missed another window's change is refused instead of
// silently overwriting it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Booking } from "./bookings-storage";
import type { StoreCatalogItem } from "./catalog-storage";
import type { Customer } from "./customers-storage";
import type { Personnel } from "./personnel-storage";

const rpcMutationMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", () => ({
  createClientMutationId: () => "cmid-test",
  rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  rpcQuery: vi.fn(),
}));

const EDITS: Array<{ name: string; rpc: string; save: (version: number) => Promise<unknown> }> = [
  {
    name: "a quote",
    rpc: "quotes.upsertQuote",
    save: async (version) => (await import("./quotes-storage")).saveQuote({ id: "QUO-1", version, items: [] }),
  },
  {
    name: "a location",
    rpc: "locations.upsertLocation",
    save: async (version) => (await import("./locations-storage")).saveLocation({ id: "LOC-1", name: "Shop", version }),
  },
  {
    name: "a price list",
    rpc: "priceLists.upsertPriceList",
    save: async (version) =>
      (await import("./price-lists-storage")).savePriceList({ id: "PRL-1", name: "Trade", adjustmentPercent: 0, pricesIncludeTax: true, items: [], version }),
  },
  {
    name: "a lead",
    rpc: "crm.upsertLead",
    save: async (version) => (await import("./crm-storage")).saveLead({ id: "LEA-1", title: "Fleet deal", version }),
  },
  {
    name: "a shift",
    rpc: "shifts.upsertShift",
    save: async (version) =>
      (await import("./shifts-storage")).saveShift({ id: "SHF-1", personnelId: "PER-1", date: "2026-11-02", startTime: "09:00", endTime: "17:00", breakMinutes: 30, version }),
  },
  {
    name: "a supplier",
    rpc: "inventory.upsertInventorySupplier",
    save: async (version) => (await import("./suppliers-storage")).saveInventorySupplier({ id: "SUP-1", name: "Acme", version }),
  },
  {
    name: "an inventory item",
    rpc: "inventory.upsertInventoryItem",
    save: async (version) => (await import("./inventory-storage")).saveInventoryItem({ id: "ITM-1", sku: "B-1", name: "Bolt", version }),
  },
  {
    name: "a purchase order",
    rpc: "purchaseOrders.upsertPurchaseOrder",
    save: async (version) => (await import("./purchase-orders-storage")).savePurchaseOrder({ id: "POR-1", supplierId: "SUP-1", version, items: [] }),
  },
  {
    name: "a purchase order's status",
    rpc: "purchaseOrders.updatePurchaseOrderStatus",
    save: async (version) => (await import("./purchase-orders-storage")).savePurchaseOrder({ id: "POR-1", status: "approved", version, items: [] }),
  },
  {
    name: "a bill",
    rpc: "purchaseOrders.upsertPurchaseOrder",
    save: async (version) => (await import("./purchase-orders-storage")).saveBill({ id: "POR-1", supplierId: "SUP-1", amount: 10, date: "2026-11-02", version }),
  },
  {
    name: "a customer",
    rpc: "customers.upsertCustomer",
    save: async (version) =>
      (await import("./customers-storage")).updateCustomer({ id: "CUS-1", fullName: "Ann", version } as Customer, { notes: "VIP" }),
  },
  {
    name: "a catalog item",
    rpc: "catalog.upsertCatalogItem",
    save: async (version) =>
      (await import("./catalog-storage")).updateCatalogItem({ id: "PSV-1", customName: "Oil change", itemType: "service", version } as StoreCatalogItem, { isActive: false }),
  },
  {
    name: "a member of staff",
    rpc: "personnel.upsertPersonnel",
    save: async (version) =>
      (await import("./personnel-storage")).updatePersonnel({ id: "PER-1", firstName: "Ann", lastName: "Lee", version } as Personnel, { notes: "Days" }),
  },
  {
    name: "a booking",
    rpc: "bookings.upsertBooking",
    save: async (version) => (await import("./bookings-storage")).updateBooking({ id: "BKG-1", version } as Booking, { guestName: "Ann" }),
  },
  {
    name: "a register closure",
    rpc: "registerClosures.upsertRegisterClosure",
    save: async (version) =>
      (await import("./sales-storage")).saveRegisterClosure({ id: "RCL-1", date: "2026-11-02", cashSales: 1, cardSales: 1, totalSales: 2, closingCash: 101, version }),
  },
  {
    name: "a customer sale",
    rpc: "customerSales.upsertCustomerSale",
    save: async (version) =>
      (await import("./sales-storage")).updateCustomerSale({ id: "SAL-1", version }, { customerId: null, date: "2026-11-02", paymentMethod: "cash", items: [] }),
  },
  {
    name: "an inventory category",
    rpc: "inventory.upsertInventoryCategory",
    save: async (version) => (await import("./inventory-storage")).saveInventoryCategory({ id: "CTG-1", name: "Oils", version }),
  },
  {
    name: "a vehicle",
    rpc: "vehicles.upsertVehicle",
    save: async (version) => (await import("./vehicles-storage")).saveVehicle({ ownership: "customer", licensePlate: "AB-1" } as Parameters<typeof import("./vehicles-storage").saveVehicle>[0], { publicId: "VEH-1", version }),
  },
  {
    name: "a repair order's status",
    rpc: "repairOrders.updateRepairOrderStatus",
    save: async (version) => (await import("./vehicles-storage")).updateRepairOrderStatus({ publicId: "ROR-1", version }, "in_progress"),
  },
  {
    name: "a rental's status",
    rpc: "rentalAgreements.updateRentalAgreementStatus",
    save: async (version) => (await import("./vehicles-storage")).updateRentalAgreementStatus({ publicId: "RNT-1", version }, "active"),
  },
  {
    name: "a listing's status",
    rpc: "vehicleSalesListings.updateVehicleSalesListingStatus",
    save: async (version) => (await import("./vehicles-storage")).updateVehicleSalesListingStatus({ publicId: "VSL-1", version }, "reserved"),
  },
];

describe.each(EDITS)("saving an edit of $name", ({ rpc, save }) => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue({ id: "X-1", version: 4 });
  });

  it("sends the version it was opened at as the expected version", async () => {
    await save(3);

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe(rpc);
    expect(args.expectedVersion).toBe(3);
  });
});
