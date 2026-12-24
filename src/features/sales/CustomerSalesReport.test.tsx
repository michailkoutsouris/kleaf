import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import CustomerSalesReport from "./CustomerSalesReport";
import { setLanguage } from "@/lib/i18n";
import type { Customer } from "@/features/customers/customers-storage";
import type { CustomerSaleRecord } from "./sales-storage";
import { saleFixture } from "@/test/sale-fixture";


const CUSTOMERS_FIXTURES = [
  {
    id: "CUS-AAAABBBB",
    customerType: "business",
    fullName: "Alice Doe",
    companyName: "Acme SA",
    taxId: null,
    taxOffice: null,
    email: null,
    phone: null,
    address: null,
    city: null,
    postalCode: null,
    country: "GRC",
    customerSince: "2025-01-01",
    lastPurchaseDate: null,
    totalPurchases: 0,
    totalVisits: 0,
    averagePurchaseValue: 0,
    customerSegment: "regular",
    preferredContactMethod: "email",
    marketingConsent: false,
    notes: null,
    createdAt: Date.parse("2025-01-01T00:00:00.000Z"),
    updatedAt: Date.parse("2025-01-01T00:00:00.000Z"),
    version: 1,
  },
] as Customer[];

const SALES_FIXTURES: CustomerSaleRecord[] = [
  saleFixture({
    id: "SAL-AAAABBBB",
    customerId: "CUS-AAAABBBB",
    customerName: "Acme SA",
    customerOtherName: "Alice Doe",
    date: "2026-03-03",
    amount: 120,
    paymentMethod: "cash",
    notes: "Morning sale",
    items: [
      {
        id: "SLI-AAAABBBB",
        catalogItemId: "ITM-AAAABBBB",
        quantity: 2,
        unitPrice: 50,
        discountAmount: 0,
        lineTotal: 120,
        netAmount: 100,
        taxAmount: 20,
        taxGroupId: "vat-20",
        taxes: [
          { code: "vat-20", label: { en: "VAT 20%" }, rate: 20, kind: "standard", note: {}, applyOnTop: false, amount: 20 },
          { code: "eco", label: { en: "Eco levy" }, rate: 0, kind: "exempt", note: { en: "Exempt under the eco scheme" }, applyOnTop: false, amount: 0 },
        ],
        name: "Premium oil filter",
        unitLabel: "pcs",
      },
    ],
  }),
];

