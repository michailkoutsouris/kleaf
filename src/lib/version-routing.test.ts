// Story 114: an edit saves on the version the record was opened at, so a save
// from a window that missed another window's change is refused instead of
// silently overwriting it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Booking } from "@/features/accommodation/bookings-storage";
import type { StoreCatalogItem } from "@/features/products-services/catalog-storage";
import type { Personnel } from "@/features/personnel/personnel-storage";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", () => ({
  rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
}));

const EDITS: Array<{ name: string; rpc: string; save: (version: number) => Promise<unknown> }> = [
  {
    name: "a quote",
    rpc: "quotes.upsertQuote",
    save: async (version) => (await import("@/features/quotes/quotes-storage")).saveQuote({ id: "QUO-1", version, items: [] }),
  },
  {
    name: "a location",
    rpc: "locations.upsertLocation",
    save: async (version) => (await import("@/features/locations/locations-storage")).saveLocation({ id: "LOC-1", name: "Shop", version }),
  },
  {
    name: "a price list",
    rpc: "priceLists.upsertPriceList",
    save: async (version) =>
      (await import("@/features/customers/price-lists-storage")).savePriceList({ id: "PRL-1", name: "Trade", adjustmentPercent: 0, pricesIncludeTax: true, items: [], expectedVersion: version }),
  },
  {
    name: "a lead",
    rpc: "crm.upsertLead",
    save: async (version) => (await import("@/features/crm/crm-storage")).saveLead({ id: "LEA-1", title: "Fleet deal", expectedVersion: version }),
  },
  {
    name: "a shift",
    rpc: "shifts.upsertShift",
    save: async (version) =>
      (await import("@/features/personnel/shifts-storage")).saveShift({ id: "SHF-1", personnelId: "PER-1", date: "2026-11-02", startTime: "09:00", endTime: "17:00", breakMinutes: 30, expectedVersion: version }),
  },
  {
    name: "a staff member's time off",
    rpc: "staffAvailability.upsertStaffAvailability",
    save: async (version) =>
      (await import("@/features/appointments/staff-availability-storage")).saveStaffAvailability({ id: "SAV-1", personnelIds: ["PER-1"], everyone: false, kind: "off", startDate: "2026-11-02", endDate: "2026-11-02", allDay: true, expectedVersion: version }),
  },
  {
    name: "a supplier",
    rpc: "suppliers.upsertSupplier",
    save: async (version) => (await import("@/features/suppliers/suppliers-storage")).saveInventorySupplier({ id: "SUP-1", name: "Acme", version }),
  },
  {
    name: "an inventory item",
    rpc: "inventory.upsertInventoryItem",
    save: async (version) => (await import("@/features/inventory/inventory-storage")).saveInventoryItem({ id: "ITM-1", sku: "B-1", name: "Bolt", version }),
  },
  {
    name: "a purchase order",
    rpc: "purchaseOrders.upsertPurchaseOrder",
    save: async (version) => (await import("@/features/purchase-orders/purchase-orders-storage")).savePurchaseOrder({ id: "POR-1", supplierId: "SUP-1", version, items: [] }),
  },
  {
    name: "a purchase order's status",
    rpc: "purchaseOrders.updatePurchaseOrderStatus",
    save: async (version) => (await import("@/features/purchase-orders/purchase-orders-storage")).updatePurchaseOrderStatus({ id: "POR-1", version }, "approved"),
  },
  {
    name: "a bill",
    rpc: "purchaseOrders.upsertPurchaseOrder",
    save: async (version) => (await import("@/features/purchase-orders/purchase-orders-storage")).saveBill({ id: "POR-1", supplierId: "SUP-1", amount: 10, date: "2026-11-02", dueDate: null, version }),
  },
  {
    name: "a bill's payment",
    rpc: "purchaseOrders.recordPayment",
    save: async (version) =>
      (await import("@/features/payments/payments-storage")).recordPayment({ kind: "purchase_order", id: "POR-1" }, version!, { date: "2026-11-02", amount: 10, paymentMethod: "cash", reference: "" }),
  },
  {
    name: "a product's component",
    rpc: "productComponents.upsertProductComponent",
    save: async (version) => (await import("@/features/products-services/catalog-storage")).addProductComponent("PSV-1", { id: "PIC-1", inventoryItemId: "ITM-1", version }),
  },
  {
    name: "a bundle's item",
    rpc: "productBundles.upsertBundleComponent",
    save: async (version) =>
      (await import("@/features/products-services/catalog-storage")).saveBundleComponent("PSV-1", { id: "PBC-1", childProductId: "PSV-2", quantityRequired: 1, expectedVersion: version }),
  },
  {
    name: "a customer",
    rpc: "customers.upsertCustomer",
    save: async (version) =>
      (await import("@/features/customers/customers-storage")).updateCustomer({ id: "CUS-1", version }, { fullName: "Ann", customerType: "individual", notes: "VIP" }),
  },
  {
    name: "a catalog item",
    rpc: "catalog.upsertCatalogItem",
    save: async (version) =>
      (await import("@/features/products-services/catalog-storage")).updateCatalogItem({ id: "PSV-1", customName: "Oil change", itemType: "service", version } as StoreCatalogItem, { isActive: false }),
  },
  {
    name: "a member of staff",
    rpc: "personnel.upsertPersonnel",
    save: async (version) =>
      (await import("@/features/personnel/personnel-storage")).updatePersonnel({ id: "PER-1", firstName: "Ann", lastName: "Lee", version } as Personnel, { notes: "Days" }),
  },
  {
    name: "a booking",
    rpc: "bookings.upsertBooking",
    save: async (version) => (await import("@/features/accommodation/bookings-storage")).updateBooking({ id: "BKG-1", version } as Booking, { guestName: "Ann" }),
  },
  {
    name: "a register closure",
    rpc: "registerClosures.upsertRegisterClosure",
    save: async (version) =>
      (await import("@/features/register-closure/register-closures-storage")).saveRegisterClosure({ id: "RCL-1", date: "2026-11-02", cashSales: 1, cardSales: 1, totalSales: 2, closingCash: 101, version }),
  },
  {
    name: "a customer sale",
    rpc: "customerSales.upsertCustomerSale",
    save: async (version) =>
      (await import("@/features/sales/sales-storage")).updateCustomerSale({ id: "SAL-1", version }, { customerId: null, date: "2026-11-02", paymentMethod: "cash", items: [] }),
  },
  {
    name: "an inventory category",
    rpc: "inventory.upsertInventoryCategory",
    save: async (version) => (await import("@/features/inventory/inventory-storage")).saveInventoryCategory({ id: "CTG-1", name: "Oils", version }),
  },
  {
    name: "a vehicle",
    rpc: "vehicles.upsertVehicle",
    save: async (version) => (await import("@/features/vehicles/vehicles-storage")).saveVehicle({ ownership: "customer", licensePlate: "AB-1" } as Parameters<typeof import("@/features/vehicles/vehicles-storage").saveVehicle>[0], { publicId: "VEH-1", version }),
  },
  {
    name: "a repair order's status",
    rpc: "repairOrders.updateRepairOrderStatus",
    save: async (version) => (await import("@/features/vehicles/vehicles-storage")).updateRepairOrderStatus({ publicId: "ROR-1", version }, "in_progress"),
  },
  {
    name: "a rental's status",
    rpc: "rentalAgreements.updateRentalAgreementStatus",
    save: async (version) => (await import("@/features/vehicles/vehicles-storage")).updateRentalAgreementStatus({ publicId: "RNT-1", version }, "active"),
  },
  {
    name: "a listing's status",
    rpc: "vehicleSalesListings.updateVehicleSalesListingStatus",
    save: async (version) => (await import("@/features/vehicles/vehicles-storage")).updateVehicleSalesListingStatus({ publicId: "VSL-1", version }, "reserved"),
  },
  // A status change or other action names its record by id alone: the version is what tells the service
  // which state the person acted on.
  {
    name: "a purchase order's approval",
    rpc: "purchaseOrders.approvePurchaseOrder",
    save: async (version) => (await import("@/features/purchase-orders/purchase-orders-storage")).approvePurchaseOrder("POR-1", version),
  },
  {
    name: "a purchase order's receipt",
    rpc: "purchaseOrders.receivePurchaseOrder",
    save: async (version) =>
      (await import("@/features/purchase-orders/purchase-orders-storage")).receivePurchaseOrder("POR-1", version, [{ orderItemId: "POI-1", quantityReceived: 1 }]),
  },
  {
    name: "a recurring expense",
    rpc: "recurringExpenses.upsertRecurringExpense",
    save: async (version) =>
      (await import("@/features/purchase-orders/purchase-orders-storage")).saveRecurringExpense({ id: "REX-1", expectedVersion: version, name: "Rent", amount: 500, recurrence: { frequency: "monthly", interval: 1 }, nextDueDate: "2026-12-01" }),
  },
  {
    name: "a recurring expense's bill",
    rpc: "recurringExpenses.generateRecurringExpenseBill",
    save: async (version) => (await import("@/features/purchase-orders/purchase-orders-storage")).generateRecurringExpenseBill("REX-1", version),
  },
  {
    name: "a recurring sale",
    rpc: "recurringSales.upsertRecurringSale",
    save: async (version) =>
      (await import("@/features/sales/sales-storage")).saveRecurringSale({ id: "RSL-1", expectedVersion: version, customerId: "CUS-1", items: [], paymentMethod: "cash", nextDueDate: "2026-12-01" }),
  },
  {
    name: "a recurring sale's next sale",
    rpc: "recurringSales.generateSale",
    save: async (version) => (await import("@/features/sales/sales-storage")).createNextSale({ id: "RSL-1", version }),
  },
  {
    name: "a lead's stage",
    rpc: "crm.updateLeadStage",
    save: async (version) => (await import("@/features/crm/crm-storage")).updateLeadStage("LEA-1", version, "contacted"),
  },
  {
    name: "a lead's activity",
    rpc: "crm.addActivity",
    save: async (version) => (await import("@/features/crm/crm-storage")).addLeadActivity("LEA-1", version, "note", "Called", 1),
  },
  {
    name: "a won lead",
    rpc: "crm.convertLead",
    save: async (version) => (await import("@/features/crm/crm-storage")).convertLead("LEA-1", version),
  },
  {
    name: "an appointment's status",
    rpc: "serviceAppointments.updateServiceAppointmentStatus",
    save: async (version) => (await import("@/features/appointments/appointments-storage")).updateServiceAppointmentStatus("APT-1", version, "confirmed"),
  },
  {
    name: "an appointment turned into a repair order",
    rpc: "serviceAppointments.convertAppointmentToRepairOrder",
    save: async (version) => (await import("@/features/appointments/appointments-storage")).convertAppointmentToRepairOrder("APT-1", version),
  },
  {
    name: "an invoice's issue",
    rpc: "invoices.issueInvoice",
    save: async (version) => (await import("@/features/invoicing/invoices-storage")).issueInvoice("INV-1", version),
  },
  {
    name: "a delivery note's status",
    rpc: "invoices.updateDeliveryStatus",
    save: async (version) => (await import("@/features/invoicing/invoices-storage")).updateDeliveryStatus("INV-1", version, "in_transit"),
  },
  {
    name: "an invoice's language",
    rpc: "invoices.updateInvoiceLanguage",
    save: async (version) => (await import("@/features/invoicing/invoices-storage")).updateInvoiceLanguage("INV-1", version, "el"),
  },
  {
    name: "a quote's status",
    rpc: "quotes.updateQuoteStatus",
    save: async (version) => (await import("@/features/quotes/quotes-storage")).updateQuoteStatus("QUO-1", version, "sent"),
  },
  {
    name: "a quote turned into a sale",
    rpc: "quotes.convertToSale",
    save: async (version) => (await import("@/features/quotes/quotes-storage")).convertQuoteToSale("QUO-1", version),
  },
  {
    name: "a repair order's completion",
    rpc: "repairOrders.completeRepairOrder",
    save: async (version) => (await import("@/features/vehicles/vehicles-storage")).completeRepairOrder("ROR-1", version),
  },
  {
    name: "a check-in entry's close",
    rpc: "checkInLog.closeEntry",
    save: async (version) => (await import("@/features/vehicles/vehicles-storage")).closeCheckInEntry("VCI-1", version),
  },
  {
    name: "a customer's avatar",
    rpc: "customers.updateCustomerAvatar",
    save: async (version) => (await import("@/features/customers/customers-storage")).updateCustomerAvatar("CUS-1", version, null),
  },
  {
    name: "a supplier's avatar",
    rpc: "suppliers.updateSupplierAvatar",
    save: async (version) => (await import("@/features/suppliers/suppliers-storage")).updateInventorySupplierAvatar("SUP-1", version, null),
  },
  {
    name: "a saved report",
    rpc: "reports.saveReport",
    save: async (version) =>
      (await import("@/features/reports/reports-storage")).saveReport({ id: "RPT-1", expectedVersion: version, name: "Spend", config: {} as never }),
  },
  {
    name: "a calendar event",
    rpc: "calendar.upsertCalendarEvent",
    save: async (version) =>
      (await import("@/features/calendar/calendar-storage")).saveCalendarEvent({ id: "CAL-1", expectedVersion: version, title: "Visit", startAt: "2026-12-01T09:00", allDay: false }),
  },
  {
    // A settings section is saved at the settings version the window shows (its cached read).
    name: "a settings section",
    rpc: "settings.updateProcurementSettings",
    save: async (version) => {
      rpcQueryMock.mockResolvedValue({ version });
      return (await import("@/features/settings/settings-storage")).saveProcurementSettings({ poApprovalThreshold: 50 });
    },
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
