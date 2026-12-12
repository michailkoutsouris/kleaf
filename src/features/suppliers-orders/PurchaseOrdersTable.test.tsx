import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PurchaseOrdersTable from "./PurchaseOrdersTable";
import type { InventorySupplier } from "./suppliers-storage";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { queryClient } from "@/lib/query-client";

/** The local service: an order reads back with its lines; nothing else is saved. */
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(url.endsWith("/purchaseOrders.getPurchaseOrder") ? FULL_ORDER : url.endsWith("/settings.getSettings") ? { currency: "EUR", version: 1 } : null),
    ),
  );
});
afterEach(() => queryClient.clear());

const SUPPLIER = {
  id: "SUP-AAAABBBB",
  version: 1,
  name: "Aegean Parts",
  supplierType: "wholesaler",
  paymentTerms: "net_30",
  paymentMethod: "bank_transfer",
  currency: "EUR",
} as InventorySupplier;

const ORDER = {
  id: "POR-AAAABBBB",
  kind: "order",
  supplierId: SUPPLIER.id,
  supplierName: SUPPLIER.name,
  status: "ordered",
  orderDate: "2026-07-20",
  subtotal: 72,
  taxAmount: 17.28,
  total: 89.28,
  currency: "EUR",
  paymentStatus: "unpaid",
  itemCount: 1,
} as PurchaseOrder;

const FULL_ORDER = {
  ...ORDER,
  items: [
    {
      id: "POI-AAAABBBB",
      itemId: "ITM-AAAABBBB",
      sku: "FLT-001",
      itemName: "Cabin air filter",
      quantityOrdered: 6,
      quantityReceived: 2,
      unitPrice: 12,
      lineTotal: 72,
    },
  ],
} as PurchaseOrder;

describe("PurchaseOrdersTable expandable order items", () => {
  it("loads and reveals ordered, received, and remaining stock quantities", async () => {
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={queryClient}>
        <PurchaseOrdersTable orders={[ORDER]} suppliers={[SUPPLIER]} onEdit={vi.fn()} onReceive={vi.fn()} />
      </QueryClientProvider>,
    );

    const expandButton = screen.getByRole("button", { name: "Show details" });
    expect(expandButton.closest("td")).not.toHaveAttribute("data-dt-pinned");

    await user.click(expandButton);

    expect(await screen.findByText("Cabin air filter")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Product" })).toBeInTheDocument();
    expect(screen.getByText("FLT-001")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "6" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "2" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "4" })).toBeInTheDocument();
  });
});
