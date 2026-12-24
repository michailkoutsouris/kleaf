import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import { BillDetailDialog } from "./BillDetailDialog";
import type { Bill } from "./purchase-orders-storage";

const bill: Bill = {
  id: "POR-1", supplierId: "SUP-1", name: "Rent", amount: 100, currency: "EUR", status: "partial", paidAmount: 40, date: "2026-12-01", dueDate: "2026-12-31", kind: "expense", orderStatus: "draft",
  version: 3, createdAt: 0, updatedAt: 0, payments: [{ id: "PAY-1", date: "2026-12-05", amount: 40, paymentMethod: "transfer", reference: "TR-1", notes: null }],
};

describe("an expense's details", () => {
  // Regression: they followed no History field any more, which the shared read did not expect, and the page went down.
  it("list its payments and what remains, and show one recorded beside them at once", async () => {
    const user = userEvent.setup();
    const service = serveRpc({
      "purchaseOrders.getPurchaseOrder": { id: "POR-1", kind: "expense", currency: "EUR", items: [], notes: "Rent" },
      "activity.list": { entries: [{ id: "a", entityType: "purchase_order", action: "create", before: null, after: { payment_status: "partial", paid_amount: 40 }, createdAt: 0 }] },
      "purchaseOrders.recordPayment": {
        version: 4, total: 100, status: "draft", paidAmount: 100, paymentStatus: "paid",
        payments: [...bill.payments, { id: "PAY-2", date: "2026-12-24", amount: 60, paymentMethod: "cash", reference: null, notes: null }],
      },
    } as never);
    renderInApp(<BillDetailDialog open onClose={vi.fn()} bill={bill} supplierName="Landlord" />, { business: { currency: "EUR" } });

    const details = screen.getByRole("dialog", { name: /Rent/ });
    expect(within(details).getByRole("row", { name: /Bank transfer.*TR-1.*40\.00/ })).toBeInTheDocument();
    expect(within(details).getByText(/60\.00/)).toBeInTheDocument();
    expect(within(details).getByText("Due date").parentElement).toHaveTextContent("12/31/2026");

    await user.click(screen.getByRole("button", { name: "Payments" }));
    await user.click(await screen.findByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(service.sent("purchaseOrders.recordPayment")).toEqual([expect.objectContaining({ id: "POR-1", expectedVersion: 3, amount: 60 })]));
    await waitFor(() => expect(screen.getAllByRole("row", { name: /Cash.*60\.00/ })).toHaveLength(2));
  });
});
