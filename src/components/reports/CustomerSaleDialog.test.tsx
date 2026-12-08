import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import CustomerSaleDialog from "@/components/reports/CustomerSaleDialog";

const {
  toast,
  customerRows,
  getCatalogItems,
  saveCustomerSale,
  updateCustomerSale,
} = vi.hoisted(() => ({
  toast: vi.fn(),
  // The customer picker's list, as customers.listCustomers returns it.
  customerRows: { list: [] as Array<Record<string, unknown>> },
  getCatalogItems: vi.fn(),
  saveCustomerSale: vi.fn(),
  updateCustomerSale: vi.fn(),
}));

// The price oracle: the trade buyer's list prices exclude tax; every other price includes it.
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (fnRef: unknown, args: { customerId?: string; lines?: Array<{ catalogItemId?: string; quantity: number }> }) => ({
    data:
      String(fnRef) === "customers.listCustomers"
        ? customerRows.list
        : String(fnRef) === "priceLists.getResolvedPrices"
        ? {
            prices: (args.lines ?? []).map((line) => ({
              ...line,
              unitPrice: null,
              source: args.customerId === "CUS-TRADE001" ? "tier" : "default",
              pricesIncludeTax: args.customerId !== "CUS-TRADE001",
            })),
          }
        : undefined,
  }),
}));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({
    currencyCode: "EUR",
  }),
}));

// A business file taxed with GST and PST, plus an exempt group.
vi.mock("@/hooks/use-tax-settings", async () => {
  const engine = await vi.importActual<typeof import("@/shared/tax-engine")>("@/shared/tax-engine");
  const code = (id: string, rate: number, kind: import("@/shared/tax-engine").TaxKind = "standard") => ({ id, label: { en: id.toUpperCase() }, rate, kind, note: {}, applyOnTop: false });
  const settings: import("@/shared/tax-engine").TaxSettings = {
    taxCodes: [code("gst", 5), code("pst", 7), code("exempt", 0, "exempt")],
    taxGroups: [
      { id: "gst-pst", label: { en: "GST + PST" }, codes: ["gst", "pst"] },
      { id: "gst", label: { en: "GST" }, codes: ["gst"] },
      { id: "exempt", label: { en: "Exempt" }, codes: ["exempt"] },
    ],
    defaultTaxGroup: "gst",
  };
  return {
    useTaxSettings: () => ({
      settings,
      pricesIncludeTax: true,
      loaded: true,
      language: "en",
      wording: (w: Record<string, string>) => w?.en ?? "",
      groupLabel: (id: string | null) => settings.taxGroups.find((group) => group.id === id)?.label.en ?? "No tax",
      lineTaxes: (amount: number, pricesIncludeTax: boolean, ...groups: Array<string | null | undefined>) =>
        engine.computeLineTaxes(settings, { amount: engine.roundMoney(amount), pricesIncludeTax, taxGroupId: engine.lineTaxGroupId(settings, ...groups) }),
    }),
  };
});

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>("@/lib/storage");
  return {
    ...actual,
    getCatalogItems,
    saveCustomerSale,
    updateCustomerSale,
  };
});

/** The customers the picker lists. */
const setCustomers = (list: Array<{ id: string; full_name: string; tax_group_id?: string }>) => {
  customerRows.list = list.map((customer) => ({
    publicId: customer.id,
    fullName: customer.full_name,
    taxGroupId: customer.tax_group_id,
    createdAt: 0,
  }));
};

describe("CustomerSaleDialog", () => {
  it("surfaces backend stock shortage messages on save", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    getCatalogItems.mockResolvedValue([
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
        managedFromInventory: true,
        linkedInventoryItemId: "ITM-AAAA1111",
        linkedInventoryItemName: "Olive Oil",
        isMadeInHouse: false,
        supplierCount: 1,
        compositionType: "none",
        componentCount: 0,
      },
    ]);
    saveCustomerSale.mockRejectedValue(
      new Error("Insufficient stock for sale: Olive Oil: 0.000 available, 1.000 required"),
    );

    render(
      <CustomerSaleDialog
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /add sale/i })).toBeInTheDocument();
    });
    await pickItem(user, "Olive Oil");
    expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Olive Oil");

    fireEvent.click(screen.getByRole("button", { name: /add sale/i }));

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description:
            "Insufficient stock for sale: Olive Oil: 0.000 available, 1.000 required",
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

/** The amount shown beside a summary label. */
const amountBeside = (label: string) => screen.getByText(label).nextElementSibling;

