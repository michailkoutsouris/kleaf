import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentMenu } from "@/components/purchase-orders/OrderPayment";
import type { Bill } from "@/lib/purchase-orders-storage";

const savePayment = vi.fn();

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({ currencyCode: "EUR" }),
}));
vi.mock("@/lib/purchase-orders-storage", async () => ({
  ...(await vi.importActual<typeof import("@/lib/purchase-orders-storage")>("@/lib/purchase-orders-storage")),
  savePayment: (...args: unknown[]) => savePayment(...args),
}));

const bill = { id: "POR-1", supplierId: "SUP-1", name: "Rent", amount: 100, status: "unpaid", paidAmount: 0, date: "2026-12-01" } as Bill;

function renderMenu(onSaved = vi.fn()) {
  render(<PaymentMenu bill={bill} onSaved={onSaved} trigger={<button type="button">Manage payment</button>} />);
  return onSaved;
}

describe("PaymentMenu", () => {
  beforeEach(() => savePayment.mockReset().mockResolvedValue(undefined));

  it("greys the status the expense already has and marks it paid in full at once", async () => {
    const user = userEvent.setup();
    const onSaved = renderMenu();

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    expect(screen.getByRole("menuitem", { name: "Mark as unpaid" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: "Mark as paid" }));

    expect(savePayment).toHaveBeenCalledWith("POR-1", "paid", 100);
    expect(onSaved).toHaveBeenCalledWith({ status: "paid", paidAmount: 100 });
  });

  it("asks for the amount of a part payment before saving it", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Manage payment" }));
    await user.click(screen.getByRole("menuitem", { name: "Mark as partially paid" }));
    expect(savePayment).not.toHaveBeenCalled();

    const amount = screen.getByLabelText("Amount paid", { selector: "input" });
    await user.clear(amount);
    await user.type(amount, "40");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savePayment).toHaveBeenCalledWith("POR-1", "partial", 40);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
