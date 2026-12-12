import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ReceiveItemsDialog from "./ReceiveItemsDialog";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { queryClient } from "@/lib/query-client";

/** The local service: it reads back the order and keeps every write in `writes`. */
let writes: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "purchaseOrders.getPurchaseOrder") return Response.json(purchaseOrderFixture);
      if (rpc === "settings.getSettings") return Response.json({ currency: "EUR", version: 1 });
      if (rpc.includes(".list")) return Response.json([]);
      writes.push({ rpc, args: JSON.parse(String(init.body)) });
      return Response.json({ receiptId: "RCT-LOCAL111", orderStatus: "received" });
    }),
  );
});
afterEach(() => queryClient.clear());

const purchaseOrderFixture = {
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
} as PurchaseOrder;

describe("ReceiveItemsDialog", () => {
  it("receives every outstanding line and closes once the service has taken it", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSaved = vi.fn();

    render(
      <QueryClientProvider client={queryClient}>
        <ReceiveItemsDialog open order={purchaseOrderFixture} onClose={onClose} onSaved={onSaved} />
      </QueryClientProvider>,
    );

    await screen.findByText("Local Bolt");

    await user.click(screen.getByRole("button", { name: "Receive items" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSaved).toHaveBeenCalled();
    expect(writes).toEqual([
      {
        rpc: "purchaseOrders.receivePurchaseOrder",
        args: expect.objectContaining({
          id: "POR-LOCAL111",
          expectedVersion: 2,
          items: [expect.objectContaining({ orderItemId: "POI-LOCAL111", quantityReceived: 2 })],
        }),
      },
    ]);
  });
});
