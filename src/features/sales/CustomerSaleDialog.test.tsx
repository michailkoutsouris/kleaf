import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CustomerSaleDialog from "./CustomerSaleDialog";
import { BusinessProvider } from "@/context/BusinessContext";
import { renderInApp } from "@/test/render";
import { saleFixture } from "@/test/sale-fixture";
import { refusal, serveRpc, type RpcFixture } from "@/test/service";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const code = (id: string, rate: number, kind: "standard" | "exempt" = "standard") => ({ id, label: { en: id.toUpperCase() }, rate, kind, note: {}, applyOnTop: false });
/** A business file in euros, taxed with GST and PST, plus an exempt group. */
const SETTINGS: RpcFixture<"settings.getSettings"> = {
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
 * includes it). A sale write answers `saleReply`.
 */
let customers: RpcFixture<"customers.listCustomers"> = [];
let catalog: RpcFixture<"catalog.listCatalogItems"> = [];
let saleReply: Response | null = null;
let service: ReturnType<typeof serveRpc>;
/** Every sale write sent. */
const saleWrites = () => service.sent("customerSales.upsertCustomerSale");
beforeEach(() => {
  customers = [];
  catalog = [];
  saleReply = null;
  service = serveRpc({
    "settings.getSettings": SETTINGS,
    "customers.listCustomers": () => customers,
    "catalog.listCatalogItems": () => catalog,
    "priceLists.getResolvedPrices": ({ customerId, lines }) => ({
      prices: (lines ?? []).map(({ catalogItemId, quantity }) => ({
        catalogItemId: catalogItemId ?? undefined,
        quantity,
        unitPrice: null,
        source: customerId === "CUS-TRADE001" ? "tier" : "default",
        pricesIncludeTax: customerId !== "CUS-TRADE001",
      })),
    }),
    "customerSales.upsertCustomerSale": () => saleReply ?? {},
  });
});

// The business provider reads the served settings, as in the app: the currency comes from there.
const render = (ui: ReactElement) => renderInApp(<BusinessProvider>{ui}</BusinessProvider>);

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
    saleReply = refusal("HTTP_ERROR", "Not enough stock for this sale (in stock / needed): Olive Oil (0 / 1)", 409, {
      key: "Not enough stock for this sale (in stock / needed): {{items}}",
      params: { items: "Olive Oil (0 / 1)" },
    });

    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /record a sale/i })).toBeInTheDocument();
    });
    await pickItem(user, "Olive Oil");
    expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Olive Oil");

    fireEvent.click(screen.getByRole("button", { name: /record a sale/i }));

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

describe("CustomerSaleDialog quick add", () => {
  it("opens the customer form beside the sale, with no conflict card of its own", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
    await user.click(await screen.findByRole("button", { name: "Add customer" }));

    expect(await screen.findByLabelText(/^Full name/)).toBeInTheDocument();
    expect(screen.queryByText("Record changed")).not.toBeInTheDocument();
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
          payments: [{ id: "PAY-AAAA1111", date: "2026-03-03", amount: 32, paymentMethod: "card", reference: null, notes: null }],
          notes: "Paid at the counter",
          items: [{ id: "SLI-AAAA1111", catalogItemId: "PSV-AAAA1111", quantity: 2, unitPrice: 16, discountAmount: 0, lineTotal: 32, notes: "Gift wrap" }],
        })}
      />,
    );

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Customer" })).toHaveTextContent("Maria Buyer"));
    expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Olive Oil");
    // What was paid is listed; its sidecar changes it, not this form.
    expect(screen.getByRole("cell", { name: "Card" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Payment status" })).not.toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /Quantity/ })).toHaveValue(2);
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Paid at the counter");
    // A line saved with a note opens showing it.
    expect(screen.getByRole("textbox", { name: "Item notes" })).toHaveValue("Gift wrap");
  });
});

