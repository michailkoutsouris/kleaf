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

  it("counts what is scanned: the first scan starts at none, and each adds one up to what is outstanding", async () => {
    const user = userEvent.setup();
    const [bolt] = purchaseOrderFixture.items!;
    const order = {
      ...purchaseOrderFixture,
      items: [
        { ...bolt, barcode: "5201234567890", quantityOrdered: 3, quantityReceived: 1 },
        { ...bolt, id: "POI-LOCAL222", itemId: "ITM-LOCAL222", itemName: "Local Nut", sku: "LN-1", quantityOrdered: 40 },
      ],
    } as PurchaseOrder;
    service.answer({ "purchaseOrders.getPurchaseOrder": () => order });
    renderInApp(<ReceiveItemsDialog open order={order} onClose={vi.fn()} />, { business: { currency: "EUR" } });

    const scan = await screen.findByRole("textbox", { name: "Scan or type a barcode" });
    const bolts = screen.getByRole("spinbutton", { name: "To receive: Local Bolt" });
    const nuts = screen.getByRole("spinbutton", { name: "To receive: Local Nut" });
    // An item that is not on the order changes nothing.
    await user.type(scan, "4006381333931{Enter}");
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Barcode not found", description: expect.stringContaining("No item on this order has the barcode 4006381333931.") }));
    expect([bolts, nuts].map((field) => (field as HTMLInputElement).value)).toEqual(["2", "40"]);

    await user.type(scan, "5201234567890{Enter}");
    expect([bolts, nuts].map((field) => (field as HTMLInputElement).value)).toEqual(["1", "0"]);
    await user.type(scan, "5201234567890{Enter}");
    expect(bolts).toHaveValue(2);
    // One more than was still to come is refused, not received.
    await user.type(scan, "5201234567890{Enter}");
    expect(bolts).toHaveValue(2);
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Nothing more to receive" }));
    expect(service.sent("purchaseOrders.receivePurchaseOrder")).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Receive items" }));
    await waitFor(() =>
      expect(service.sent("purchaseOrders.receivePurchaseOrder")).toEqual([
        expect.objectContaining({ items: [expect.objectContaining({ orderItemId: "POI-LOCAL111", quantityReceived: 2 })] }),
      ]),
    );
  });

  // Regression: the scanner's Enter received the whole order, before the lot had its expiry date.
  it("takes a lot number scanned into its field without receiving the order", async () => {
    const user = userEvent.setup();
    const tracked = { ...purchaseOrderFixture, items: [{ ...purchaseOrderFixture.items![0], trackingMode: "lot" }] } as PurchaseOrder;
    service.answer({ "purchaseOrders.getPurchaseOrder": () => tracked });
    renderInApp(<ReceiveItemsDialog open order={tracked} onClose={vi.fn()} />, { business: { currency: "EUR" } });
    await user.click(await screen.findByRole("button", { name: "Add lot" }));
    const lot = screen.getByRole("textbox", { name: "Lot number" });
    await user.type(lot, "L-2026-07{Enter}");
    expect(lot).toHaveValue("L-2026-07");
    expect(service.sent("purchaseOrders.receivePurchaseOrder")).toEqual([]);
  });

  it("counts an item that is on two lines without asking which, the first line until it is full", async () => {
    const user = userEvent.setup();
    const [bolt] = purchaseOrderFixture.items!;
    const line = { ...bolt, barcode: "5201234567890" };
    const order = { ...purchaseOrderFixture, items: [{ ...line, quantityOrdered: 1 }, { ...line, id: "POI-LOCAL222", quantityOrdered: 4 }] } as PurchaseOrder;
    service.answer({ "purchaseOrders.getPurchaseOrder": () => order });
    renderInApp(<ReceiveItemsDialog open order={order} onClose={vi.fn()} />, { business: { currency: "EUR" } });
    const scan = await screen.findByRole("textbox", { name: "Scan or type a barcode" });
    const lines = () => screen.getAllByRole("spinbutton", { name: "To receive: Local Bolt" }).map((field) => (field as HTMLInputElement).value);
    const seen: string[][] = [];
    for (let scans = 0; scans < 3; scans += 1) {
      await user.type(scan, "5201234567890{Enter}");
      seen.push(lines());
    }
    expect(seen).toEqual([["1", "0"], ["1", "1"], ["1", "2"]]);
    expect(screen.queryByRole("button", { name: /^Choose/ })).not.toBeInTheDocument();
    // A number typed on one line stays off the other.
    const [, second] = screen.getAllByRole("spinbutton", { name: "To receive: Local Bolt" });
    await user.clear(second!);
    await user.type(second!, "4");
    expect(lines()).toEqual(["1", "4"]);
    // Only once both are full is there nothing left to scan.
    await user.type(scan, "5201234567890{Enter}");
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Nothing more to receive" }));
  });

  it("keeps what was typed after Clear all when a scan adds to it", async () => {
    const user = userEvent.setup();
    const [bolt] = purchaseOrderFixture.items!;
    const order = { ...purchaseOrderFixture, items: [{ ...bolt, barcode: "5201234567890", quantityOrdered: 9 }] } as PurchaseOrder;
    service.answer({ "purchaseOrders.getPurchaseOrder": () => order });
    renderInApp(<ReceiveItemsDialog open order={order} onClose={vi.fn()} />, { business: { currency: "EUR" } });
    await user.click(await screen.findByRole("button", { name: "Clear all" }));
    const bolts = screen.getByRole("spinbutton", { name: "To receive: Local Bolt" });
    await user.type(bolts, "5");
    await user.type(screen.getByRole("textbox", { name: "Scan or type a barcode" }), "5201234567890{Enter}");
    expect(bolts).toHaveValue(6);
  });
});
