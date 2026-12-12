import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { quickCreate } from "@/lib/modules";
import type { Customer } from "@/features/customers/customers-storage";
import type { CustomerSaleRecord } from "./sales-storage";

const useRpcQueryMock = vi.fn();
const deleteCustomerSaleMock = vi.fn();
const toastSpy = vi.fn();

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

vi.mock("./sales-storage", async () => {
  const actual = await vi.importActual<typeof import("./sales-storage")>(
    "./sales-storage",
  );

  return {
    ...actual,
    deleteCustomerSale: (...args: unknown[]) => deleteCustomerSaleMock(...args),
  };
});

vi.mock("./CustomerSaleDialog", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Sale form" /> : null),
}));

vi.mock("@/components/ServicePageShell", () => ({
  ServicePageShell: ({
    metrics,
    children,
    state,
  }: {
    breadcrumbs?: ReactNode;
    title?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    metrics?: ReactNode;
    children?: ReactNode;
    state?: string;
  }) => (
    <div>
      {state === "loading" ? <div data-testid="service-page-skeleton" /> : null}
      {state === "error" ? <p>Unable to load data. Please try again.</p> : null}
      {!state || state === "ready" ? (
        <>
          {metrics}
          {children}
        </>
      ) : null}
    </div>
  ),
}));

import SalesService from "./SalesService";
import { saleFixture } from "@/test/sale-fixture";

/** A line of label and value, as one element's whole text (the label is bold, the value beside it). */
const line = (text: string) => (_: string, element: Element | null) => element?.tagName === "DIV" && element.textContent === text;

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
    customerName: "Alice Doe",
    companyName: "Acme SA",
    date: "2026-03-03",
    amount: 120,
    paymentMethod: "cash",
    notes: "Morning sale",
    items: [],
  }),
  saleFixture({
    id: "SAL-AAAABBBC",
    customerId: "CUS-AAAABBBB",
    customerName: "Alice Doe",
    companyName: "Acme SA",
    date: "2026-03-02",
    amount: 80,
    paymentMethod: "transfer",
    notes: "Second sale",
    items: [],
  }),
  saleFixture({
    id: "SAL-AAAABBBD",
    customerId: null,
    customerName: "",
    companyName: "",
    date: "2026-03-01",
    amount: 250,
    paymentMethod: "card",
    notes: "Walk-in",
    items: [],
  }),
];

// The server's figures for SALES_FIXTURES (service/src/routes/pageData.ts): the page shows them as sent.
const quarter = (n: number) => ({ quarter: n, lines: 0, net: 0, vat: 0, gross: 0, days: [] as Array<{ date: string; total: number }> });
const SERVER_FIGURES = {
  metrics: { customersWithSales: 1, totalRevenue: 450, totalTransactions: 3, averageTransaction: 150 },
  vat: { year: 2026, quarters: [quarter(1), quarter(2), quarter(3), quarter(4)] },
};