describe("CustomerSaleDialog on a sale that is paid", () => {
  const paidSale = saleFixture({
    id: "SAL-PAID1111", date: "2026-03-03", amount: 32, currency: "EUR", version: 5,
    payments: [{ id: "PAY-AAAA1111", date: "2026-03-03", amount: 32, paymentMethod: "cash", reference: null, notes: null }],
    items: [{ id: "SLI-PAID1111", catalogItemId: "PSV-AAAA1111", quantity: 2, unitPrice: 16, lineTotal: 32, netAmount: 32 }],
  });
  const openWithQuantity = async (user: ReturnType<typeof userEvent.setup>, quantity: string) => {
    setCustomers([]);
    catalog = [{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }];
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} sale={paidSale} />);
    const field = await screen.findByRole("spinbutton", { name: /Quantity/ });
    await user.clear(field);
    await user.type(field, quantity);
  };

  it("leaves its payments alone when the total goes up, and shows what is then owed", async () => {
    const user = userEvent.setup();
    await openWithQuantity(user, "3");
    expect(amountBeside("Remaining")).toHaveTextContent("€16.00");
    await user.click(screen.getByRole("button", { name: /save|update/i }));
    await waitFor(() => expect(saleWrites()).toHaveLength(1));
    expect(saleWrites()[0]).toMatchObject({ id: "SAL-PAID1111", expectedVersion: 5 });
    expect(saleWrites()[0]).not.toHaveProperty("paymentStatus");
    expect(saleWrites()[0]).not.toHaveProperty("paidAmount");
  });

  it("keeps the items of a sale with goods back, offers no new one, and saves the rest", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    catalog = [{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }];
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} sale={saleFixture({
      ...paidSale, returnedAmount: 16, refundedAmount: 16, paidAmount: 16,
      returns: [{ id: "RET-1", date: "2026-03-05", amount: 16, netAmount: 16, taxAmount: 0, refundAmount: 16, refundMethod: "cash", notes: null, creditNote: null, items: [{ saleItemId: "SLI-PAID1111", quantity: 1, lineTotal: 16, netAmount: 16, taxAmount: 0, damaged: false }] }],
    })} />);
    expect(await screen.findByText(/its items cannot change/)).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /Quantity/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /catalog item/i })).not.toBeInTheDocument();
    expect(amountBeside("Remaining")).toHaveTextContent("€0.00");
    await user.type(screen.getByRole("textbox", { name: "Notes" }), "Called");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saleWrites()).toEqual([expect.objectContaining({ notes: "Called", items: [expect.objectContaining({ id: "SLI-PAID1111", quantity: 2, unitPrice: 16 })] })]));
    expect(saleWrites()[0]).not.toHaveProperty("paymentStatus");
  });

  // Regression: the method it opened with went out with the save, and turned a card payment made beside it into cash.
  it("saves with the method of a payment recorded beside it", async () => {
    const user = userEvent.setup();
    const owed = saleFixture({ ...paidSale, paymentStatus: "partial", paidAmount: 20, payments: [{ ...paidSale.payments[0]!, amount: 20 }] });
    setCustomers([]);
    catalog = [{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }];
    const sales = serveRpc({
      "settings.getSettings": SETTINGS, "customers.listCustomers": () => customers, "catalog.listCatalogItems": () => catalog, "priceLists.getResolvedPrices": () => ({ prices: [] }),
      "customers.getCreditStatus": { currency: "EUR", creditLimit: null, outstanding: 0, available: null, exceeded: false },
      "customerSales.recordPayment": { ...owed, version: 6, paidAmount: 32, paymentStatus: "paid", paymentMethod: "card", payments: [...owed.payments, { id: "PAY-AAAA2222", date: "2026-03-04", amount: 12, paymentMethod: "card", reference: null, notes: null }] },
      "customerSales.upsertCustomerSale": owed,
    } as never);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} sale={owed} />);
    await user.click(screen.getByRole("button", { name: "Payments" }));
    await user.click(await screen.findByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(sales.sent("customerSales.recordPayment")).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sales.sent("customerSales.upsertCustomerSale")).toEqual([expect.objectContaining({ expectedVersion: 6, paymentMethod: "card" })]));
  });

  it("says that the last payment is lowered when the total goes below it, and sends that", async () => {
    const user = userEvent.setup();
    await openWithQuantity(user, "1");
    expect(screen.getByText(/€32\.00 is recorded as paid, which is more than the new total/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /save|update/i }));
    await waitFor(() => expect(saleWrites()).toHaveLength(1));
    expect(saleWrites()[0]).toMatchObject({ paymentStatus: "paid" });
  });
});

