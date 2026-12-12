import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render as renderUi, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CustomerSaleDialog from "./CustomerSaleDialog";
import { BusinessProvider } from "@/context/BusinessContext";
import { queryClient } from "@/lib/query-client";
import { saleFixture } from "@/test/sale-fixture";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const code = (id: string, rate: number, kind = "standard") => ({ id, label: { en: id.toUpperCase() }, rate, kind, note: {}, applyOnTop: false });
/** A business file in euros, taxed with GST and PST, plus an exempt group. */
const SETTINGS = {
  version: 1,
  currency: "EUR",
  pricesIncludeTax: true,
  taxCodes: [code("gst", 5), code("pst", 7), code("exempt", 0, "exempt")],
  taxGroups: [
    { id: "gst-pst", label: { en: "GST + PST" }, codes: ["gst", "pst"] },
    { id: "gst", label: { en: "GST" }, codes: ["gst"] },
    { id: "exempt", label: { en: "Exempt" }, codes: ["exempt"] },
  ],
  defaultTaxGroup: "gst",
};

/**
 * The local service: the customers and the catalog to sell from, and the
 * price oracle (the trade buyer's list prices exclude tax; every other price
 * includes it). A sale write answers `saleReply`; every write is kept in `writes`.
 */
let customers: Array<Record<string, unknown>> = [];
let catalog: Array<Record<string, unknown>> = [];
let saleReply: Response | null = null;
let writes: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  customers = [];
  catalog = [];
  saleReply = null;
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      const args = JSON.parse(String(init.body));
      if (rpc === "settings.getSettings") return Response.json(SETTINGS);
      if (rpc === "customers.listCustomers") return Response.json(customers);
      if (rpc === "catalog.listCatalogItems") return Response.json(catalog);
      if (rpc === "priceLists.getResolvedPrices")
        return Response.json({
          prices: (args.lines ?? []).map((line: object) => ({
            ...line,
            unitPrice: null,
            source: args.customerId === "CUS-TRADE001" ? "tier" : "default",
            pricesIncludeTax: args.customerId !== "CUS-TRADE001",
          })),
        });
      if (rpc.includes(".list") || rpc.includes(".get")) return Response.json(rpc.includes(".list") ? [] : null);
      writes.push({ rpc, args });
      return saleReply ?? Response.json(null);
    }),
  );
});
afterEach(() => queryClient.clear());

// The business provider reads the served settings, as in the app: the currency comes from there.
const render = (ui: ReactElement) =>
  renderUi(
    <QueryClientProvider client={queryClient}>
      <BusinessProvider>{ui}</BusinessProvider>
    </QueryClientProvider>,
  );

/** The customers the picker lists. */
const setCustomers = (list: Array<{ id: string; fullName: string; taxGroupId?: string }>) => {
  customers = list.map((customer) => ({
    id: customer.id,
    publicId: customer.id,
    fullName: customer.fullName,
    taxGroupId: customer.taxGroupId,
    createdAt: 0,
  }));
};

describe("CustomerSaleDialog", () => {
  it("surfaces backend stock shortage messages on save", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    catalog = ([
      {
        id: "PSV-AAAA1111",
        templateId: "TPL-AAAA1111",
        customName: "Olive Oil",
        defaultPrice: 16,
        vatRate: 24,
        itemType: "product",
        unitLabel: "pcs",
        isActive: true,
        categoryCode: "5610",
        categoryLabel: "Restaurant services",
        templateName: "Stocked Item",
        isMadeInHouse: false,
        supplierCount: 1,
        compositionType: "none",
        componentCount: 0,
      },
    ]);
    saleReply = Response.json(
      {
        code: "HTTP_ERROR",
        message: "Not enough stock for this sale (in stock / needed): Olive Oil (0 / 1)",
        key: "Not enough stock for this sale (in stock / needed): {{items}}",
        params: { items: "Olive Oil (0 / 1)" },
      },
      { status: 409 },
    );

    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /add sale/i })).toBeInTheDocument();
    });
    await pickItem(user, "Olive Oil");
    expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Olive Oil");

    fireEvent.click(screen.getByRole("button", { name: /add sale/i }));

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "Not enough stock for this sale (in stock / needed): Olive Oil (0 / 1)",
          variant: "destructive",
        }),
      );
    });
  });
});

/** The line's tax group, behind the line's "Tax group and note" button. */
const openTaxGroup = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("button", { name: "Tax group and note" }));
  return screen.findByRole("combobox", { name: "Tax group" });
};

/** A new sale opens on an empty line: pick its item. */
const pickItem = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(await screen.findByRole("combobox", { name: /Catalog item/ }));
  await user.click(await screen.findByRole("option", { name: new RegExp(name) }));
};

/** The amount shown beside a total's label: a line's, or one in the totals under the lines. */
const amountBeside = (label: string) => screen.getByText(label, { selector: "dt, label" }).nextElementSibling;

