// Regression tests for the bill form: a typed amount reaches the saved request,
// a reopened dialog does not keep the previous bill's values, and a new bill
// sends no id while an edit keeps its id and string supplier id.
import { QueryClientProvider } from "@tanstack/react-query";
import { render as renderUi, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BillDialog from "./BillDialog";
import type { Bill } from "./purchase-orders-storage";
import type { InventorySupplier } from "./suppliers-storage";
import { queryClient } from "@/lib/query-client";
import { inBusiness } from "@/test/business";

/** The local service: every write is kept in `writes`. */
let writes: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "settings.getSettings") return Response.json({ currency: "EUR", version: 1 });
      if (rpc.includes(".list")) return Response.json([]);
      writes.push({ rpc, args: JSON.parse(String(init.body)) });
      return Response.json(null);
    }),
  );
});
afterEach(() => queryClient.clear());

const render = (ui: ReactElement) => renderUi(ui, { wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider> });
/** The one bill write, once it is sent. */
const savedBill = async () => {
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].rpc).toBe("purchaseOrders.upsertPurchaseOrder");
  return writes[0].args;
};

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

const baseBill = {
  id: "POR-EXISTING",
  kind: "expense",
  supplierId: "SUP-MIKE12345",
  amount: 12.34,
  status: "unpaid",
  paidAmount: 0,
  date: "2026-05-15",
  createdAt: Date.parse("2026-05-15T00:00:00.000Z"),
} as Bill;

describe("BillDialog amount-input state transfer", () => {
  it("sends a typed amount as the new expense's subtotal", async () => {
    const user = userEvent.setup();
    render(
      <BillDialog
        open={true}
        onClose={() => {}}
        suppliers={suppliers}
        bill={undefined}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike/i }));

    const amountInput = screen.getByLabelText(/^amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "75");

    await user.click(screen.getByRole("button", { name: /^add bill$/i }));

    const payload = await savedBill();
    expect(payload).toMatchObject({ kind: "expense", subtotal: 75, supplierId: "SUP-MIKE12345" });
    // A new bill carries no id at all: 0 is never a saved id.
    expect(payload).not.toHaveProperty("id");
    // This dialog never writes payment: a new bill is unpaid and payment is
    // changed only under "Manage payment".
    expect(payload).not.toHaveProperty("paymentStatus");
    expect(payload).not.toHaveProperty("paidAmount");
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("preserves the existing id and supplier when editing a bill", async () => {
    const user = userEvent.setup();
    render(
      <BillDialog
        open={true}
        onClose={() => {}}
        suppliers={suppliers}
        bill={baseBill}
      />,
    );

    const amountInput = screen.getByLabelText(/^amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "100");

    await user.click(screen.getByRole("button", { name: /^update bill$/i }));

    expect(await savedBill()).toMatchObject({ id: "POR-EXISTING", supplierId: "SUP-MIKE12345", subtotal: 100 });
  });

  it("does not leak previous amount state across repeated create opens", async () => {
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
    expect(writes).toEqual([]);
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
    const user = userEvent.setup();
    render(<BillDialog open={true} onClose={() => {}} suppliers={suppliers} bill={baseBill} />);

    expect(screen.queryByRole("switch")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^update bill$/i }));

    const payload = await savedBill();
    expect(payload).not.toHaveProperty("paidAmount");
    expect(payload).not.toHaveProperty("paymentStatus");
  });
});

describe("BillDialog's default date", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // 23:30 on 30 November in Los Angeles is already 1 December in UTC.
  it("is today in the business time zone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T07:30:00Z"));
    const user = userEvent.setup();
    render(inBusiness(<BillDialog open={true} onClose={() => {}} suppliers={suppliers} bill={undefined} />, { timeZone: "America/Los_Angeles" }));

    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike/i }));
    await user.type(screen.getByLabelText(/^amount/i), "75");
    await user.click(screen.getByRole("button", { name: /^add bill$/i }));

    expect(await savedBill()).toMatchObject({ orderDate: "2026-11-30" });
  });
});
