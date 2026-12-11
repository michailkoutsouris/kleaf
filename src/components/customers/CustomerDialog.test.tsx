import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import CustomerDialog from "@/components/customers/CustomerDialog";
// The business country the component sees; a test sets it.
const business = vi.hoisted(() => ({ country: null as string | null }));
// The dialog reads the price lists to offer; none here.
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: undefined, isPending: false }) }));
vi.mock("@/context/BusinessContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/context/BusinessContext")>();
  return { ...actual, useBusiness: () => actual.businessOf({ country: business.country }) };
});

const saveCustomerMock = vi.fn();
const updateCustomerMock = vi.fn();
const toastMock = vi.fn();

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastMock(...args) }));

vi.mock("@/lib/customers-storage", () => ({
  saveCustomer: (...args: unknown[]) => saveCustomerMock(...args),
  updateCustomer: (...args: unknown[]) => updateCustomerMock(...args),
}));

vi.mock("@/hooks/use-tax-settings", () => {
  const settings = {
    taxCodes: [],
    taxGroups: [
      { id: "vat-24", label: { en: "VAT 24%" }, codes: [] },
      { id: "exempt-intra-eu", label: { en: "Intra-Community supply" }, codes: [] },
    ],
    defaultTaxGroup: "vat-24",
  };
  return { useTaxSettings: () => ({ settings, loaded: true, language: "en", wording: (w: Record<string, string>) => w?.en ?? "" }) };
});

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

