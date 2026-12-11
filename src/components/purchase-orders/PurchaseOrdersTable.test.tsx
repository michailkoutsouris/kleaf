import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PurchaseOrdersTable from "@/components/purchase-orders/PurchaseOrdersTable";
import { setLanguage } from "@/lib/i18n";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import type { PurchaseOrder } from "@/lib/purchase-orders-storage";

const useRpcQueryMock = vi.fn();

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/components/purchase-orders/PurchaseOrderDetailDialog", () => ({
  PurchaseOrderDetailDialog: () => null,
}));

vi.mock("@/components/purchase-orders/PurchaseOrderActionsMenu", () => ({
  PurchaseOrderActionsMenu: () => null,
}));

const SUPPLIER: InventorySupplier = {
  id: "SUP-AAAABBBB",
  name: "Aegean Parts",
  supplierType: "wholesaler",
  paymentTerms: "net_30",
  paymentMethod: "bank_transfer",
  currency: "EUR",
};

const ORDER: PurchaseOrder = {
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
};

const FULL_ORDER: PurchaseOrder = {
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
};

describe("PurchaseOrdersTable expandable order items", () => {
  beforeEach(() => {
    setLanguage("en");
    useRpcQueryMock.mockReset();
    useRpcQueryMock.mockImplementation((_ref, args: { id?: string }) =>
      args?.id
        ? { data: FULL_ORDER, isPending: false, isError: false }
        : { data: {}, isPending: false, isError: false },
    );
  });

  it("loads and reveals ordered, received, and remaining stock quantities", async () => {
    const user = userEvent.setup();

    render(
      <PurchaseOrdersTable
        orders={[ORDER]}
        suppliers={[SUPPLIER]}
        onEdit={vi.fn()}
        onReceive={vi.fn()}
      />,
    );

    const expandButton = screen.getByRole("button", { name: "Show details" });
    expect(expandButton.closest("td")).not.toHaveAttribute("data-dt-pinned");

    await user.click(expandButton);

    expect(
      screen.getByText("Order items", { selector: "p" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Product" })).toHaveClass(
      "kleaf-dt-head",
      "normal-case",
    );
    expect(screen.getByText("Cabin air filter")).toBeInTheDocument();
    expect(screen.getByText("FLT-001")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "6" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "2" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "4" })).toBeInTheDocument();
  });
});
