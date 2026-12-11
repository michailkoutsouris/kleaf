/**
 * UI regression test for the 2026-05-15 "Add Bill" hardening.
 *
 * Coverage:
 *  - Amount typed into MoneyInput transfers correctly into the controlled
 *    React state and ends up in the `saveBill` payload at save time.
 *  - Repeated create/edit flows do not accumulate stale form state — the
 *    second open re-resets to the bill being edited (or to defaults when
 *    creating a new bill).
 *  - The submitted Bill payload omits `id` for new bills and preserves the
 *    canonical string supplier id.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// jsdom doesn't implement Pointer Events API methods that Radix Select uses
// internally. Shim them as no-ops so the Supplier select is interactable.
beforeAll(() => {
  const proto = HTMLElement.prototype as unknown as {
    hasPointerCapture?: (id: number) => boolean;
    setPointerCapture?: (id: number) => void;
    releasePointerCapture?: (id: number) => void;
    scrollIntoView?: () => void;
  };
  if (typeof proto.hasPointerCapture !== "function") {
    proto.hasPointerCapture = () => false;
  }
  if (typeof proto.setPointerCapture !== "function") {
    proto.setPointerCapture = () => {};
  }
  if (typeof proto.releasePointerCapture !== "function") {
    proto.releasePointerCapture = () => {};
  }
  if (typeof proto.scrollIntoView !== "function") {
    proto.scrollIntoView = () => {};
  }
});

import BillDialog from "@/components/bills/BillDialog";
import { inBusiness } from "@/test/business";
import type { Bill } from "@/lib/purchase-orders-storage";
import type { InventorySupplier } from "@/lib/suppliers-storage";

const { toast, saveBill } = vi.hoisted(() => ({
  toast: vi.fn(),
  saveBill: vi.fn(),
}));

// The supplier picker reads over RPC only when given no list; this test gives it one.
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: undefined }) }));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({ currencyCode: "EUR" }),
}));

vi.mock("@/lib/purchase-orders-storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/purchase-orders-storage")>(
    "@/lib/purchase-orders-storage",
  );
  return {
    ...actual,
    saveBill,
  };
});

const suppliers: InventorySupplier[] = [
  {
    id: "SUP-MIKE12345",
    name: "mike",
    taxId: "453445353535",
    phone: "",
    email: "",
  } as unknown as InventorySupplier,
  {
    id: "SUP-LFST-AAA",
    name: "LFST Test Supplier",
    taxId: "LFST00000000",
    phone: "",
    email: "",
  } as unknown as InventorySupplier,
];

const baseBill: Bill = {
  id: "POR-EXISTING",
  kind: "expense",
  supplierId: "SUP-MIKE12345",
  amount: 12.34,
  status: "unpaid",
  paidAmount: 0,
  date: "2026-05-15",
  createdAt: Date.parse("2026-05-15T00:00:00.000Z"),
};

describe("BillDialog amount-input state transfer (2026-05-15 hardening)", () => {
  it("transfers a typed amount into the saveBill payload", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <BillDialog
        open={true}
        onClose={() => {}}
        suppliers={suppliers}
        bill={undefined}
      />,
    );

    // Select supplier "mike" — the Select uses Radix so the trigger label
    // is the visible "Supplier" combobox.
    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike/i }));

    // Type the amount.
    const amountInput = screen.getByLabelText(/^amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "75");

    await user.click(screen.getByRole("button", { name: /^add bill$/i }));

    await waitFor(() => expect(saveBill).toHaveBeenCalledTimes(1));
    const payload = saveBill.mock.calls[0][0];
    expect(payload.amount).toBe(75);
    expect(payload.supplierId).toBe("SUP-MIKE12345");
    // Regression: a new bill must NOT carry id: 0. The 2026-05-15 BillDialog
    // fix omits `id` entirely for create.
    expect("id" in payload).toBe(false);
    // This dialog never writes payment: a new bill is unpaid and payment is
    // changed only under "Manage payment".
    expect(payload).not.toHaveProperty("status");
    expect(payload).not.toHaveProperty("paidAmount");
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("preserves the existing id and supplier when editing a bill", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <BillDialog
        open={true}
        onClose={() => {}}
        suppliers={suppliers}
        bill={baseBill}
      />,
    );

    // Change the amount.
    const amountInput = screen.getByLabelText(/^amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "100");

    await user.click(screen.getByRole("button", { name: /^update bill$/i }));

    await waitFor(() => expect(saveBill).toHaveBeenCalledTimes(1));
    const payload = saveBill.mock.calls[0][0];
    expect(payload.id).toBe("POR-EXISTING");
    expect(payload.supplierId).toBe("SUP-MIKE12345");
    expect(payload.amount).toBe(100);
  });

  it("does not leak previous amount state across repeated create opens", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    const user = userEvent.setup();
    const { rerender } = render(
      <BillDialog
        open={true}
        onClose={() => {}}
        suppliers={suppliers}
        bill={undefined}
      />,
    );
    let amountInput = screen.getByLabelText(/^amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "12.34");
    expect(amountInput).toHaveValue(12.34);

    // Close and reopen with no bill — the dialog must reset.
    rerender(
      <BillDialog
        open={false}
        onClose={() => {}}
        suppliers={suppliers}
        bill={undefined}
      />,
    );
    rerender(
      <BillDialog
        open={true}
        onClose={() => {}}
        suppliers={suppliers}
        bill={undefined}
      />,
    );

    amountInput = screen.getByLabelText(/^amount/i);
    expect(amountInput).toHaveValue(null);
  });

  it("blocks save when amount or supplier is missing (no NaN payload) and says so under each field", async () => {
    saveBill.mockReset();
    toast.mockReset();
    const user = userEvent.setup();
    render(
      <BillDialog
        open={true}
        onClose={() => {}}
        suppliers={suppliers}
        bill={undefined}
      />,
    );
    // No supplier, no amount.
    await user.click(screen.getByRole("button", { name: /^add bill$/i }));
    expect(saveBill).not.toHaveBeenCalled();
    const supplier = screen.getByRole("combobox", { name: /supplier/i });
    expect(supplier).toHaveAttribute("aria-invalid", "true");
    expect(supplier).toHaveAccessibleDescription("Supplier is required");
    expect(supplier).toHaveFocus();
    expect(screen.getByLabelText(/^amount/i)).toHaveAccessibleDescription("Amount is required");

    // Correcting a field clears its message.
    await user.type(screen.getByLabelText(/^amount/i), "5");
    expect(screen.getByLabelText(/^amount/i)).not.toHaveAttribute("aria-invalid");
  });

  // This dialog never writes payment: it is managed under "Manage payment".
  it("offers no payment switch on a saved bill and keeps its payment off the wire", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<BillDialog open={true} onClose={() => {}} suppliers={suppliers} bill={baseBill} />);

    expect(screen.queryByRole("switch")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^update bill$/i }));

    await waitFor(() => expect(saveBill).toHaveBeenCalledTimes(1));
    expect(saveBill.mock.calls[0][0]).not.toHaveProperty("paidAmount");
    expect(saveBill.mock.calls[0][0]).not.toHaveProperty("status");
  });
});

describe("BillDialog's default date", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // 23:30 on 30 November in Los Angeles is already 1 December in UTC.
  it("is today in the business time zone", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T07:30:00Z"));
    const user = userEvent.setup();
    render(inBusiness(<BillDialog open={true} onClose={() => {}} suppliers={suppliers} bill={undefined} />, { timeZone: "America/Los_Angeles" }));

    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike/i }));
    await user.type(screen.getByLabelText(/^amount/i), "75");
    await user.click(screen.getByRole("button", { name: /^add bill$/i }));

    await waitFor(() => expect(saveBill).toHaveBeenCalledTimes(1));
    expect(saveBill.mock.calls[0][0].date).toBe("2026-11-30");
  });
});