describe("CustomerSaleDialog editing", () => {
  // The lists arrive after the dialog has the sale: inside a <form>, Radix's
  // native mirror of a Select resets a value whose option is not there yet.
  it("shows the saved customer and item once their lists have loaded", async () => {
    setCustomers([{ id: "CUS-AAAA1111", full_name: "Maria Buyer" }]);
    getCatalogItems.mockResolvedValue([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    render(
      <CustomerSaleDialog
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        sale={{
          id: "SAL-AAAA1111",
          customerId: "CUS-AAAA1111",
          customerName: "Maria Buyer",
          date: "2026-03-03",
          amount: 32,
          paymentMethod: "card",
          notes: "Paid at the counter",
          items: [{ id: "SLI-AAAA1111", catalogItemId: "PSV-AAAA1111", quantity: 2, unitPrice: 16, discountAmount: 0, lineTotal: 32, notes: "Gift wrap" }],
        }}
      />,
    );

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Customer" })).toHaveTextContent("Maria Buyer"));
    expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Olive Oil");
    expect(screen.getByRole("combobox", { name: "Payment Method" })).toHaveTextContent("Card");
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
    getCatalogItems.mockResolvedValue([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    saveCustomerSale.mockClear();
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Olive Oil");

    const quantity = await screen.findByRole("spinbutton", { name: /Quantity/ });
    await user.clear(quantity);
    await user.click(screen.getByRole("button", { name: /add sale/i }));

    expect(await screen.findByText("Quantity must be greater than zero")).toBeInTheDocument();
    expect(quantity).toHaveAttribute("aria-invalid", "true");
    expect(quantity).toHaveFocus();
    expect(saveCustomerSale).not.toHaveBeenCalled();

    // Corrected, the reason goes.
    await user.type(quantity, "2");
    expect(screen.queryByText("Quantity must be greater than zero")).not.toBeInTheDocument();
  });

  it("opens a new sale on an empty line and refuses to save it unpicked", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    getCatalogItems.mockResolvedValue([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    saveCustomerSale.mockClear();
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    const picker = await screen.findByRole("combobox", { name: /Catalog item/ });
    await waitFor(() => expect(getCatalogItems).toHaveBeenCalled());
    expect(picker).not.toHaveTextContent("Olive Oil");
    await user.click(screen.getByRole("button", { name: /add sale/i }));

    expect(await screen.findByText("Select a catalog item")).toBeInTheDocument();
    expect(saveCustomerSale).not.toHaveBeenCalled();
  });

  it("keeps the other lines' errors when a line is removed", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    getCatalogItems.mockResolvedValue([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Olive Oil");
    await user.click(screen.getByRole("button", { name: "Add item" }));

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

  beforeAll(() => {
    Object.assign(HTMLElement.prototype, {
      hasPointerCapture: () => false,
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
      scrollIntoView: () => {},
    });
  });

  it("offers the business file's tax groups on a line, shows its tax and saves the group picked", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    getCatalogItems.mockResolvedValue([widget]);
    saveCustomerSale.mockResolvedValue(undefined);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Widget");
    const taxGroup = await openTaxGroup(user);
    // 11.20 with GST 5% + PST 7% included: 1.20 of tax.
    expect(taxGroup).toHaveTextContent("Automatic: GST + PST");
    expect(amountBeside("Tax")).toHaveTextContent("€1.20");
    expect(amountBeside("Total tax")).toHaveTextContent("€1.20");
    expect(amountBeside("Net")).toHaveTextContent("€10.00");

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
      expect(saveCustomerSale).toHaveBeenCalledWith(
        expect.objectContaining({ items: [expect.objectContaining({ catalogItemId: "PSV-WIDGET01", taxGroupId: "exempt" })] }),
      ),
    );
  });

  it("takes the customer's tax group over the item's", async () => {
    const user = userEvent.setup();
    setCustomers([{ id: "CUS-EXPORT01", full_name: "Exporter", tax_group_id: "exempt" }]);
    getCatalogItems.mockResolvedValue([widget]);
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
    setCustomers([{ id: "CUS-TRADE001", full_name: "Trade buyer" }]);
    getCatalogItems.mockResolvedValue([widget]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);
    await pickItem(user, "Widget");
    await openTaxGroup(user);
    expect(amountBeside("Line total")).toHaveTextContent("€11.20");
    await user.click(screen.getByRole("combobox", { name: "Customer" }));
    await user.click(await screen.findByRole("option", { name: "Trade buyer" }));

    // 11.20 before tax, with GST 5% (0.56) and PST 7% (0.78) added.
    expect(amountBeside("Net")).toHaveTextContent("€11.20");
    expect(amountBeside("Total tax")).toHaveTextContent("€1.34");
    expect(amountBeside("Line total")).toHaveTextContent("€12.54");
  });
});