describe("/operations/sales", () => {
  beforeEach(() => {
    useRpcQueryMock.mockReset();
    deleteCustomerSaleMock.mockReset();
    toastSpy.mockReset();

    deleteCustomerSaleMock.mockResolvedValue(undefined);

    useRpcQueryMock.mockReturnValue({
      data: {
        customers: CUSTOMERS_FIXTURES,
        sales: SALES_FIXTURES,
        ...SERVER_FIGURES,
      },
    });
  });

  it("opens a new sale's form when reached through Record a sale (the palette, the dashboard)", async () => {
    const { to, state } = quickCreate("sale");
    render(
      <MemoryRouter initialEntries={[{ pathname: to, state }]}>
        <SalesService />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("dialog", { name: "Sale form" })).toBeInTheDocument();
  });

  it("shows key report metrics from sales data", async () => {
    render(<SalesService />, { wrapper: MemoryRouter });

    expect(await screen.findByText("Customers with Sales")).toBeInTheDocument();
    expect(screen.getByText("£450.00")).toBeInTheDocument();
    expect(screen.getByText("£150.00")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("shows the quarter's tax as the server added it up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-15T12:00:00Z"));
    const line = (lineTotal: number, netAmount: number, taxAmount: number) => ({
      catalogItemId: "PSV-AAAABBBB",
      quantity: 1,
      unitPrice: lineTotal,
      discountAmount: 0,
      lineTotal,
      netAmount,
      taxAmount,
    });
    useRpcQueryMock.mockReturnValue({
      data: {
        customers: CUSTOMERS_FIXTURES,
        sales: [
          // GST + PST backed out of 11.20, and an exempt line.
          { ...SALES_FIXTURES[0], amount: 61.2, items: [line(11.2, 10, 1.2), line(50, 50, 0)] },
        ],
        ...SERVER_FIGURES,
        // The server's sums of the lines as saved (service/tests/local/reports-page.test.ts checks them).
        vat: { year: 2026, quarters: [{ ...quarter(1), lines: 2, net: 60, vat: 1.2, gross: 61.2, days: [{ date: "2026-03-01", total: 61.2 }] }, quarter(2), quarter(3), quarter(4)] },
      },
    });

    render(<SalesService />, { wrapper: MemoryRouter });

    // The quarter's tax is a tab away from the ledger.
    await userEvent.setup().click(screen.getByRole("tab", { name: "Tax summary" }));
    expect(screen.getByText("VAT collected").closest(".kleaf-metric-tile")).toHaveTextContent("£1.20");
    expect(screen.getByText("Net sales").closest(".kleaf-metric-tile")).toHaveTextContent("£60.00");
    expect(screen.getByText("Gross").closest(".kleaf-metric-tile")).toHaveTextContent("£61.20");
    vi.useRealTimers();
  });

  it("keeps cached report rows visible while a background sync is in flight", () => {
    useRpcQueryMock.mockReturnValue({
      data: {
        customers: CUSTOMERS_FIXTURES,
        sales: SALES_FIXTURES,
        ...SERVER_FIGURES,
      },
      isSyncing: true,
    });

    render(<SalesService />, { wrapper: MemoryRouter });

    expect(screen.queryByTestId("service-page-skeleton")).not.toBeInTheDocument();
    expect(screen.getByText("Customers with Sales")).toBeInTheDocument();
    expect(screen.getByText("SAL-AAAABBBB")).toBeInTheDocument();
  });

  it("shows the route skeleton instead of the zero-record state before the first result resolves", () => {
    useRpcQueryMock.mockReturnValue({
      data: undefined,
      isPending: true,
      hasResolvedOnce: false,
    });

    render(<SalesService />, { wrapper: MemoryRouter });

    expect(screen.getByTestId("service-page-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("No customer sales yet")).not.toBeInTheDocument();
  });

  it("filters/searches sales and shows zero-record state when filters remove all results", async () => {
    const user = userEvent.setup();

    render(<SalesService />, { wrapper: MemoryRouter });

    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(
      /Search sales \(customer, company, amount, date, etc\.\)/i,
    );
    await user.type(searchInput, "acme");

    await waitFor(() => {
      expect(screen.getByText("Showing 2 of 3")).toBeInTheDocument();
    });

    const tableToolbar = screen.getByRole("toolbar");
    await user.click(
      within(tableToolbar).getByRole("button", { name: "Payment method" }),
    );
    const filterPopover = await screen.findByRole("dialog");
    await user.click(within(filterPopover).getByText("Card"));

    await waitFor(() => {
      expect(screen.getByText("Showing 0 of 3")).toBeInTheDocument();
      expect(
        screen.getByText("No sales match your filters"),
      ).toBeInTheDocument();
    });

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await user.click(
      within(tableToolbar).getByRole("button", { name: "Clear all" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Showing 3 of 3")).toBeInTheDocument();
      expect(screen.getByText("SAL-AAAABBBB")).toBeInTheDocument();
      expect(screen.getByText("SAL-AAAABBBC")).toBeInTheDocument();
      expect(screen.getByText("SAL-AAAABBBD")).toBeInTheDocument();
    });
  });

  it("sorts sales by amount and confirms delete dialog workflow", async () => {
    const user = userEvent.setup();

    render(<SalesService />, { wrapper: MemoryRouter });

    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();

    const salesTable = screen.getByRole("table");

    await user.click(within(salesTable).getByRole("button", { name: "Amount" }));
    const rowsAsc = within(salesTable).getAllByRole("row");
    expect(rowsAsc[1]).toHaveTextContent("SAL-AAAABBBC");

    await user.click(within(salesTable).getByRole("button", { name: "Amount" }));
    const rowsDesc = within(salesTable).getAllByRole("row");
    expect(rowsDesc[1]).toHaveTextContent("SAL-AAAABBBD");

    // Delete is one of the sale's rarer actions, in the row's More actions menu.
    await user.click(screen.getAllByRole("button", { name: "More actions" })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Delete sale" }));

    expect(await screen.findByText("Delete sale")).toBeInTheDocument();
    const deleteDialog = screen.getByRole("alertdialog");

    expect(
      within(deleteDialog).getByText(
        "You can undo this from History.",
      ),
    ).toBeInTheDocument();
    expect(within(deleteDialog).getByText(line("Sale ID: SAL-AAAABBBD"))).toBeInTheDocument();
    expect(within(deleteDialog).getByText(line("Customer: Unknown customer"))).toBeInTheDocument();

    await holdToConfirm(within(deleteDialog).getByRole("button", { name: "Hold to delete" }));

    await waitFor(() => {
      expect(deleteCustomerSaleMock).toHaveBeenCalledWith("SAL-AAAABBBD");
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Deleted",
          description: "SAL-AAAABBBD",
        }),
      );
    });
  });

  it("asks about a business's sale by its company name, as its row reads", async () => {
    const user = userEvent.setup();

    render(<SalesService />, { wrapper: MemoryRouter });

    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();
    // Newest first: the first row is Acme SA's sale (contact Alice Doe).
    await user.click(screen.getAllByRole("button", { name: "More actions" })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Delete sale" }));

    const deleteDialog = await screen.findByRole("alertdialog");
    expect(within(deleteDialog).getByText(line("Sale ID: SAL-AAAABBBB"))).toBeInTheDocument();
    expect(within(deleteDialog).getByText(line("Customer: Acme SA"))).toBeInTheDocument();
    expect(within(deleteDialog).queryByText("Alice Doe")).not.toBeInTheDocument();
  });

  it("labels a transfer sale \"Bank transfer\" and filters by it", async () => {
    const user = userEvent.setup();

    render(<SalesService />, { wrapper: MemoryRouter });

    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();

    const salesTable = screen.getByRole("table");
    expect(within(salesTable).getByText("Bank transfer")).toBeInTheDocument();
    expect(within(salesTable).queryByText("transfer")).not.toBeInTheDocument();

    await user.click(
      within(screen.getByRole("toolbar")).getByRole("button", {
        name: "Payment method",
      }),
    );
    const filterPopover = await screen.findByRole("dialog");
    await user.click(within(filterPopover).getByText("Bank transfer"));

    await waitFor(() => {
      expect(screen.getByText("Showing 1 of 3")).toBeInTheDocument();
      expect(screen.getByText("SAL-AAAABBBC")).toBeInTheDocument();
    });
  });
});
