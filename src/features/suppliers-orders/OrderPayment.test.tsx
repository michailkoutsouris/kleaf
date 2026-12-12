import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentMenu } from "./OrderPayment";
import type { Bill } from "./purchase-orders-storage";
import { queryClient } from "@/lib/query-client";

/** The local service: settings in euros; every write is kept in `writes`. */
let writes: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "settings.getSettings") return Response.json({ currency: "EUR", version: 1 });
      writes.push({ rpc, args: JSON.parse(String(init.body)) });
      return Response.json(null);
    }),
  );
});
afterEach(() => queryClient.clear());

const bill = { id: "POR-1", supplierId: "SUP-1", name: "Rent", amount: 100, status: "unpaid", paidAmount: 0, date: "2026-12-01" } as Bill;

function renderMenu(onSaved = vi.fn()) {
  render(
    <QueryClientProvider client={queryClient}>
      <PaymentMenu bill={bill} onSaved={onSaved} trigger={<button type="button">Manage payment</button>} />
    </QueryClientProvider>,
  );
  return onSaved;
}

/** The payment write: only the payment fields of the order, so nothing else of it changes. */
const paymentWrite = (paymentStatus: string, paidAmount: number) => [
  { rpc: "purchaseOrders.upsertPurchaseOrder", args: { id: "POR-1", paymentStatus, paidAmount, clientMutationId: expect.any(String) } },
];

describe("PaymentMenu", () => {
  it("greys the status the expense already has and marks it paid in full at once", async () => {
    const user = userEvent.setup();
    const onSaved = renderMenu();

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    expect(screen.getByRole("menuitem", { name: "Mark as unpaid" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: "Mark as paid" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ status: "paid", paidAmount: 100 }));
    expect(writes).toEqual(paymentWrite("paid", 100));
  });

  it("asks for the amount of a part payment before saving it", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as partially paid" }));
    expect(writes).toEqual([]);

    const amount = screen.getByLabelText("Amount paid", { selector: "input" });
    await user.clear(amount);
    await user.type(amount, "40");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(writes).toEqual(paymentWrite("partial", 40));
  });
});