describe("CustomerSaleDialog on the sale of a returned rental", () => {
  it("shows what was rented and saves a correction with the line as it is", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    const sale = saleFixture({
      id: "SAL-RENT1111", date: "2026-03-03", amount: 124, currency: "EUR", netAmount: 100, taxAmount: 24, sourceType: "rental_agreement", sourceId: "RNT-AAAA1111",
      items: [{ id: "SLI-RENT1111", catalogItemId: "", name: "Fiat 500, 2 days", quantity: 1, unitPrice: 100, lineTotal: 124, netAmount: 100, taxAmount: 24 }],
    });
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} sale={sale} />);

    await waitFor(() => expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Fiat 500, 2 days"));
    // The total it was saved with, tax included, not one worked out again from the price.
    expect(amountBeside("Line total")).toHaveTextContent("€124.00");
    await user.type(screen.getByRole("textbox", { name: "Notes" }), "Paid by phone");
    await user.click(screen.getByRole("button", { name: /save|update/i }));

    await waitFor(() => expect(saleWrites()).toHaveLength(1));
    expect(saleWrites()[0]).toMatchObject({ id: "SAL-RENT1111", notes: "Paid by phone", items: [{ id: "SLI-RENT1111", quantity: 1, unitPrice: 100 }] });
    expect(saleWrites()[0].items[0].catalogItemId).toBeUndefined();
  });
});

