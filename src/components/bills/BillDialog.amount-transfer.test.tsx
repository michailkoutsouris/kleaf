/**
 * UI regression test for the 2026-05-15 Core /core "Add Bill" hardening.
 *
 * Coverage:
 *  - Amount typed into MoneyInput transfers correctly into the controlled
 *    React state and ends up in the `saveBill` payload at save time.
 *  - Repeated create/edit flows do not accumulate stale form state — the
 *    second open re-resets to the bill being edited (or to defaults when
 *    creating a new bill).
 *  - The submitted Bill payload omits `id` for new bills (the prior `id: 0`
 *    sentinel that caused the "Invalid public ID at normalizePublicId"
 *    server error is gone) and preserves the canonical string supplier id.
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
import { setBusinessTimeZone } from "@/lib/formats";
import type { Bill, Supplier } from "@/lib/storage";

const { toast, saveBill } = vi.hoisted(() => ({
  toast: vi.fn(),
  saveBill: vi.fn(),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({ currencyCode: "EUR" }),
}));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>(
    "@/lib/storage",
  );
  return {
    ...actual,
    saveBill,
  };
});

const suppliers: Supplier[] = [
  {
    id: "SUP-MIKE12345",
    name: "mike",
    taxId: "453445353535",
    phone: "",
    email: "",
  } as unknown as Supplier,
  {
    id: "SUP-LFST-AAA",
    name: "LFST Test Supplier",
    taxId: "LFST00000000",
    phone: "",
    email: "",
  } as unknown as Supplier,
];

const baseBill: Bill = {
  id: "POR-EXISTING",
  supplierId: "SUP-MIKE12345",
  amount: 12.34,
  status: "unpaid",
  paidAmount: 0,
  date: "2026-05-15",
  createdAt: "2026-05-15T00:00:00.000Z",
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
    await user.click(await screen.findByRole("option", { name: /^mike$/i }));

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
    expect(payload.status).toBe("unpaid");
    expect(payload.paidAmount).toBe(0);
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
    expect(payload.createdAt).toBe(baseBill.createdAt);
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

  // An edit never writes payment (it is managed under "Manage payment"); a new
  // bill is unpaid unless it is marked paid in the same step.
  it("saves a new bill as paid in full when it is marked paid, and leaves payment alone otherwise", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<BillDialog open={true} onClose={() => {}} suppliers={suppliers} bill={undefined} />);

    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike$/i }));
    await user.type(screen.getByLabelText(/^amount/i), "75");
    await user.click(screen.getByRole("switch", { name: /mark as paid/i }));
    await user.click(screen.getByRole("button", { name: /^add bill$/i }));

    await waitFor(() => expect(saveBill).toHaveBeenCalledTimes(1));
    expect(saveBill.mock.calls[0][0]).toMatchObject({ amount: 75, status: "paid", paidAmount: 75 });
    expect(saveBill.mock.calls[0][1]).toBeUndefined();
  });

  it("offers no payment switch on a saved bill and keeps its payment off the wire", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<BillDialog open={true} onClose={() => {}} suppliers={suppliers} bill={baseBill} />);

    expect(screen.queryByRole("switch")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^update bill$/i }));

    await waitFor(() => expect(saveBill).toHaveBeenCalledTimes(1));
    expect(saveBill.mock.calls[0][1]).toEqual({ skipPayment: true });
  });
});

describe("BillDialog's default date", () => {
  afterEach(() => {
    vi.useRealTimers();
    setBusinessTimeZone(null);
  });

  // 23:30 on 30 November in Los Angeles is already 1 December in UTC.
  it("is today in the business time zone", async () => {
    saveBill.mockReset().mockResolvedValue(undefined);
    setBusinessTimeZone("America/Los_Angeles");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T07:30:00Z"));
    const user = userEvent.setup();
    render(<BillDialog open={true} onClose={() => {}} suppliers={suppliers} bill={undefined} />);

    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike$/i }));
    await user.type(screen.getByLabelText(/^amount/i), "75");
    await user.click(screen.getByRole("button", { name: /^add bill$/i }));

    await waitFor(() => expect(saveBill).toHaveBeenCalledTimes(1));
    expect(saveBill.mock.calls[0][0].date).toBe("2026-11-30");
  });
});
