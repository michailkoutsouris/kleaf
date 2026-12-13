import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ReceiveItemsDialog from "./ReceiveItemsDialog";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import { toast } from "@/lib/toast";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

/** The local service: it reads back the order and takes the receipt. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({
    "purchaseOrders.getPurchaseOrder": () => purchaseOrderFixture,
    "purchaseOrders.receivePurchaseOrder": { receiptId: "RCT-LOCAL111", orderStatus: "received" },
  });
});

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
  createdAt: Date.parse("2026-05-06T00:00:00.000Z"),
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

    renderInApp(<ReceiveItemsDialog open order={purchaseOrderFixture} onClose={onClose} onSaved={onSaved} />, { business: { currency: "EUR" } });

    await screen.findByText("Local Bolt");

    await user.click(screen.getByRole("button", { name: "Receive items" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSaved).toHaveBeenCalled();
    expect(service.sent("purchaseOrders.receivePurchaseOrder")).toEqual([
      expect.objectContaining({
        id: "POR-LOCAL111",
        expectedVersion: 2,
        items: [expect.objectContaining({ orderItemId: "POI-LOCAL111", quantityReceived: 2 })],
      }),
    ]);
    // The shared record wording, its completed variant: the order is received in full.
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Completed", description: "Purchase order: POR-LOCAL111" }));
  });

  it("receives a lot-tracked line's lots with their expiry dates", async () => {
    const user = userEvent.setup();
    const tracked = { ...purchaseOrderFixture, items: [{ ...purchaseOrderFixture.items![0], trackingMode: "lot" }] } as PurchaseOrder;
    service.answer({ "purchaseOrders.getPurchaseOrder": () => tracked });
    renderInApp(<ReceiveItemsDialog open order={tracked} onClose={vi.fn()} onSaved={vi.fn()} />, { business: { currency: "EUR" } });

    await user.click(await screen.findByRole("button", { name: "Add lot" }));
    await user.type(screen.getByRole("textbox", { name: "Lot number" }), "LOT-7");
    await user.click(screen.getByRole("button", { name: /Expiry date/ }));
    await user.click(screen.getByRole("button", { name: "Today" }));
    await user.click(screen.getByRole("button", { name: "Receive items" }));

    await waitFor(() =>
      expect(service.sent("purchaseOrders.receivePurchaseOrder")).toEqual([
        expect.objectContaining({
          items: [expect.objectContaining({ lots: [{ lotNumber: "LOT-7", quantity: 2, expiryDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }] })],
        }),
      ]),
    );
  });

  it("receives a serial-tracked line's serials typed one per line", async () => {
    const user = userEvent.setup();
    const tracked = { ...purchaseOrderFixture, items: [{ ...purchaseOrderFixture.items![0], trackingMode: "serial" }] } as PurchaseOrder;
    service.answer({ "purchaseOrders.getPurchaseOrder": () => tracked });
    renderInApp(<ReceiveItemsDialog open order={tracked} onClose={vi.fn()} onSaved={vi.fn()} />, { business: { currency: "EUR" } });

    await user.type(await screen.findByRole("textbox", { name: "Serial numbers" }), "SN-1{Enter}SN-2");
    await user.click(screen.getByRole("button", { name: "Receive items" }));

    await waitFor(() =>
      expect(service.sent("purchaseOrders.receivePurchaseOrder")).toEqual([
        expect.objectContaining({ items: [expect.objectContaining({ serials: ["SN-1", "SN-2"] })] }),
      ]),
    );
  });
});
