import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { appWrapper } from "@/test/render";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { refusal, serveRpc } from "@/test/service";
import { toast } from "@/lib/toast";
import CustomerDialog from "./CustomerDialog";
import type { Customer } from "./customers-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

/**
 * The local service: the business's tax groups, one price list, and a save
 * that answers with `saved` (by default what it was sent). Returns what the
 * dialog sent to an RPC.
 */
function serve(saved?: () => Promise<Response>) {
  const service = serveRpc({
    "customers.upsertCustomer": (args) => (saved ? saved() : ({ ...args, version: 1 } as never)),
    "settings.getSettings": {
      currency: "EUR",
      taxCodes: [],
      taxGroups: [
        { id: "vat-24", label: { en: "VAT 24%" }, codes: [] },
        { id: "exempt-intra-eu", label: { en: "Intra-Community supply" }, codes: [] },
      ],
      defaultTaxGroup: "vat-24",
    },
    "priceLists.listPriceLists": [{ id: "PLS-WHOLE001", name: "Wholesale", adjustmentPercent: -10, pricesIncludeTax: false, items: [] }],
  });
  return { fetchMock: service.fetch, sent: () => service.sent("customers.upsertCustomer") };
}

/** The dialog in a business of `country`, as the app renders it. */
const inBusiness = (country = "GR") => appWrapper({ country });

