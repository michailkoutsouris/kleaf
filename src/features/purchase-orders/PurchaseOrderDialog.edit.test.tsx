// Editing an order: the form fills from what the service holds now, keeps the
// version it was filled at, and leaves status and payment to their own menus.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PurchaseOrderDialog from "./PurchaseOrderDialog";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { queryClient, refreshAfterChange, rpcQueryKey } from "@/lib/query-client";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc, type RpcFixture } from "@/test/service";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

type FullOrder = NonNullable<RpcFixture<"purchaseOrders.getPurchaseOrder">>;

const orderAt = (version: number, quantityOrdered: number): FullOrder => ({
  id: "POR-1",
  version,
  kind: "order",
  supplierId: "SUP-1",
  status: "ordered",
  paymentStatus: "partial",
  paidAmount: 20,
  payments: [{ id: "PAY-1", date: "2026-12-02", amount: 20, paymentMethod: "transfer", reference: null, notes: null }],
  orderDate: "2026-12-01",
  dueDate: "2026-12-31",
  currency: "EUR",
  shippingCost: 25,
  discountAmount: 5,
  total: 90,
  notes: "By the back door",
  items: [{ id: "POI-1", itemId: "ITM-1", itemName: "Kettle", sku: "K-1", quantityOrdered, quantityReceived: 0, unitPrice: 10, discountPercent: 0, taxGroupId: null }],
});

let held: FullOrder;
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  held = orderAt(2, 7);
  service = serveRpc({
    "suppliers.listSuppliers": [{ id: "SUP-1", name: "Acme", status: "active" }],
    "inventory.listInventoryItems": [{ id: "ITM-1", name: "Kettle", sku: "K-1", status: "active", costPrice: 10 }],
    "purchaseOrders.getPurchaseOrder": () => held,
    "purchaseOrders.upsertPurchaseOrder": () => {
      held = { ...held, version: held.version! + 1 };
      return held as never;
    },
    "purchaseOrders.recordPayment": (args) => {
      held = { ...held, version: held.version! + 1, paymentStatus: "paid", paidAmount: 20 + args.amount };
      return held as never;
    },
  });
});

const orderKey = rpcQueryKey("purchaseOrders.getPurchaseOrder", { id: "POR-1" });

const openOrder = async () => {
  // What an earlier view of the order left behind, since outdated by a change elsewhere.
  queryClient.setQueryData(orderKey, orderAt(1, 1));
  refreshAfterChange("records");
  renderInApp(
    <MemoryRouter>
      <PurchaseOrderDialog open onClose={vi.fn()} order={orderAt(1, 1) as PurchaseOrder} />
    </MemoryRouter>,
    { business: { currency: "EUR" } },
  );
  return screen.findByLabelText(/^Quantity/, { selector: "input" });
};
const saved = async (count = 1) => {
  await waitFor(() => expect(service.sent("purchaseOrders.upsertPurchaseOrder")).toHaveLength(count));
  return service.sent("purchaseOrders.upsertPurchaseOrder").at(-1)!;
};

