import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";

const useRpcQueryMock = vi.fn();
const downloadCsvMock = vi.fn();
const downloadReportPdfMock = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({
    currencyCode: "EUR",
    formatAmount: (v: number) => `€${Number(v).toFixed(2)}`,
  }),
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
  ServicePageShell: ({ metrics, children }: { metrics?: ReactNode; children?: ReactNode }) => (
    <div>
      {metrics}
      {children}
    </div>
  ),
  ServicePageInitialSkeleton: () => <div data-testid="skeleton" />,
  OPERATION_PAGE_ACCENTS: { reports: "" },
}));

import ReportBuilderService from "@/pages/services/ReportBuilderService";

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
    { key: "2026-05", label: "2026-05", value: 100, count: 1 },
    { key: "2026-06", label: "2026-06", value: 250, count: 2 },
  ],
  meta: { source: "purchase_orders", metricMoney: true, groupKind: "time", total: 350, count: 2 },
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
    render(<ReportBuilderService />);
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
    render(<ReportBuilderService />);

    const requested = useRpcQueryMock.mock.calls.map(([ref]) => ref);
    expect(requested).toContain("reports.getReportSchema");
    expect(requested.filter((ref) => String(ref).startsWith("billing."))).toEqual([]);
    expect(screen.queryByText("Upgrade to unlock")).not.toBeInTheDocument();
  });

  it("offers date presets and a full-width add-filter control", () => {
    render(<ReportBuilderService />);
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "This month" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "This year" })).toBeInTheDocument();
    expect(screen.getByText("Add filter")).toBeInTheDocument();
  });

  it("shows the empty state when the aggregation returns no rows", () => {
    mockQueries({ rows: [], meta: { source: "purchase_orders", metricMoney: true, groupKind: "time", total: 0, count: 0 } });
    render(<ReportBuilderService />);
    expect(screen.getByText("No data for this report")).toBeInTheDocument();
  });
});