describe("CustomerSalesReport", () => {
  it("shows a sale's notes in its row, in their own column, with nothing to click", () => {
    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={SALES_FIXTURES}
      />,
    );

    expect(screen.getByText("Morning sale")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Notes" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
  });

  it("words a sale another record made, in the window's language, where its note would show", () => {
    const fromQuote = { ...SALES_FIXTURES[0], notes: undefined, sourceType: "quote" as const, sourceId: "QUO-AAAABBBB" };
    setLanguage("el");
    render(<CustomerSalesReport customers={CUSTOMERS_FIXTURES} sales={[fromQuote]} />);

    expect(screen.getByText("Από την προσφορά QUO-AAAABBBB")).toBeInTheDocument();
  });

  it("exposes the send for invoicing row action when provided", async () => {
    const user = userEvent.setup();
    const onSendForInvoicing = vi.fn();

    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={SALES_FIXTURES}
        onSendForInvoicing={onSendForInvoicing}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Send for invoicing" }),
    );

    expect(onSendForInvoicing).toHaveBeenCalledWith(SALES_FIXTURES[0]);
  });

  it("keeps a sale's rarer actions behind one More actions button", async () => {
    const user = userEvent.setup();
    const onMoreActions = vi.fn();

    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={SALES_FIXTURES}
        onEditSale={vi.fn()}
        onSendForInvoicing={vi.fn()}
        moreActions={(sale) => (
          <button type="button" onClick={() => onMoreActions(sale)}>
            More actions
          </button>
        )}
      />,
    );

    // Three row actions at most: nothing else sits in the row.
    expect(screen.queryByRole("button", { name: "Delete sale" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(onMoreActions).toHaveBeenCalledWith(SALES_FIXTURES[0]);
  });

  it("marks only a sale that is still owed", () => {
    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={[SALES_FIXTURES[0], { ...SALES_FIXTURES[0], id: "SAL-AAAABBBC", paymentStatus: "unpaid" }]}
      />,
    );

    expect(screen.getAllByText("Unpaid")).toHaveLength(1);
    expect(screen.queryByText("Paid")).not.toBeInTheDocument();
  });

  it("has a column for what came back only when something did, free goods too, and on the line that did", async () => {
    const { rerender } = render(<CustomerSalesReport customers={CUSTOMERS_FIXTURES} sales={SALES_FIXTURES} />);
    expect(screen.queryByRole("columnheader", { name: "Returned" })).not.toBeInTheDocument();
    const returned = saleFixture({
      ...SALES_FIXTURES[0], returnedAmount: 16, refundedAmount: 16, paidAmount: 16,
      returns: [{ id: "RET-1", date: "2026-03-05", amount: 16, netAmount: 16, taxAmount: 0, refundAmount: 16, refundMethod: "cash", notes: null, creditNote: null, items: [{ saleItemId: "SLI-AAAABBBB", quantity: 1, lineTotal: 16, netAmount: 16, taxAmount: 0, damaged: false }] }],
    });
    const free = { ...returned, id: "SAL-FREE0000", returnedAmount: 0, returns: [{ ...returned.returns[0]!, amount: 0 }] };
    rerender(<CustomerSalesReport customers={CUSTOMERS_FIXTURES} sales={[returned, free, { ...SALES_FIXTURES[0]!, id: "SAL-KEPT0000" }]} />);
    expect(screen.getByRole("columnheader", { name: "Returned" })).toBeInTheDocument();
    expect(screen.getByText("SAL-AAAABBBB").closest("tr")).toHaveTextContent(/-.?16[.,]00/);
    expect(screen.getByText("SAL-FREE0000").closest("tr")).toHaveTextContent(/120[.,]00[^-]*0[.,]00/);
    expect(screen.getByRole("button", { name: /Returned/ })).toBeInTheDocument();
    await userEvent.setup().click(within(screen.getByText("SAL-AAAABBBB").closest("tr")!).getAllByRole("button")[0]!);
    expect(await screen.findByText("Returned: 1")).toBeInTheDocument();
  });

  it("expands a sale into its product line table from the leading control", async () => {
    const user = userEvent.setup();

    render(
      <CustomerSalesReport
        customers={CUSTOMERS_FIXTURES}
        sales={SALES_FIXTURES}
      />,
    );

    const expandButton = screen.getByRole("button", { name: "Show details" });
    expect(expandButton).toHaveAttribute("aria-expanded", "false");
    expect(expandButton.closest("td")).not.toHaveAttribute("data-dt-pinned");

    await user.click(expandButton);

    expect(
      screen.getByRole("button", { name: "Hide details" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("columnheader", { name: "Item" })).toBeInTheDocument();
    expect(screen.getByText("Premium oil filter")).toBeInTheDocument();
    expect(screen.getByText("ITM-AAAABBBB")).toBeInTheDocument();
    // The line's taxes as it was saved with them, with any printed note.
    expect(screen.getByRole("columnheader", { name: "Tax" })).toBeInTheDocument();
    expect(screen.getByText("VAT 20% · Eco levy: Exempt under the eco scheme")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide details" }));

    expect(screen.queryByText("Premium oil filter")).not.toBeInTheDocument();
  });

  it("words a repair order's free-text line with no description as repair work", async () => {
    const user = userEvent.setup();
    const [sale] = SALES_FIXTURES;
    const fromRepair = {
      ...sale,
      sourceType: "repair_order" as const,
      sourceId: "ROR-AAAABBBB",
      items: [{ ...sale.items![0], catalogItemId: "", name: null, notes: null }],
    };
    render(<CustomerSalesReport customers={CUSTOMERS_FIXTURES} sales={[fromRepair]} />);

    await user.click(screen.getByRole("button", { name: "Show details" }));

    expect(screen.getByText("Repair work")).toBeInTheDocument();
    expect(screen.queryByText("Catalog item")).not.toBeInTheDocument();
  });
});
