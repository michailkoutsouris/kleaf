import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PurchaseOrderDialog from "./PurchaseOrderDialog";
import type { PurchaseOrder } from "./purchase-orders-storage";
import type { InventorySupplier } from "./suppliers-storage";
import { queryClient } from "@/lib/query-client";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

/** The local service: it reads back `saved` and keeps every write in `writes`. */
let saved: PurchaseOrder | null = null;
let writes: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "purchaseOrders.getPurchaseOrder") return Response.json(saved);
      if (rpc === "settings.getSettings") return Response.json({ currency: "EUR", version: 1 });
      if (rpc === "suppliers.listSuppliers") return Response.json([supplier]);
      if (rpc.includes(".list")) return Response.json([]);
      writes.push({ rpc, args: JSON.parse(String(init.body)) });
      return Response.json(saved);
    }),
  );
});
afterEach(() => queryClient.clear());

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
  saved = order;
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PurchaseOrderDialog open onClose={vi.fn()} order={order} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PurchaseOrderDialog editing an expense", () => {
  it("saves the header through the order schema, with no lines and its payment status kept", async () => {
    const user = userEvent.setup();
    renderExpense(expense("  fuel  "));

    await user.click(await screen.findByRole("button", { name: "Update Purchase Order" }));

    // An expense has no lines, so none are sent and the ones it has are kept.
    await waitFor(() =>
      expect(writes).toEqual([
        {
          rpc: "purchaseOrders.upsertPurchaseOrder",
          args: expect.objectContaining({ id: "POR-EXP1", expectedVersion: 3, supplierId: "SUP-1", notes: "fuel", paymentStatus: "paid" }),
        },
      ]),
    );
    expect(writes[0].args).not.toHaveProperty("items");
  });

  it("refuses an expense the schema refuses, and saves nothing", async () => {
    const user = userEvent.setup();
    renderExpense(expense("x".repeat(2001)));

    await user.click(await screen.findByRole("button", { name: "Update Purchase Order" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    expect(writes).toEqual([]);
  });
});