describe("CustomerSaleDialog on the sale of a repair", () => {
  /** A repair's labour of 100 at GST + PST, 10 of its order's discount on it. */
  const labour = saleFixture({
    id: "SAL-REPAIR01", date: "2026-03-03", amount: 90, currency: "EUR", netAmount: 80.36, taxAmount: 9.64, sourceType: "repair_order", sourceId: "ROR-AAAA1111",
    items: [{ id: "SLI-REPAIR01", catalogItemId: "", name: "Labour", quantity: 1, unitPrice: 100, discountAmount: 10, lineTotal: 90, netAmount: 80.36, taxAmount: 9.64, taxGroupId: "gst-pst" }],
  });

  it("works the tax out again when its group is set to Automatic, and says so to the service", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} sale={labour} />);
    await user.click(await openTaxGroup(user));
    await user.click(screen.getByRole("option", { name: "Automatic: GST" }));
    // The same 90, now with the business's GST 5% in it.
    expect(amountBeside("Line total")).toHaveTextContent("€90.00");
    expect(amountBeside("Tax")).toHaveTextContent("€4.29");

    await user.click(screen.getByRole("button", { name: /save|update/i }));
    await waitFor(() => expect(saleWrites()).toHaveLength(1));
    // Null, not left out: a field left out stays as it is stored.
    expect(saleWrites()[0].items[0]).toMatchObject({ id: "SLI-REPAIR01", unitPrice: 100, discountAmount: 10, taxGroupId: null });
  });

  it("goes back to the price and discount it was saved with when its own name is picked again", async () => {
    const user = userEvent.setup();
    setCustomers([]);
    catalog = ([{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 16, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }]);
    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} sale={labour} />);
    await waitFor(() => expect(screen.getByRole("combobox", { name: /Catalog item/ })).toHaveTextContent("Labour"));
    await pickItem(user, "Olive Oil");
    expect(amountBeside("Line total")).toHaveTextContent("€16.00");
    await pickItem(user, "Labour");
    expect(amountBeside("Line total")).toHaveTextContent("€90.00");

    // Picked while it already is the line's name, it leaves a price typed since alone.
    const price = screen.getByLabelText(/^Unit price/);
    await user.clear(price);
    await user.type(price, "80");
    await pickItem(user, "Labour");
    await user.click(screen.getByRole("button", { name: /save|update/i }));
    await waitFor(() => expect(saleWrites()).toHaveLength(1));
    expect(saleWrites()[0].items).toMatchObject([{ id: "SLI-REPAIR01", quantity: 1, unitPrice: 80, discountAmount: 10, taxGroupId: "gst-pst" }]);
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
    await user.click(screen.getByRole("button", { name: /record a sale/i }));

    expect(await screen.findByText("Quantity must be greater than zero")).toBeInTheDocument();
    expect(quantity).toHaveAttribute("aria-invalid", "true");
    expect(quantity).toHaveFocus();
    expect(saleWrites()).toEqual([]);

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
    await user.click(screen.getByRole("button", { name: /record a sale/i }));

    expect(await screen.findByText("Select a catalog item")).toBeInTheDocument();
    expect(saleWrites()).toEqual([]);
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
    await user.click(screen.getByRole("button", { name: /record a sale/i }));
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
    taxGroupId: "gst-pst",
    itemType: "product" as const,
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

    await user.click(screen.getByRole("button", { name: /record a sale/i }));
    await waitFor(() =>
      expect(saleWrites()).toEqual([
        expect.objectContaining({ items: [expect.objectContaining({ catalogItemId: "PSV-WIDGET01", taxGroupId: "exempt" })] }),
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

describe("CustomerSaleDialog by scan", () => {
  const product = (id: string, customName: string, barcode: string | null, defaultPrice: number, isActive = true) =>
    ({ id, customName, barcode, defaultPrice, isActive, categoryCode: "", categoryLabel: "", unitLabel: "pcs" });
  const scan = async (user: ReturnType<typeof userEvent.setup>, code: string) =>
    user.type(await screen.findByRole("textbox", { name: "Scan or type a barcode" }), `${code}{Enter}`);
  const lines = () =>
    screen.getAllByRole("combobox", { name: /Catalog item/ }).map((picker, index) => [
      picker.textContent,
      (screen.getAllByRole("spinbutton", { name: /Quantity/ })[index] as HTMLInputElement).value,
      (screen.getAllByLabelText(/^Unit price/)[index] as HTMLInputElement).value,
    ]);

  beforeEach(() => {
    setCustomers([]);
    catalog = [product("PSV-AAAA1111", "Olive Oil", "5201234567890", 16), product("PSV-BBBB1111", "Vinegar", "4006381333931", 3), product("PSV-CCCC1111", "Old oil", "96385074", 9, false)];
  });

  it("puts a product on the empty line, then adds one for each scan of it, and saves only when asked", async () => {
    const user = userEvent.setup();
    render(<CustomerSaleDialog open onClose={vi.fn()} />);
    await scan(user, "5201234567890");
    await scan(user, "4006381333931");
    await scan(user, "5201234567890");
    expect(lines()).toEqual([["Olive Oil", "2", "16"], ["Vinegar", "1", "3"]]);
    // An inactive product is offered to no new line, by a pick or a scan.
    await scan(user, "96385074");
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Barcode not found" }));
    expect(lines()).toHaveLength(2);
    expect(saleWrites()).toEqual([]);

    await user.click(screen.getByRole("button", { name: /record a sale/i }));
    await waitFor(() => expect(saleWrites()).toEqual([expect.objectContaining({ items: [expect.objectContaining({ catalogItemId: "PSV-AAAA1111", quantity: 2 }), expect.objectContaining({ catalogItemId: "PSV-BBBB1111", quantity: 1 })] })]));
  });

  // Regression: the scan put the line back to one, without a word.
  it("keeps the quantity and the note typed on the empty line, and asks the customer's price for that quantity", async () => {
    const user = userEvent.setup();
    setCustomers([{ id: "CUS-TRADE001", fullName: "Trade buyer" }]);
    service.answer({
      "priceLists.getResolvedPrices": ({ customerId, lines: asked = [] }) => ({
        prices: asked.map((line) => ({ unitPrice: customerId && line.quantity === 5 ? 12 : 16, source: "tier", pricesIncludeTax: true })),
      }),
    });
    render(<CustomerSaleDialog open onClose={vi.fn()} />);
    await user.click(await screen.findByRole("combobox", { name: "Customer" }));
    await user.click(await screen.findByRole("option", { name: "Trade buyer" }));
    const quantity = await screen.findByRole("spinbutton", { name: /Quantity/ });
    await user.clear(quantity);
    await user.type(quantity, "5");
    await user.click(screen.getByRole("button", { name: "Tax group and note" }));
    await user.type(screen.getByRole("textbox", { name: "Item notes" }), "Gift wrap");
    await scan(user, "5201234567890");
    await waitFor(() => expect(lines()).toEqual([["Olive Oil", "5", "12"]]));
    expect(screen.getByRole("textbox", { name: "Item notes" })).toHaveValue("Gift wrap");
    await scan(user, "5201234567890");
    await waitFor(() => expect(lines()).toEqual([["Olive Oil", "6", "16"]]));
  });

  it("takes away what a refused save said about the line it fills", async () => {
    const user = userEvent.setup();
    render(<CustomerSaleDialog open onClose={vi.fn()} />);
    await screen.findByRole("textbox", { name: "Scan or type a barcode" });
    await user.click(screen.getByRole("button", { name: /record a sale/i }));
    expect(await screen.findByText("Select a catalog item")).toBeInTheDocument();
    await scan(user, "5201234567890");
    expect(screen.queryByText("Select a catalog item")).not.toBeInTheDocument();
  });

  // Regression (the quick add): a line that sells a vehicle has no catalog item, and was taken for an empty one.
  it("leaves the line of a rented vehicle alone and adds its own", async () => {
    const user = userEvent.setup();
    const sale = saleFixture({
      id: "SAL-RENT1111", date: "2026-03-03", amount: 124, currency: "EUR", netAmount: 100, taxAmount: 24, sourceType: "rental_agreement", sourceId: "RNT-AAAA1111",
      items: [{ id: "SLI-RENT1111", catalogItemId: "", name: "Fiat 500, 2 days", quantity: 1, unitPrice: 100, lineTotal: 124, netAmount: 100, taxAmount: 24 }],
    });
    render(<CustomerSaleDialog open onClose={vi.fn()} sale={sale} />);
    await scan(user, "5201234567890");
    expect(lines()).toEqual([["Fiat 500, 2 days", "1", "100"], ["Olive Oil", "1", "16"]]);
  });

  it("gives the customer's price to the scanned product's line, for the quantity it is at when the answer comes", async () => {
    const user = userEvent.setup();
    setCustomers([{ id: "CUS-TRADE001", fullName: "Trade buyer" }]);
    // The customer's price of one line, held back until the test lets it go.
    const answers: Array<{ quantity?: number; give: (unitPrice: number) => void }> = [];
    service.answer({
      "priceLists.getResolvedPrices": ({ customerId, lines: asked = [] }) =>
        customerId && asked.length === 1 && asked[0]!.catalogItemId === "PSV-AAAA1111" && !answers.some((one) => one.quantity === asked[0]!.quantity)
          ? new Promise((resolve) => answers.push({ quantity: asked[0]!.quantity, give: (unitPrice) => resolve({ prices: [{ unitPrice, source: "tier", pricesIncludeTax: true }] }) }))
          : { prices: [] },
    });
    render(<CustomerSaleDialog open onClose={vi.fn()} />);
    await user.click(await screen.findByRole("combobox", { name: "Customer" }));
    await user.click(await screen.findByRole("option", { name: "Trade buyer" }));
    await scan(user, "5201234567890");
    await scan(user, "5201234567890");
    await waitFor(() => expect(answers.map((one) => one.quantity)).toEqual([1, 2]));
    // The later answer first: the price for one piece no longer fits the line.
    answers[1]!.give(12);
    await waitFor(() => expect(lines()).toEqual([["Olive Oil", "2", "12"]]));
    answers[0]!.give(14);
    await scan(user, "4006381333931");
    expect(lines()).toEqual([["Olive Oil", "2", "12"], ["Vinegar", "1", "3"]]);
  });
});

describe("CustomerSaleDialog credit warning", () => {
  it("asks the service with the edited sale excluded and displays only its verdict", async () => {
    const user = userEvent.setup();
    setCustomers([{ id: "CUS-AAAA1111", fullName: "Maria Buyer" }]);
    catalog = [{ id: "PSV-AAAA1111", customName: "Olive Oil", defaultPrice: 300, isActive: true, categoryCode: "", categoryLabel: "", unitLabel: "pcs" }];
    const creditService = serveRpc({
      "settings.getSettings": SETTINGS,
      "customers.listCustomers": () => customers,
      "catalog.listCatalogItems": () => catalog,
      "priceLists.getResolvedPrices": () => ({ prices: [] }),
      "customers.getCreditStatus": ({ draftBalance }) => ({
        currency: "EUR",
        creditLimit: 500,
        outstanding: 150,
        available: 350,
        exceeded: (draftBalance ?? 0) > 350,
      }),
    });

    const unpaidSale = saleFixture({
      id: "SAL-EDIT0001",
      customerId: "CUS-AAAA1111",
      customerName: "Maria Buyer",
      date: "2026-03-03",
      amount: 300,
      paymentMethod: "transfer",
      paymentStatus: "unpaid",
      items: [{ id: "SLI-EDIT0001", catalogItemId: "PSV-AAAA1111", quantity: 1, unitPrice: 300, discountAmount: 0, lineTotal: 300 }],
    });

    render(<CustomerSaleDialog open onClose={vi.fn()} onSaved={vi.fn()} sale={unpaidSale} />);
    await waitFor(() =>
      expect(creditService.sent("customers.getCreditStatus")).toContainEqual(
        expect.objectContaining({
          customerId: "CUS-AAAA1111",
          excludeSaleId: "SAL-EDIT0001",
          draftBalance: 300,
          currency: "EUR",
        }),
      ),
    );
    expect(screen.queryByText(/Credit limit warning/)).not.toBeInTheDocument();

    // Raising the draft balance past what remains asks again and displays the server's verdict.
    const quantity = screen.getByRole("spinbutton", { name: /Quantity/ });
    await user.clear(quantity);
    await user.type(quantity, "2");
    expect(await screen.findByText(/Credit limit warning: €150\.00 outstanding of a €500\.00 limit/)).toBeInTheDocument();
  });
});
