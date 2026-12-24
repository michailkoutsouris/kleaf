import { screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import SalesPage from "./SalesPage";
import type { Customer } from "@/features/customers/customers-storage";
import type { CustomerSaleRecord } from "./sales-storage";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { quickCreate } from "@/lib/modules";
import { queryClient } from "@/lib/query-client";
import { renderInApp } from "@/test/render";
import { saleFixture } from "@/test/sale-fixture";
import { serveRpc, type RpcFixture } from "@/test/service";

const toastSpy = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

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
    customerName: "Acme SA",
    customerOtherName: "Alice Doe",
    date: "2026-03-03",
    amount: 120,
    paymentMethod: "cash",
    notes: "Morning sale",
    items: [],
  }),
  saleFixture({
    id: "SAL-AAAABBBC",
    customerId: "CUS-AAAABBBB",
    customerName: "Acme SA",
    customerOtherName: "Alice Doe",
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
    customerOtherName: "",
    date: "2026-03-01",
    amount: 250,
    paymentMethod: "card",
    notes: "Walk-in",
    items: [],
  }),
];

// The server's figures for SALES_FIXTURES (service/src/routes/pageData.ts): the page shows them as sent.
const quarter = (n: number) => ({ quarter: n, lines: 0, net: [], vat: [], gross: [], days: [] as Array<{ date: string; currency: string | null; total: number }> });
const gbp = (amount: number) => [{ currency: "GBP", amount }];
const SERVER_FIGURES = {
  metrics: { customersWithSales: 1, revenue: gbp(450), totalTransactions: 3, averageTransaction: gbp(150) },
  vat: { year: 2026, quarters: [quarter(1), quarter(2), quarter(3), quarter(4)] },
};

/**
 * The local service: the sales page data is `page` (a promise that never
 * settles: still loading); nobody owes anything.
 */
let page: RpcFixture<"pageData.getReportsPageData"> | Promise<never> = {};
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  page = { customers: CUSTOMERS_FIXTURES, sales: SALES_FIXTURES, ...SERVER_FIGURES };
  service = serveRpc({
    "pageData.getReportsPageData": () => page,
    "receivables.getAging": { rows: [] },
    "entities.deleteAnalyze": { blockers: [], cascadeable: [], manual: [], canDelete: true, canCascade: false },
  });
});

const renderPage = (entry: NonNullable<ComponentProps<typeof MemoryRouter>["initialEntries"]>[number] = "/operations/sales") =>
  renderInApp(
    <PageActionsProvider>
      <MemoryRouter initialEntries={[entry]}>
        <SalesPage />
      </MemoryRouter>
    </PageActionsProvider>,
    { business: { currency: "GBP" } },
  );

describe("/operations/sales", () => {
  it("opens a new sale's form when reached through Record a sale (the palette, the dashboard)", async () => {
    const { to, state } = quickCreate("sale");
    renderPage({ pathname: to, state });
    expect(await screen.findByRole("dialog", { name: "Record a sale" })).toBeInTheDocument();
  });

  it("shows key report metrics from sales data", async () => {
    renderPage();

    expect(await screen.findByText("Customers with sales")).toBeInTheDocument();
    expect(screen.getByText("£450.00")).toBeInTheDocument();
    expect(screen.getByText("£150.00")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("shows revenue once per currency, never added across currencies", async () => {
    page = {
      customers: CUSTOMERS_FIXTURES,
      sales: SALES_FIXTURES,
      ...SERVER_FIGURES,
      metrics: { ...SERVER_FIGURES.metrics, revenue: [{ currency: "EUR", amount: 20 }, { currency: "GBP", amount: 450 }] },
    };
    renderPage();

    expect(await screen.findByText("€20.00 · £450.00")).toBeInTheDocument();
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
    page = {
      customers: CUSTOMERS_FIXTURES,
      sales: [
        // GST + PST backed out of 11.20, and an exempt line.
        { ...SALES_FIXTURES[0], amount: 61.2, items: [line(11.2, 10, 1.2), line(50, 50, 0)] },
      ],
      ...SERVER_FIGURES,
      // The server's sums of the lines as saved (service/tests/local/reports-page.test.ts checks them).
      vat: { year: 2026, quarters: [{ ...quarter(1), lines: 2, net: gbp(60), vat: gbp(1.2), gross: gbp(61.2), days: [{ date: "2026-03-01", currency: "GBP", total: 61.2 }] }, quarter(2), quarter(3), quarter(4)] },
    };

    renderPage();

    // The quarter's tax is a tab away from the ledger.
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Tax summary" }));
    await screen.findByText("VAT collected");
    expect(screen.getByText("VAT collected").closest(".kleaf-metric-tile")).toHaveTextContent("£1.20");
    expect(screen.getByText("Net sales").closest(".kleaf-metric-tile")).toHaveTextContent("£60.00");
    expect(screen.getByText("Gross").closest(".kleaf-metric-tile")).toHaveTextContent("£61.20");
    vi.useRealTimers();
  });

  it("shows a quarter in which goods only came back, below zero", async () => {
    vi.useFakeTimers({ now: new Date("2026-03-15T10:00:00Z"), toFake: ["Date"] });
    page = {
      customers: CUSTOMERS_FIXTURES, sales: SALES_FIXTURES, ...SERVER_FIGURES,
      vat: { year: 2026, quarters: [{ ...quarter(1), net: gbp(-100), vat: gbp(-24), gross: gbp(-124), days: [{ date: "2026-03-01", currency: "GBP", total: -124 }] }, quarter(2), quarter(3), quarter(4)] },
    };
    renderPage();
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Tax summary" }));
    expect((await screen.findByText("VAT collected")).closest(".kleaf-metric-tile")).toHaveTextContent("-£24.00");
    expect(screen.getByText("VAT collected").closest(".kleaf-metric-tile")).not.toHaveTextContent(/of|%/);
    expect(screen.queryByText("No sales recorded in this quarter.")).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("keeps the rows it has on screen while it reads them again", async () => {
    renderPage();
    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();

    page = new Promise<never>(() => {});
    void queryClient.invalidateQueries();
    await waitFor(() => expect(queryClient.isFetching()).toBeGreaterThan(0));

    expect(screen.queryByRole("status", { name: "Loading…" })).not.toBeInTheDocument();
    expect(screen.getByText("Customers with sales")).toBeInTheDocument();
    expect(screen.getByText("SAL-AAAABBBB")).toBeInTheDocument();
  });

  it("shows the route skeleton instead of the zero-record state before the first result resolves", async () => {
    page = new Promise<never>(() => {});

    renderPage();

    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    await waitFor(() => expect(queryClient.isFetching()).toBeGreaterThan(0));
    expect(screen.queryByText("No customer sales yet")).not.toBeInTheDocument();
  });

  it("filters/searches sales and shows zero-record state when filters remove all results", async () => {
    const user = userEvent.setup();

    renderPage();

    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText("Search sales");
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

    renderPage();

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
    expect(within(deleteDialog).getByText(line("Customer: Walk-in customer"))).toBeInTheDocument();

    await holdToConfirm(within(deleteDialog).getByRole("button", { name: "Hold to delete" }));

    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ title: "Deleted", description: "Sale: SAL-AAAABBBD" })));
    expect(service.sent("customerSales.deleteCustomerSale")).toEqual([{ id: "SAL-AAAABBBD", cascade: false, clientMutationId: expect.any(String) }]);
  });

  it("asks about a business's sale by its company name, as its row reads", async () => {
    const user = userEvent.setup();

    renderPage();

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

    renderPage();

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
