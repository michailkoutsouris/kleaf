import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import ReceiveItemsDialog from "@/components/purchase-orders/ReceiveItemsDialog";
import type { PurchaseOrder } from "@/lib/purchase-orders-storage";

const { toast, getPurchaseOrder, receivePurchaseOrder } = vi.hoisted(() => ({
  toast: vi.fn(),
  getPurchaseOrder: vi.fn(),
  receivePurchaseOrder: vi.fn(),
}));

// The dialog reads the order through useRpcQuery; this test answers it directly.
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (_name: string, args: unknown) => ({ data: getPurchaseOrder(args) }),
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

vi.mock("@/lib/purchase-orders-storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/purchase-orders-storage")>("@/lib/purchase-orders-storage");
  return {
    ...actual,
    receivePurchaseOrder,
  };
});

const purchaseOrderFixture: PurchaseOrder = {
  id: "POR-LOCAL111",
  kind: "order",
  supplierId: "SUP-LOCAL111",
  supplierName: "Local Supplier",
  status: "approved",
  orderDate: "2026-05-06",
  expectedDate: "2026-05-07",
  subtotal: 20,
  taxAmount: 0,
  discountAmount: 0,
  shippingCost: 0,
  total: 20,
  currency: "EUR",
  paymentStatus: "unpaid",
  createdAt: "2026-05-06T00:00:00.000Z",
  version: 2,
  items: [
    {
      id: "POI-LOCAL111",
      itemId: "ITM-LOCAL111",
      itemName: "Local Bolt",
      sku: "LB-1",
      quantityOrdered: 2,
      quantityReceived: 0,
      unitPrice: 10,
      discountPercent: 0,
      lineTotal: 20,
    },
  ],
};

describe("ReceiveItemsDialog", () => {
  it("closes after the local receive promise resolves", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSaved = vi.fn();

    getPurchaseOrder.mockReturnValue(purchaseOrderFixture);
    receivePurchaseOrder.mockResolvedValue({
      receiptId: "RCT-LOCAL111",
      orderStatus: "received",
    });

    render(
      <ReceiveItemsDialog
        open
        order={purchaseOrderFixture}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    await screen.findByText("Local Bolt");

    await user.click(screen.getByRole("button", { name: "Receive items" }));

    await waitFor(() => {
      expect(receivePurchaseOrder).toHaveBeenCalledWith(
        "POR-LOCAL111",
        2,
        [
          expect.objectContaining({
            orderItemId: "POI-LOCAL111",
            quantityReceived: 2,
          }),
        ],
        undefined,
      );
      expect(onSaved).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });
});
