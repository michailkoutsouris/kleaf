import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { PaymentMenu } from "./OrderPayment";
import type { Bill } from "./purchase-orders-storage";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({
    "purchaseOrders.upsertPurchaseOrder": (args) => ({ id: "POR-1", version: 4, paymentStatus: args.paymentStatus!, paidAmount: args.paidAmount! }),
  });
});

const bill = { id: "POR-1", supplierId: "SUP-1", name: "Rent", amount: 100, status: "unpaid", paidAmount: 0, date: "2026-12-01", version: 3 } as Bill;

const renderMenu = () =>
  renderInApp(<PaymentMenu bill={bill} trigger={<button type="button">Manage payment</button>} />, { business: { currency: "EUR" } });

/** The one call sent: a payment write of only the order's payment fields at the version shown, so nothing else of it changes. */
const expectPaymentWrite = (paymentStatus: string, paidAmount: number) => {
  expect(service.calls()).toEqual(["purchaseOrders.upsertPurchaseOrder"]);
  expect(service.sent("purchaseOrders.upsertPurchaseOrder")).toEqual([{ id: "POR-1", expectedVersion: 3, paymentStatus, paidAmount, clientMutationId: expect.any(String) }]);
};

describe("PaymentMenu", () => {
  it("greys the status the expense already has and marks it paid in full at once", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    expect(screen.getByRole("menuitem", { name: "Mark as unpaid" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: "Mark as paid" }));

    await waitFor(() => expectPaymentWrite("paid", 100));

    // The menu shows what it saved at once, and a next change goes out at the version that save left.
    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    expect(screen.getByRole("menuitem", { name: "Mark as paid" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: "Mark as unpaid" }));
    await waitFor(() => expect(service.sent("purchaseOrders.upsertPurchaseOrder")[1]).toMatchObject({ expectedVersion: 4, paymentStatus: "unpaid" }));
  });

  it("asks for the amount of a part payment before saving it", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as partially paid" }));
    expect(service.calls()).toEqual([]);

    const amount = screen.getByLabelText("Amount paid", { selector: "input" });
    await user.clear(amount);
    await user.type(amount, "40");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expectPaymentWrite("partial", 40);
  });
});