describe("CustomerDialog submit", () => {
  it("starts a new customer in the business country", async () => {
    const user = userEvent.setup();
    const { sent } = serve();

    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper: inBusiness("DE") });
    await user.type(screen.getByLabelText(/full name/i), "Jonas Beispiel");
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    // The phone field's calling-code prefill alone is not a phone number.
    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ country: "DEU" })]));
    expect(sent()[0]).not.toHaveProperty("phone");
  });

  it("opens an existing customer with their own phone number and keeps it on save", async () => {
    const user = userEvent.setup();
    const { sent } = serve();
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
      createdAt: Date.parse("2026-01-01T00:00:00.000Z"),
      updatedAt: Date.parse("2026-01-01T00:00:00.000Z"),
      version: 1,
    } as Customer;

    // As on the customers page: the dialog is there closed, then opens on a customer.
    const { rerender } = render(<CustomerDialog open={false} onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper: inBusiness() });
    rerender(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} customer={customer} />);

    expect(await screen.findByLabelText("Phone")).toHaveValue("+306900005281");
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ id: "CUS-PHONE1", phone: "+306900005281" })]));
  });

  it("refuses an empty name and a malformed email under their own fields, and saves once they are corrected", async () => {
    const user = userEvent.setup();
    const { sent } = serve();

    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper: inBusiness() });
    await user.type(screen.getByLabelText("Email"), "not-an-address");
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    const name = screen.getByLabelText(/full name/i);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription("Customer name is required");
    expect(name).toHaveFocus();
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Invalid email format");
    expect(sent()).toEqual([]);

    await user.type(name, "Maria Example");
    expect(name).not.toHaveAttribute("aria-invalid");
    await user.clear(screen.getByLabelText("Email"));
    await user.click(screen.getByRole("button", { name: /add customer/i }));
    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ fullName: "Maria Example" })]));
  });

  it("closes once the service has saved", async () => {
    const user = userEvent.setup();
    let answer: (response: Response) => void = () => {};
    const { sent } = serve(() => new Promise((resolve) => (answer = resolve)));
    const onClose = vi.fn();

    render(<CustomerDialog open onClose={onClose} onSaved={vi.fn()} />, { wrapper: inBusiness() });

    await user.type(screen.getByLabelText(/full name/i), "Instant Customer");
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ fullName: "Instant Customer" })]));
    // While it saves, the button keeps its label, shows the spinner and takes no second click.
    const saving = within(screen.getByRole("dialog")).getByRole("button", { name: /add customer/i });
    expect(saving).toBeDisabled();
    expect(saving).toHaveAttribute("aria-busy", "true");
    expect(onClose).not.toHaveBeenCalled();

    answer(Response.json({ id: "CUS-INSTANT1", fullName: "Instant Customer", version: 1 }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("marks a customer tax-exempt by giving them an exempt tax group, else leaves each item's group", async () => {
    const user = userEvent.setup();
    const { sent } = serve();
    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper: inBusiness() });

    await user.type(screen.getByLabelText(/full name/i), "Exporter");
    const taxGroup = await screen.findByRole("combobox", { name: "Tax group" });
    expect(taxGroup).toHaveTextContent("Each item's own tax group");
    await user.click(taxGroup);
    await user.click(screen.getByRole("option", { name: "Intra-Community supply" }));
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ taxGroupId: "exempt-intra-eu" })]));
  });

  it("offers the business's price lists and saves the one chosen", async () => {
    const user = userEvent.setup();
    const { sent } = serve();
    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper: inBusiness() });

    await user.type(screen.getByLabelText(/full name/i), "Trade Buyer");
    await user.click(screen.getByRole("combobox", { name: "Price list" }));
    await user.click(await screen.findByRole("option", { name: /Wholesale/ }));
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ priceListId: "PLS-WHOLE001" })]));
  });

  it("saves an edit on the version the dialog opened with", async () => {
    const user = userEvent.setup();
    const { sent } = serve();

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
          createdAt: Date.parse("2026-01-01T00:00:00.000Z"),
          updatedAt: Date.parse("2026-01-01T00:00:00.000Z"),
          version: 2,
        } as Customer}
      />,
      { wrapper: inBusiness() },
    );

    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(sent()).toEqual([expect.objectContaining({ id: "CUS-EDIT1", expectedVersion: 2, fullName: "Opened At Version Two" })]),
    );
  });

  it("clears a field the owner empties instead of saving the old value again", async () => {
    const user = userEvent.setup();
    const { sent } = serve();
    const customer = {
      id: "CUS-CLEAR1",
      customerType: "individual" as const,
      fullName: "Has An Email",
      email: "old@example.com",
      notes: "Old note",
      country: "GRC",
      customerSince: "2026-01-01T00:00:00.000Z",
      totalPurchases: 0,
      totalVisits: 0,
      averagePurchaseValue: 0,
      customerSegment: "new" as const,
      preferredContactMethod: "phone" as const,
      marketingConsent: false,
      createdAt: Date.parse("2026-01-01T00:00:00.000Z"),
      updatedAt: Date.parse("2026-01-01T00:00:00.000Z"),
      version: 1,
    } as Customer;

    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} customer={customer} />, { wrapper: inBusiness() });
    await user.clear(await screen.findByLabelText(/^email/i));
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).not.toHaveProperty("email");
    expect(sent()[0]).toEqual(expect.objectContaining({ notes: "Old note" }));
  });

  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    const { fetchMock, sent } = serve();

    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper: inBusiness() });

    await user.type(screen.getByLabelText(/full name/i), "Maria Example");
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Odos Ermou 42, 2nd floor");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Athens");
    await user.type(screen.getByRole("textbox", { name: "Postal code" }), "105 63");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    await waitFor(() =>
      expect(sent()).toEqual([
        expect.objectContaining({ address: "Odos Ermou 42, 2nd floor", city: "Athens", postalCode: "105 63", country: "GRC" }),
      ]),
    );
    // Only the app's own RPC calls; nothing looks the address up.
    for (const [url] of fetchMock.mock.calls) expect(String(url)).toMatch(/^\/api\/rpc\//);
  });

  it("handles VERSION_CONFLICT itself: keeps the draft, reapplies at currentVersion, toasts and closes", async () => {
    const user = userEvent.setup();
    vi.mocked(toast).mockClear();
    let calls = 0;
    const { sent } = serve(async () => {
      calls += 1;
      if (calls === 1) {
        return refusal("VERSION_CONFLICT", "The record changed since it was loaded.", 409, {
          details: { expectedVersion: 2, currentVersion: 5, current: { publicId: "CUS-CONFLICT", version: 5, deletedAt: null } },
        });
      }
      return Response.json({ id: "CUS-CONFLICT", fullName: "Maria Revised", version: 6 });
    });
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const customer = {
      id: "CUS-CONFLICT",
      customerType: "individual",
      fullName: "Maria Original",
      country: "GRC",
      customerSince: "2026-01-01T00:00:00.000Z",
      totalPurchases: 0,
      totalVisits: 0,
      averagePurchaseValue: 0,
      customerSegment: "new",
      preferredContactMethod: "email",
      marketingConsent: false,
      createdAt: Date.parse("2026-01-01T00:00:00.000Z"),
      updatedAt: Date.parse("2026-01-01T00:00:00.000Z"),
      version: 2,
    } as Customer;

    render(<CustomerDialog open onClose={onClose} onSaved={onSaved} customer={customer} />, { wrapper: inBusiness() });
    const nameInput = screen.getByLabelText(/full name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Maria Revised");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    const alert = await screen.findByRole("alertdialog", { name: "Record changed" });
    expect(within(alert).getByText(/Current version/)).toHaveTextContent("5");
    expect(onClose).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();

    await holdToConfirm(within(alert).getByRole("button", { name: /Hold to reapply changes/ }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(sent().map((a) => ({ expectedVersion: a.expectedVersion, fullName: a.fullName }))).toEqual([
      { expectedVersion: 2, fullName: "Maria Revised" },
      { expectedVersion: 5, fullName: "Maria Revised" },
    ]);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Changes saved", description: "Customer: Maria Revised" }));
  });
});