describe("CustomerDialog local-first submit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    business.country = "GR";
  });

  it("starts a new customer in the business country", async () => {
    const user = userEvent.setup();
    business.country = "DE";
    saveCustomerMock.mockResolvedValue({ id: "CUS-DE0001" });

    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.type(screen.getByLabelText(/full name/i), "Jonas Beispiel");
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    // The phone field's calling-code prefill alone is not a phone number.
    await waitFor(() => expect(saveCustomerMock).toHaveBeenCalledWith(expect.objectContaining({ country: "DEU", phone: null })));
  });

  it("opens an existing customer with their own phone number and keeps it on save", async () => {
    const user = userEvent.setup();
    updateCustomerMock.mockResolvedValue(undefined);
    const customer = {
      id: "CUS-PHONE1",
      customerType: "individual" as const,
      fullName: "Has A Phone",
      phone: "+306900005281",
      country: "GRC",
      customerSince: "2026-01-01T00:00:00.000Z",
      totalPurchases: 0,
      totalVisits: 0,
      averagePurchaseValue: 0,
      customerSegment: "new" as const,
      preferredContactMethod: "email" as const,
      marketingConsent: false,
      isActive: true,
      createdAt: Date.parse("2026-01-01T00:00:00.000Z"),
      updatedAt: Date.parse("2026-01-01T00:00:00.000Z"),
      version: 1,
    };

    // As on the customers page: the dialog is there closed, then opens on a customer.
    const { rerender } = render(<CustomerDialog open={false} onClose={vi.fn()} onSaved={vi.fn()} />);
    rerender(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} customer={customer} />);

    expect(await screen.findByLabelText("Phone")).toHaveValue("+306900005281");
    await user.click(screen.getByRole("button", { name: /update customer/i }));
    await waitFor(() =>
      expect(updateCustomerMock).toHaveBeenCalledWith(expect.objectContaining({ id: "CUS-PHONE1" }), expect.objectContaining({ phone: "+306900005281" })),
    );
  });

  it("refuses an empty name and a malformed email under their own fields, and saves once they are corrected", async () => {
    const user = userEvent.setup();
    saveCustomerMock.mockResolvedValue({ id: "CUS-000001" });

    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.type(screen.getByLabelText("Email"), "not-an-address");
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    const name = screen.getByLabelText(/full name/i);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription("Customer name is required");
    expect(name).toHaveFocus();
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Invalid email format");
    expect(saveCustomerMock).not.toHaveBeenCalled();

    await user.type(name, "Maria Example");
    expect(name).not.toHaveAttribute("aria-invalid");
    await user.clear(screen.getByLabelText("Email"));
    await user.click(screen.getByRole("button", { name: /add customer/i }));
    await waitFor(() => expect(saveCustomerMock).toHaveBeenCalledWith(expect.objectContaining({ fullName: "Maria Example" })));
  });

  it("closes after the local save promise resolves", async () => {
    const user = userEvent.setup();
    let resolveLocalCommit: (value: unknown) => void = () => {};
    saveCustomerMock.mockReturnValue(
      new Promise((resolve) => {
        resolveLocalCommit = resolve;
      }),
    );
    const onClose = vi.fn();

    render(
      <CustomerDialog
        open
        onClose={onClose}
        onSaved={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/full name/i), "Instant Customer");
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    expect(saveCustomerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: "Instant Customer",
      }),
    );
    // While it saves, the button names the pending action and takes no second click.
    const saving = within(screen.getByRole("dialog")).getByRole("button", { name: "Saving…" });
    expect(saving).toBeDisabled();
    expect(saving).toHaveAttribute("aria-busy", "true");
    expect(onClose).not.toHaveBeenCalled();

    resolveLocalCommit({
      id: "CUS-INSTANT1",
      fullName: "Instant Customer",
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("marks a customer tax-exempt by giving them an exempt tax group, else leaves each item's group", async () => {
    const user = userEvent.setup();
    saveCustomerMock.mockResolvedValue({ id: "CUS-EXPORT1", fullName: "Exporter" });
    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/full name/i), "Exporter");
    const taxGroup = screen.getByRole("combobox", { name: "Tax group" });
    expect(taxGroup).toHaveTextContent("Each item's own tax group");
    await user.click(taxGroup);
    await user.click(screen.getByRole("option", { name: "Intra-Community supply" }));
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    await waitFor(() =>
      expect(saveCustomerMock).toHaveBeenCalledWith(expect.objectContaining({ taxGroupId: "exempt-intra-eu" })),
    );
  });

  it("saves an edit on the version the dialog opened with", async () => {
    const user = userEvent.setup();
    updateCustomerMock.mockResolvedValue(undefined);

    render(
      <CustomerDialog
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        customer={{
          id: "CUS-EDIT1",
          customerType: "individual",
          fullName: "Opened At Version Two",
          country: "GRC",
          customerSince: "2026-01-01T00:00:00.000Z",
          totalPurchases: 0,
          totalVisits: 0,
          averagePurchaseValue: 0,
          customerSegment: "new",
          preferredContactMethod: "email",
          marketingConsent: false,
          isActive: true,
          createdAt: Date.parse("2026-01-01T00:00:00.000Z"),
          updatedAt: Date.parse("2026-01-01T00:00:00.000Z"),
          version: 2,
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /update customer/i }));

    await waitFor(() =>
      expect(updateCustomerMock).toHaveBeenCalledWith(
        expect.objectContaining({ id: "CUS-EDIT1", version: 2 }),
        expect.objectContaining({ fullName: "Opened At Version Two" }),
      ),
    );
  });

  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response("[]"));
    vi.stubGlobal("fetch", fetchMock);
    saveCustomerMock.mockResolvedValue({ id: "CUS-TYPED001" });

    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/full name/i), "Maria Example");
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Odos Ermou 42, 2nd floor");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Athens");
    await user.type(screen.getByRole("textbox", { name: "Postal code" }), "105 63");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    expect(saveCustomerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        address: "Odos Ermou 42, 2nd floor",
        city: "Athens",
        postalCode: "105 63",
        country: "GRC",
      }),
    );
    // Only the app's own RPC calls (the price lists); nothing looks the address up.
    for (const [url] of fetchMock.mock.calls) expect(String(url)).toMatch(/^\/api\/rpc\//);
  });
});
