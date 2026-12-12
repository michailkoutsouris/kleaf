import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { businessWrapper } from "@/test/business";
import CustomerDialog from "./CustomerDialog";
import type { Customer } from "./customers-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

/**
 * The local service: the business's tax groups, one price list, and a save
 * that answers with `saved` (by default what it was sent). Returns what the
 * dialog sent to an RPC.
 */
function serve(saved?: () => Promise<Response>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const name = url.replace("/api/rpc/", "");
    const args = JSON.parse(String(init?.body ?? "{}"));
    if (name === "customers.upsertCustomer") return saved ? saved() : Response.json({ ...args, version: 1 });
    if (name === "settings.getSettings") {
      return Response.json({
        currency: "EUR",
        taxCodes: [],
        taxGroups: [
          { id: "vat-24", label: { en: "VAT 24%" }, codes: [] },
          { id: "exempt-intra-eu", label: { en: "Intra-Community supply" }, codes: [] },
        ],
        defaultTaxGroup: "vat-24",
      });
    }
    if (name === "priceLists.listPriceLists") return Response.json([{ id: "PLS-WHOLE001", name: "Wholesale", adjustmentPercent: -10, pricesIncludeTax: false, items: [] }]);
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    sent: () => fetchMock.mock.calls.filter(([url]) => url === "/api/rpc/customers.upsertCustomer").map(([, init]) => JSON.parse(String(init?.body))),
  };
}

/** The dialog in a business of `country`, as the app renders it. */
const inBusiness = (country = "GR") => {
  const Business = businessWrapper({ country });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <Business>{children}</Business>
    </QueryClientProvider>
  );
};

afterEach(() => queryClient.clear());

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
    await user.click(screen.getByRole("button", { name: /update customer/i }));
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

    await user.click(screen.getByRole("button", { name: /update customer/i }));

    await waitFor(() =>
      expect(sent()).toEqual([expect.objectContaining({ id: "CUS-EDIT1", expectedVersion: 2, fullName: "Opened At Version Two" })]),
    );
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
});
