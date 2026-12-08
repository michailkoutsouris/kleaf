import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { setLanguage } from "@/lib/i18n";

const useRpcQueryMock = vi.fn();
const downloadCsvMock = vi.fn();
const downloadReportPdfMock = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({ currencyCode: "EUR" }),
}));
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));
vi.mock("@/lib/csv-export", () => ({
  downloadCsv: (...args: unknown[]) => downloadCsvMock(...args),
}));
vi.mock("@/components/reports/ReportPdf", () => ({
  downloadReportPdf: (...args: unknown[]) => downloadReportPdfMock(...args),
}));
vi.mock("@/lib/reports-storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/reports-storage")>()),
  saveReport: vi.fn(),
  deleteReport: vi.fn(),
}));
vi.mock("@/components/ui/static-module-icon", () => ({
  StaticModuleIcon: () => <div data-testid="module-icon" />,
}));
vi.mock("@/components/services/ServicePageShell", () => ({
  ServicePageShell: ({
    breadcrumbs,
    title,
    description,
    actions,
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

import ReportBuilderService from "@/pages/services/ReportBuilderService";
import { PageActionsProvider, usePageActions } from "@/context/PageActionsContext";
import { deleteReport, saveReport } from "@/lib/reports-storage";

// The page's actions (Export, Save report) live in the shell's top bar.
const TopBarActions = () => <div>{usePageActions()}</div>;
const renderPage = () =>
  render(
    <PageActionsProvider>
      <TopBarActions />
      <ReportBuilderService />
    </PageActionsProvider>,
  );

const CATALOG = {
  sources: [
    {
      key: "purchase_orders",
      label: "Purchase orders",
      metrics: [
        { field: "total_amount", label: "Order total", aggs: ["sum", "avg", "min", "max"], money: true },
        { field: "__count", label: "Number of records", aggs: ["count"], money: false },
      ],
      dimensions: [
        { field: "month", label: "Month", kind: "time" },
        { field: "supplier", label: "Supplier", kind: "fk-supplier" },
        { field: "status", label: "Status", kind: "text" },
      ],
      filters: [
        { field: "supplier", label: "Supplier", kind: "fk-supplier" },
        { field: "status", label: "Status", kind: "text" },
      ],
      hasDate: true,
    },
  ],
  chartTypes: ["bar", "line", "area", "pie", "table"],
};

const RESULT = {
  rows: [
    { key: "2026-05", label: "2026-05", value: 100, count: 1, currency: "EUR" },
    { key: "2026-06", label: "2026-06", value: 250, count: 2, currency: "EUR" },
  ],
  meta: { source: "purchase_orders", metricMoney: true, groupKind: "time", totals: [{ currency: "EUR", total: 350 }], count: 2 },
};

// The report as the page first builds it from the catalog.
const DEFAULT_QUERY = {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "month",
  filters: [],
  dateRange: { from: undefined, to: undefined },
  chartType: "bar",
};

function mockQueries(result: unknown = RESULT, saved: unknown[] = []) {
  useRpcQueryMock.mockReset();
  useRpcQueryMock.mockImplementation((ref: string) => {
    if (ref === "reports.getReportSchema") return { data: CATALOG, isPending: false };
    if (ref === "reports.listReports") return { data: saved };
    if (ref === "reports.getReportData") return { data: result, isFetching: false };
    if (ref === "reports.getFilterOptions") return { data: { options: [] } };
    return { data: undefined };
  });
}

describe("/operations/reports", () => {
  beforeEach(() => {
    setLanguage("en");
    downloadCsvMock.mockReset();
    downloadReportPdfMock.mockReset();
    mockQueries();
  });

  it("builds the default report from the catalog and shows the summary", () => {
    renderPage();
    // Source selector reflects the first catalog source.
    expect(screen.getAllByText("Purchase orders").length).toBeGreaterThan(0);
    // Composed measure · group label (default group = Month).
    expect(screen.getByText("Sum · Order total · Month")).toBeInTheDocument();
    // Four summary tiles: Total, Average (350/2), Groups, Records (Σcount).
    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.getByText("Average")).toBeInTheDocument();
    expect(screen.getByText("Groups")).toBeInTheDocument();
    expect(screen.getByText("Records")).toBeInTheDocument();
    expect(screen.getByText("€350.00")).toBeInTheDocument(); // total
    expect(screen.getByText("€175.00")).toBeInTheDocument(); // average = 350 / 2 groups
    // Chart-type selector is a full tab strip with every chart option.
    expect(screen.getByRole("tab", { name: "Pie" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Table" })).toBeInTheDocument();
    // Saved-reports list (now inside the collapsible filters card) empty state.
    expect(screen.getByText("No saved reports yet")).toBeInTheDocument();
  });

  it("opens for everyone, with no plan check", () => {
    renderPage();

    const requested = useRpcQueryMock.mock.calls.map(([ref]) => ref);
    expect(requested).toContain("reports.getReportSchema");
    expect(requested.filter((ref) => String(ref).startsWith("billing."))).toEqual([]);
    expect(screen.queryByText("Upgrade to unlock")).not.toBeInTheDocument();
  });

  it("offers date presets and a full-width add-filter control", () => {
    renderPage();
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "This month" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "This year" })).toBeInTheDocument();
    expect(screen.getByText("Add filter")).toBeInTheDocument();
  });

  it("shows the empty state when the aggregation returns no rows", () => {
    mockQueries({ rows: [], meta: { source: "purchase_orders", metricMoney: true, groupKind: "time", totals: [], count: 0 } });
    renderPage();
    expect(screen.getByText("No data for this report")).toBeInTheDocument();
  });

  it("asks the local service for the report built from the catalog, by its RPC names", () => {
    renderPage();

    const calls = useRpcQueryMock.mock.calls.map(([ref, args]) => [ref, args]);
    expect(calls).toContainEqual(["reports.getReportSchema", {}]);
    expect(calls).toContainEqual(["reports.listReports", {}]);
    expect(calls).toContainEqual(["reports.getReportData", DEFAULT_QUERY]);
  });

  it("shows one total per currency, never a sum of two currencies", () => {
    mockQueries({
      rows: [
        { key: "2026-05", label: "2026-05 · USD", value: 300, count: 1, currency: "USD" },
        { key: "2026-06", label: "2026-06 · EUR", value: 100, count: 1, currency: "EUR" },
        { key: "2026-06", label: "2026-06 · USD", value: 60.1, count: 1, currency: "USD" },
      ],
      meta: {
        source: "invoices",
        metricMoney: true,
        groupKind: "time",
        totals: [
          { currency: "EUR", total: 100 },
          { currency: "USD", total: 360.1 },
        ],
        count: 3,
      },
    });
    renderPage();

    expect(screen.getByText(/^€100\.00 · (US)?\$360\.10$/)).toBeInTheDocument(); // the total
    expect(screen.getByText(/^€100\.00 · (US)?\$180\.05$/)).toBeInTheDocument(); // the average per group
    expect(document.body.textContent).not.toMatch(/460[.,]10/);
  });

  it("saves the report it shows, and deletes a saved one by its id", async () => {
    mockQueries(RESULT, [{ publicId: "RPT-AAAA1111", name: "Spend by month", config: DEFAULT_QUERY, createdAt: 1, updatedAt: 1, createdByUserId: null }]);
    vi.mocked(saveReport).mockResolvedValue({ publicId: "RPT-BBBB2222", name: "June spend" } as never);
    vi.mocked(deleteReport).mockResolvedValue(undefined);
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    fireEvent.change(await screen.findByLabelText(/^Report name/), { target: { value: "June spend" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Save report" }).at(-1)!);
    await waitFor(() => expect(saveReport).toHaveBeenCalledWith({ id: undefined, name: "June spend", config: DEFAULT_QUERY }));

    // Deleting a saved report asks first.
    fireEvent.click(screen.getByRole("button", { name: "Delete report" }));
    expect(deleteReport).not.toHaveBeenCalled();
    await holdToConfirm(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Hold to delete" }));
    await waitFor(() => expect(deleteReport).toHaveBeenCalledWith("RPT-AAAA1111"));
  });
});
