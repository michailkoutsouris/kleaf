// Regression tests for the bill form: a typed amount reaches the saved request,
// a reopened dialog does not keep the previous bill's values, and a new bill
// sends no id while an edit keeps its id and string supplier id.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BillDialog from "./BillDialog";
import type { Bill } from "./purchase-orders-storage";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";
import { addDays } from "@/shared/business-dates";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

/** The local service: the suppliers to pick from. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({ "suppliers.listSuppliers": suppliers });
});

/** `ui` in a business that keeps its books in euros (in `timeZone`, if given). */
const render = (ui: ReactElement, timeZone?: string) => renderInApp(ui, { business: { currency: "EUR", timeZone } });
/** Every bill write sent. */
const billWrites = () => service.sent("purchaseOrders.upsertPurchaseOrder");
/** The one bill write, once it is sent. */
const savedBill = async () => {
  await waitFor(() => expect(billWrites()).toHaveLength(1));
  return billWrites()[0];
};

const suppliers: InventorySupplier[] = [
  {
    id: "SUP-MIKE12345",
    name: "mike",
    taxId: "453445353535",
    paymentTerms: "net_15",
    phone: "",
    email: "",
  } as unknown as InventorySupplier,
  {
    id: "SUP-LFST-AAA",
    name: "LFST Test Supplier",
    taxId: "LFST00000000",
    paymentTerms: "custom",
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
  payments: [],
  name: null,
  currency: "EUR",
  updatedAt: 0,
  orderStatus: "draft",
  date: "2026-05-15",
  dueDate: null,
  createdAt: Date.parse("2026-05-15T00:00:00.000Z"),
  version: 1,
};

describe("BillDialog amount-input state transfer", () => {
  it("sends a typed amount as the new expense's subtotal", async () => {
    const user = userEvent.setup();
    render(
      <BillDialog
        open={true}
        onClose={() => {}}
        bill={undefined}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike/i }));

    const amountInput = screen.getByLabelText(/^amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "75");

    await user.click(screen.getByRole("button", { name: /^add expense$/i }));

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
        bill={baseBill}
      />,
    );

    const amountInput = screen.getByLabelText(/^amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "100");

    await user.click(screen.getByRole("button", { name: /^save changes$/i }));

    expect(await savedBill()).toMatchObject({ id: "POR-EXISTING", supplierId: "SUP-MIKE12345", subtotal: 100 });
  });

  it("does not leak previous amount state across repeated create opens", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <BillDialog
        open={true}
        onClose={() => {}}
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
        bill={undefined}
      />,
    );
    rerender(
      <BillDialog
        open={true}
        onClose={() => {}}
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
        bill={undefined}
      />,
    );
    // No supplier, no amount.
    await user.click(screen.getByRole("button", { name: /^add expense$/i }));
    expect(billWrites()).toEqual([]);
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
    render(<BillDialog open={true} onClose={() => {}} bill={baseBill} />);

    expect(screen.queryByRole("switch")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^save changes$/i }));

    const payload = await savedBill();
    expect(payload).not.toHaveProperty("paidAmount");
    expect(payload).not.toHaveProperty("paymentStatus");
  });
});

describe("BillDialog's due date", () => {
  const pickSupplier = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name }));
  };
  const dueDate = () => screen.getByRole("button", { name: "Due date" });
  const add = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(screen.getByLabelText(/^amount/i), "75");
    await user.click(screen.getByRole("button", { name: /^add expense$/i }));
    return savedBill();
  };

  it("follows the supplier's payment terms from the expense's date, and custom terms fill none", async () => {
    const user = userEvent.setup();
    render(<BillDialog open onClose={() => {}} />);
    expect(dueDate()).toHaveTextContent("Pick a date");
    await pickSupplier(user, /^mike/i);
    expect(dueDate()).not.toHaveTextContent("Pick a date");
    await pickSupplier(user, /^LFST/i);
    expect(dueDate()).toHaveTextContent("Pick a date");
    await pickSupplier(user, /^mike/i);

    const sent = await add(user);
    expect(sent.dueDate).toBe(addDays(sent.orderDate!, 15));
  });

  it("keeps a date chosen or cleared by hand when another supplier is picked", async () => {
    const user = userEvent.setup();
    render(<BillDialog open onClose={() => {}} />);
    await pickSupplier(user, /^mike/i);
    await user.click(dueDate());
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await pickSupplier(user, /^LFST/i);
    await pickSupplier(user, /^mike/i);
    expect(dueDate()).toHaveTextContent("Pick a date");
    await user.click(dueDate());
    await user.click(screen.getByRole("button", { name: "Today" }));
    await pickSupplier(user, /^LFST/i);

    const sent = await add(user);
    expect(sent.dueDate).toBe(sent.orderDate);
  });

  it("is never filled in on a saved bill, which keeps its own", async () => {
    const user = userEvent.setup();
    render(<BillDialog open onClose={() => {}} bill={baseBill} />);
    expect(dueDate()).toHaveTextContent("Pick a date");
    await user.click(screen.getByRole("button", { name: /^save changes$/i }));
    expect(await savedBill()).toMatchObject({ dueDate: null });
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
    render(<BillDialog open={true} onClose={() => {}} bill={undefined} />, "America/Los_Angeles");

    await user.click(screen.getByRole("combobox", { name: /supplier/i }));
    await user.click(await screen.findByRole("option", { name: /^mike/i }));
    await user.type(screen.getByLabelText(/^amount/i), "75");
    await user.click(screen.getByRole("button", { name: /^add expense$/i }));

    expect(await savedBill()).toMatchObject({ orderDate: "2026-11-30" });
  });
});
