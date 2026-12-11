import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PurchaseOrderDialog from "@/components/purchase-orders/PurchaseOrderDialog";
import type { PurchaseOrder } from "@/lib/purchase-orders-storage";
import type { InventorySupplier } from "@/lib/suppliers-storage";

const { toast, savePurchaseOrder, saved } = vi.hoisted(() => ({
  toast: vi.fn(),
  savePurchaseOrder: vi.fn(),
  saved: { order: null as unknown },
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));
vi.mock("@/hooks/use-organization-currency", () => ({ useOrganizationCurrency: () => ({ currencyCode: "EUR" }) }));
// The dialog reads the saved expense over RPC; nothing else is loaded.
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) => ({ data: name === "purchaseOrders.getPurchaseOrder" ? saved.order : undefined }),
}));
vi.mock("@/lib/purchase-orders-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/purchase-orders-storage")>()),
  savePurchaseOrder: (...args: unknown[]) => savePurchaseOrder(...args),
}));

const supplier = { id: "SUP-1", name: "Acme", status: "active" } as unknown as InventorySupplier;
const expense = (notes: string) =>
  ({
    id: "POR-EXP1",
    version: 3,
    kind: "expense",
    status: "draft",
    supplierId: "SUP-1",
    orderDate: "2026-12-01",
    currency: "EUR",
    shippingCost: 0,
    discountAmount: 0,
    paymentStatus: "paid",
    notes,
    items: [],
  }) as unknown as PurchaseOrder;

function renderExpense(order: PurchaseOrder) {
  saved.order = order;
  render(
    <MemoryRouter>
      <PurchaseOrderDialog open onClose={vi.fn()} order={order} suppliers={[supplier]} inventoryItems={[]} />
    </MemoryRouter>,
  );
}

describe("PurchaseOrderDialog editing an expense", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves the header through the order schema, with no lines and its payment status kept", async () => {
    const user = userEvent.setup();
    savePurchaseOrder.mockResolvedValue({ id: "POR-EXP1" });
    renderExpense(expense("  fuel  "));

    await user.click(await screen.findByRole("button", { name: "Update Purchase Order" }));

    await waitFor(() =>
      expect(savePurchaseOrder).toHaveBeenCalledWith(
        expect.objectContaining({ id: "POR-EXP1", version: 3, supplierId: "SUP-1", notes: "fuel", paymentStatus: "paid", items: [] }),
      ),
    );
  });

  it("refuses an expense the schema refuses, and saves nothing", async () => {
    const user = userEvent.setup();
    renderExpense(expense("x".repeat(2001)));

    await user.click(await screen.findByRole("button", { name: "Update Purchase Order" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    expect(savePurchaseOrder).not.toHaveBeenCalled();
  });
});
