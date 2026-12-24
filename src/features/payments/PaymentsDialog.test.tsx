import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { holdToConfirm } from "@/test/hold-to-confirm";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import { PaymentsDialog } from "./PaymentsDialog";
import type { PaidRecord, Payment } from "./payments-storage";

const payment = (more: Partial<Payment> = {}): Payment => ({ id: "PAY-AAAA0001", date: "2026-12-01", amount: 40, paymentMethod: "cash", reference: null, notes: null, ...more });
const record = (more: Partial<PaidRecord> = {}): PaidRecord => ({
  kind: "customer_sale", id: "SAL-AAAA0001", version: 3, total: 100, currency: "EUR", paidAmount: 40, paymentStatus: "partial", payments: [payment()], paymentMethod: "cash", closed: false, ...more,
});

let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
  // The service answers with the record as it is after the payment.
  const answer = (paidAmount: number, payments: Payment[]) => ({ version: 4, amount: 100, returnedAmount: 0, returns: [], total: 100, status: "ordered", paymentMethod: "cash", paidAmount, paymentStatus: paidAmount >= 100 ? ("paid" as const) : ("partial" as const), payments });
  service = serveRpc({
    "customerSales.recordPayment": (args: { amount: number; date: string; paymentMethod?: Payment["paymentMethod"] }) => answer(40 + args.amount, [payment(), payment({ id: "PAY-AAAA0002", date: args.date, amount: args.amount, paymentMethod: args.paymentMethod ?? null })]),
    "purchaseOrders.recordPayment": (args: { amount: number }) => answer(40 + args.amount, [payment({ amount: args.amount })]),
    "customerSales.deletePayment": () => ({ version: 4, amount: 100, returnedAmount: 0, returns: [], paymentMethod: "cash", paidAmount: 0, paymentStatus: "unpaid", payments: [] }),
    "entities.deleteAnalyze": { blockers: [], cascades: [] },
  } as never);
});
afterEach(() => void vi.useRealTimers());

const open = (more: Partial<PaidRecord> = {}) => {
  const onPaid = vi.fn();
  renderInApp(<PaymentsDialog open onClose={() => undefined} record={record(more)} onPaid={onPaid} />, { business: { currency: "EUR" } });
  return onPaid;
};
const amount = () => screen.getByLabelText(/^Amount/, { selector: "input" });

describe("the payments of a record", () => {
  it("counts what was paid back for returned goods, and lists it beside the payments", () => {
    open({ total: 70, paidAmount: 30, refunds: [{ id: "RET-1", date: "2026-12-10", amount: 10, paymentMethod: "card" }] });
    expect(screen.getByText("Paid back for a return").closest("tr")).toHaveTextContent("-€10.00");
    expect(amount()).toHaveValue(40);
  });

  it("offers what is still owed as the next payment, records it at the version shown, and shows the record as it then is", async () => {
    const user = userEvent.setup();
    const onPaid = open();
    expect(amount()).toHaveValue(60);
    await user.clear(amount());
    await user.type(amount(), "25");
    await user.type(screen.getByLabelText("Reference"), "TR-1");
    await user.click(screen.getByRole("button", { name: "Record payment" }));

    await waitFor(() =>
      expect(service.sent("customerSales.recordPayment")).toEqual([
        { id: "SAL-AAAA0001", expectedVersion: 3, date: "2026-12-24", amount: 25, paymentMethod: "cash", reference: "TR-1", clientMutationId: expect.any(String) },
      ]),
    );
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    expect(onPaid).toHaveBeenCalledWith(expect.objectContaining({ version: 4, paidAmount: 65 }), false);
    // The next one goes out at the version that payment left.
    await user.type(amount(), "35");
    await user.click(screen.getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(service.sent("customerSales.recordPayment")[1]).toMatchObject({ expectedVersion: 4, amount: 35 }));
  });

  // Regression: the form was filled with the rest again at once, and a second Enter recorded that as paid too.
  it("records one payment when Enter is pressed twice", async () => {
    const user = userEvent.setup();
    open();
    await user.clear(amount());
    await user.type(amount(), "25{Enter}");
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    expect(amount()).toHaveValue(null);
    await user.type(amount(), "{Enter}");
    expect(await screen.findByText("Amount is required")).toBeInTheDocument();
    expect(service.sent("customerSales.recordPayment")).toHaveLength(1);
  });

  it("shows the total the service answers with, when the record was changed elsewhere meanwhile", async () => {
    const user = userEvent.setup();
    service = serveRpc({ "customerSales.recordPayment": { version: 6, amount: 200, returnedAmount: 0, returns: [], paymentMethod: "cash", paidAmount: 100, paymentStatus: "partial", payments: [payment(), payment({ id: "PAY-AAAA0002", amount: 60 })] } } as never);
    open();
    await user.click(screen.getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(screen.getByText(/200\.00/)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Record payment" })).toBeInTheDocument();
  });

  it("refuses more than is owed before anything is sent, and lets a payment be corrected up to it", async () => {
    const user = userEvent.setup();
    open();
    await user.clear(amount());
    await user.type(amount(), "61");
    await user.click(screen.getByRole("button", { name: "Record payment" }));
    expect(await screen.findByText(/The payment is more than the .*60\.00 still owed/)).toBeInTheDocument();
    expect(service.calls()).not.toContain("customerSales.recordPayment");

    await user.click(screen.getByRole("button", { name: "Edit payment" }));
    expect(amount()).toHaveValue(40);
    await user.clear(amount());
    await user.type(amount(), "100");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(service.sent("customerSales.recordPayment")).toEqual([expect.objectContaining({ paymentId: "PAY-AAAA0001", date: "2026-12-01", amount: 100 })]));
  });

  it("removes a payment, which is owed again", async () => {
    const user = userEvent.setup();
    const onPaid = open();
    await user.click(screen.getByRole("button", { name: "Delete payment" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Delete payment" });
    await holdToConfirm(within(confirm).getByRole("button", { name: /Hold/ }));
    await waitFor(() => expect(service.sent("customerSales.deletePayment")).toEqual([{ id: "SAL-AAAA0001", expectedVersion: 3, paymentId: "PAY-AAAA0001", clientMutationId: expect.any(String) }]));
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith(expect.objectContaining({ paidAmount: 0 }), false));
    expect(screen.getByText("No payments recorded yet.")).toBeInTheDocument();
  });

  it("asks for no payment once everything is paid, or on a cancelled order, and pays a bill by bank transfer", async () => {
    const user = userEvent.setup();
    open({ paidAmount: 100, paymentStatus: "paid", payments: [payment({ amount: 100 })] });
    expect(screen.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit payment" })).toBeInTheDocument();
    cleanup();
    open({ kind: "purchase_order", id: "POR-AAAA0001", closed: true, paidAmount: 0, paymentStatus: "unpaid", payments: [] });
    expect(screen.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    cleanup();
    open({ kind: "purchase_order", id: "POR-AAAA0001", paidAmount: 0, paymentStatus: "unpaid", payments: [], paymentMethod: null });
    await user.click(screen.getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(service.sent("purchaseOrders.recordPayment")).toEqual([expect.objectContaining({ id: "POR-AAAA0001", amount: 100, paymentMethod: "transfer" })]));
  });
});