describe("editing a purchase order", () => {
  it("fills from the order as it is now, not from the outdated copy it was last shown with", async () => {
    const user = userEvent.setup();
    expect(await openOrder()).toHaveValue(7);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    const sent = await saved();
    expect(sent).toMatchObject({ id: "POR-1", expectedVersion: 2, shippingCost: 25, discountAmount: 5, items: [{ quantityOrdered: 7 }] });
    expect(sent).not.toHaveProperty("status");
    expect(sent).not.toHaveProperty("paymentStatus");
    // The due date is the expense form's: sent empty from here, it would be lost.
    expect(sent).not.toHaveProperty("dueDate");
  });

  it("keeps what was typed when the order changes elsewhere, and saves at the version it was filled at", async () => {
    const user = userEvent.setup();
    const quantity = await openOrder();
    await user.clear(quantity);
    await user.type(quantity, "9");

    held = orderAt(3, 4);
    refreshAfterChange("records");
    await waitFor(() => expect(queryClient.getQueryData<FullOrder>(orderKey)?.version).toBe(3));

    expect(quantity).toHaveValue(9);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await saved()).toMatchObject({ expectedVersion: 2, items: [{ quantityOrdered: 9 }] });
  });

  it("keeps a line that received goods on the order, and says why it can't order less", async () => {
    const user = userEvent.setup();
    const [kettle] = orderAt(2, 7).items!;
    held = { ...orderAt(2, 7), status: "partial", items: [{ ...kettle, quantityReceived: 4 }, { ...kettle, id: "POI-2", itemId: "ITM-2", itemName: "Toaster", sku: "T-1" }] };
    const message = 'Already received of "Kettle": 4. The line cannot be removed or order less';
    service = serveRpc({
      "purchaseOrders.getPurchaseOrder": () => held,
      "purchaseOrders.upsertPurchaseOrder": () => refusal("HTTP_ERROR", message, 409, { key: 'Already received of "{{item}}": {{received}}. The line cannot be removed or order less', params: { item: "Kettle", received: 4 } }) as never,
    });
    renderInApp(<MemoryRouter><PurchaseOrderDialog open onClose={vi.fn()} order={held as PurchaseOrder} /></MemoryRouter>, { business: { currency: "EUR" } });

    expect(await screen.findByText(/^Received: 4/)).toBeInTheDocument();
    // Only the toaster, still to come, can go.
    expect(screen.getAllByRole("button", { name: "Remove item" })).toHaveLength(1);
    const [quantity] = screen.getAllByLabelText(/^Quantity/, { selector: "input" });
    await user.clear(quantity);
    await user.type(quantity, "3");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: message, variant: "destructive" })));
    expect(quantity).toHaveValue(3);
  });

  it("adds the tax on top of prices typed without it, whatever catalog prices are, as the service saves them", async () => {
    service = serveRpc({
      "settings.getSettings": {
        currency: "EUR",
        pricesIncludeTax: true,
        procurement: { costsIncludeTax: false },
        taxCodes: [{ id: "vat", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
        taxGroups: [{ id: "vat", label: { en: "VAT 24%" }, codes: ["vat"] }],
        defaultTaxGroup: "vat",
      },
      "purchaseOrders.getPurchaseOrder": () => held,
    });
    await openOrder();
    // Seven at 10 without tax are 70 and 16.80, then 25 of shipping less the discount of 5.
    expect(await screen.findByText("€106.80")).toBeInTheDocument();
  });

  it("shows a closed order as it was saved, whatever the business says of its costs since", async () => {
    const [kettle] = orderAt(2, 10).items!;
    held = { ...orderAt(2, 10), status: "received", paymentStatus: "paid", paidAmount: 124, shippingCost: 0, discountAmount: 0, subtotal: 100, taxAmount: 24, total: 124, items: [{ ...kettle, quantityReceived: 10, netAmount: 100, taxAmount: 24, lineTotal: 124 }] };
    service = serveRpc({
      "settings.getSettings": {
        currency: "EUR",
        pricesIncludeTax: false,
        procurement: { costsIncludeTax: true },
        taxCodes: [{ id: "vat", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
        taxGroups: [{ id: "vat", label: { en: "VAT 24%" }, codes: ["vat"] }],
        defaultTaxGroup: "vat",
      },
      "purchaseOrders.getPurchaseOrder": () => held,
    });
    renderInApp(<MemoryRouter><PurchaseOrderDialog open onClose={vi.fn()} order={held as PurchaseOrder} /></MemoryRouter>, { business: { currency: "EUR" } });
    // The line and the total, and no word of payments a save would lower: there is none.
    await waitFor(() => expect(screen.getAllByText("€124.00")).toHaveLength(2));
    expect(screen.getByText("€100.00")).toBeInTheDocument();
    expect(screen.getAllByText("€24.00")).toHaveLength(2);
    expect(screen.queryByText(/is recorded as paid, which is more/)).not.toBeInTheDocument();
  });

  it("saves at the version its own payment change left", async () => {
    const user = userEvent.setup();
    await openOrder();
    await user.click(screen.getByRole("button", { name: "Payments" }));
    await user.click(await screen.findByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(service.sent("purchaseOrders.recordPayment")).toEqual([expect.objectContaining({ id: "POR-1", expectedVersion: 2, amount: 70 })]));

    const save = screen.getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(await saved()).toMatchObject({ expectedVersion: 3, items: [{ quantityOrdered: 7 }] });
  });
});
