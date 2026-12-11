// Story 114: an edit saves on the version the record was opened at, so a save
// from a window that missed another window's change is refused instead of
// silently overwriting it.
import { beforeEach, describe, expect, it, vi } from "vitest";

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