describe("CustomerSaleDialog editing", () => {
  // The lists arrive after the dialog has the sale: inside a <form>, Radix's
  // native mirror of a Select resets a value whose option is not there yet.
  it("shows the saved customer and item once their lists have loaded", async () => {
    setCustomers([{ id: "CUS-AAAA1111", fullName: "Maria Buyer" }]);
    catalog = ([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    render(
      <CustomerSaleDialog
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        sale={saleFixture({
          id: "SAL-AAAA1111",
          customerId: "CUS-AAAA1111",
          customerName: "Maria Buyer",
          date: "2026-03-03",
          amount: 32,
          paymentMethod: "card",
          notes: "Paid at the counter",
          items: [{ id: "SLI-AAAA1111", catalogItemId: "PSV-AAAA1111", quantity: 2, unitPrice: 16, discountAmount: 0, lineTotal: 32, notes: "Gift wrap" }],
        })}
      />,
    );

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Customer" })).toHaveTextContent("Maria Buyer"));
    expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Olive Oil");
    expect(screen.getByRole("combobox", { name: "Payment method" })).toHaveTextContent("Card");
    expect(screen.getByRole("spinbutton", { name: /Quantity/ })).toHaveValue(2);
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Paid at the counter");
    // A line saved with a note opens showing it.
    expect(screen.getByRole("textbox", { name: "Item notes" })).toHaveValue("Gift wrap");
  });
});

describe("CustomerSaleDialog validation", () => {
  it("says what is wrong under the line's field, focuses it and saves nothing", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    catalog = ([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Olive Oil");

    const quantity = await screen.findByRole("spinbutton", { name: /Quantity/ });
    await user.clear(quantity);
    await user.click(screen.getByRole("button", { name: /add sale/i }));

    expect(await screen.findByText("Quantity must be greater than zero")).toBeInTheDocument();
    expect(quantity).toHaveAttribute("aria-invalid", "true");
    expect(quantity).toHaveFocus();
    expect(writes).toEqual([]);

    // Corrected, the reason goes.
    await user.type(quantity, "2");
    expect(screen.queryByText("Quantity must be greater than zero")).not.toBeInTheDocument();
  });

  it("opens a new sale on an empty line and refuses to save it unpicked", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    catalog = ([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    const picker = await screen.findByRole("combobox", { name: /Catalog item/ });
    expect(picker).not.toHaveTextContent("Olive Oil");
    await user.click(screen.getByRole("button", { name: /add sale/i }));

    expect(await screen.findByText("Select a catalog item")).toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  it("keeps the other lines' errors when a line is removed", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    catalog = ([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Olive Oil");
    await user.click(screen.getByRole("button", { name: "Add line" }));

    // The second line has no item; the first one's quantity is cleared.
    await user.clear(screen.getAllByRole("spinbutton", { name: /Quantity/ })[0]);
    await user.click(screen.getByRole("button", { name: /add sale/i }));
    expect(await screen.findByText("Quantity must be greater than zero")).toBeInTheDocument();
    expect(screen.getByText("Select a catalog item")).toBeInTheDocument();

    // The first line goes: the second line, now first, still says what is wrong with it.
    await user.click(screen.getAllByRole("button", { name: "Remove item" })[0]);
    expect(screen.queryByText("Quantity must be greater than zero")).not.toBeInTheDocument();
    expect(screen.getByText("Select a catalog item")).toBeInTheDocument();
  });
});

describe("CustomerSaleDialog taxes", () => {
  const widget = {
    id: "PSV-WIDGET01",
    templateId: "TPL-WIDGET01",
    customName: "Widget",
    defaultPrice: 11.2,
    vatRate: 12,
    taxGroupId: "gst-pst",
    itemType: "product",
    unitLabel: "pcs",
    isActive: true,
    categoryCode: "",
    categoryLabel: "",
    templateName: "Widget",
  };

  it("offers the business file's tax groups on a line, shows its tax and saves the group picked", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    catalog = ([widget]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Widget");
    const taxGroup = await openTaxGroup(user);
    // 11.20 with GST 5% + PST 7% included: 1.20 of tax.
    expect(taxGroup).toHaveTextContent("Automatic: GST + PST");
    expect(amountBeside("Tax")).toHaveTextContent("€1.20");
    expect(amountBeside("Tax")).toHaveTextContent("€1.20");
    expect(amountBeside("Subtotal")).toHaveTextContent("€10.00");

    await user.click(taxGroup);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Automatic: GST + PST",
      "GST + PST",
      "GST",
      "Exempt",
    ]);
    await user.click(screen.getByRole("option", { name: "Exempt" }));
    expect(amountBeside("Tax")).toHaveTextContent("€0.00");

    await user.click(screen.getByRole("button", { name: /add sale/i }));
    await waitFor(() =>
      expect(writes).toEqual([
        {
          rpc: "customerSales.upsertCustomerSale",
          args: expect.objectContaining({ items: [expect.objectContaining({ catalogItemId: "PSV-WIDGET01", taxGroupId: "exempt" })] }),
        },
      ]),
    );
  });

  it("takes the customer's tax group over the item's", async () => {
    const user = userEvent.setup();
    setCustomers([{ id: "CUS-EXPORT01", fullName: "Exporter", taxGroupId: "exempt" }]);
    catalog = ([widget]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Widget");
    await openTaxGroup(user);
    await user.click(screen.getByRole("combobox", { name: "Customer" }));
    await user.click(await screen.findByRole("option", { name: "Exporter" }));

    expect(screen.getByRole("combobox", { name: "Tax group" })).toHaveTextContent("Automatic: Exempt");
    expect(amountBeside("Tax")).toHaveTextContent("€0.00");
  });

  it("adds the tax to a price from a tax-excluded list, as the price oracle says", async () => {
    const user = userEvent.setup();
    setCustomers([{ id: "CUS-TRADE001", fullName: "Trade buyer" }]);
    catalog = ([widget]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Widget");
    await openTaxGroup(user);
    expect(amountBeside("Line total")).toHaveTextContent("€11.20");
    await user.click(screen.getByRole("combobox", { name: "Customer" }));
    await user.click(await screen.findByRole("option", { name: "Trade buyer" }));

    // 11.20 before tax, with GST 5% (0.56) and PST 7% (0.78) added.
    expect(amountBeside("Subtotal")).toHaveTextContent("€11.20");
    expect(amountBeside("Tax")).toHaveTextContent("€1.34");
    expect(amountBeside("Line total")).toHaveTextContent("€12.54");
  });
});
