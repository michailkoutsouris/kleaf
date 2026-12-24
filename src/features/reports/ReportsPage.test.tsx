import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import ReportsPage from "./ReportsPage";
import { setLanguage, t } from "@/lib/i18n";
import { queryClient } from "@/lib/query-client";
import type { RpcName } from "@/lib/rpc-api";
import { el } from "@/lib/translations/el";
import { renderPage as renderInShell } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const renderPage = () => renderInShell(<ReportsPage />, { business: { currency: "EUR" } });

const CATALOG: RpcFixture<"reports.getReportSchema"> = {
  sources: [
    {
      key: "expenses",
      label: "Expenses",
      metrics: [
        { field: "total_amount", label: "Amount", aggs: ["sum", "avg", "min", "max"], money: true },
        { field: "__count", label: "Number of records", aggs: ["count"], money: false },
      ],
      dimensions: [
        { field: "month", label: "Month", kind: "time" },
        { field: "supplier", label: "Supplier", kind: "fk-supplier" },
        { field: "status", label: "Status", kind: "enum" },
      ],
      filters: [
        { field: "supplier", label: "Supplier", kind: "fk-supplier" },
        { field: "status", label: "Status", kind: "enum" },
      ],
      hasDate: true,
    },
  ],
  chartTypes: ["bar", "line", "area", "pie", "table"],
  countMetric: "__count",
};

const RESULT: RpcFixture<"reports.getReportData"> = {
  rows: [
    { key: "2026-05", label: "2026-05", value: 100, count: 1, currency: "EUR" },
    { key: "2026-06", label: "2026-06", value: 250, count: 2, currency: "EUR" },
  ],
  meta: { source: "expenses", metricMoney: true, groupKind: "time", filterLabels: [], totals: [{ currency: "EUR", total: 350, average: 175 }], count: 2, records: 3 },
};

// The report as the page first builds it from the catalog.
const DEFAULT_QUERY: NonNullable<RpcFixture<"reports.listReports">[number]["config"]> = {
  source: "expenses",
  metric: { field: "total_amount", agg: "sum" },
  groupBy: "month",
  filters: [],
  // No dates: as sent, the range is empty.
  dateRange: {},
  chartType: "bar",
};

/** The local service: the report catalog, `result` for every report asked, and `saved` reports. */
let result = RESULT;
let saved: RpcFixture<"reports.listReports"> = [];
let service: ReturnType<typeof serveRpc>;
/** What was sent to `rpc`, without the clientMutationId. */
const sentTo = (rpc: RpcName) => service.sent(rpc).map(({ clientMutationId: _, ...args }) => args);
beforeEach(() => {
  result = RESULT;
  saved = [];
  service = serveRpc({
    "reports.getReportSchema": CATALOG,
    "reports.listReports": () => saved,
    "reports.getReportData": () => result,
    "reports.getFilterOptions": { options: [] },
    "reports.saveReport": { publicId: "RPT-BBBB2222", name: "June spend" },
  });
});

/** The page once its report has been read. */
const renderReport = async () => {
  renderPage();
  await waitFor(() => expect(service.calls()).toContain("reports.getReportData"));
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
};

describe("/operations/reports", () => {
  it("builds the default report from the catalog and shows the summary", async () => {
    await renderReport();
    // Source selector reflects the first catalog source.
    expect(screen.getAllByText("Expenses").length).toBeGreaterThan(0);
    // Composed measure · group label (default group = Month).
    expect(screen.getByText("Sum · Amount · Month")).toBeInTheDocument();
    // Four summary tiles: Total, Average (350/2), Groups, Records (Σcount).
    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.getByText("Average")).toBeInTheDocument();
    expect(screen.getByText("Groups")).toBeInTheDocument();
    expect(screen.getByText("Records")).toBeInTheDocument();
    expect(await screen.findByText("€350.00")).toBeInTheDocument(); // total
    expect(screen.getByText("€175.00")).toBeInTheDocument(); // average = 350 / 2 groups
    // The chart-type switch offers every chart option.
    expect(screen.getByRole("radio", { name: "Pie" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Table" })).toBeInTheDocument();
    expect(screen.getByText("No saved reports yet")).toBeInTheDocument();
  });

  it("offers date presets and a full-width add-filter control", async () => {
    await renderReport();
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "This month" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "This year" })).toBeInTheDocument();
    expect(screen.getByText("Add filter")).toBeInTheDocument();
  });

  it("shows the empty state when the aggregation returns no rows", async () => {
    result = { rows: [], meta: { source: "expenses", metricMoney: true, groupKind: "time", filterLabels: [], totals: [], count: 0, records: 0 } };
    await renderReport();
    expect(await screen.findByText("No data for this report")).toBeInTheDocument();
  });

  it("asks the local service for the report built from the catalog, by its RPC names", async () => {
    await renderReport();

    expect(sentTo("reports.getReportSchema")).toContainEqual({});
    expect(sentTo("reports.listReports")).toContainEqual({});
    expect(sentTo("reports.getReportData")).toContainEqual(DEFAULT_QUERY);
  });

  it("shows one total per currency, never a sum of two currencies", async () => {
    result = {
      rows: [
        { key: "2026-05", label: "2026-05", value: 300, count: 1, currency: "USD" },
        { key: "2026-06", label: "2026-06", value: 100, count: 1, currency: "EUR" },
        { key: "2026-06", label: "2026-06", value: 60.1, count: 1, currency: "USD" },
      ],
      meta: {
        source: "invoices",
        metricMoney: true,
        groupKind: "time",
        filterLabels: [],
        totals: [
          { currency: "EUR", total: 100, average: 100 },
          { currency: "USD", total: 360.1, average: 180.05 },
        ],
        count: 3,
        records: 3,
      },
    };
    await renderReport();

    expect(await screen.findByText(/^€100\.00 · (US)?\$360\.10$/)).toBeInTheDocument(); // the total
    expect(screen.getByText(/^€100\.00 · (US)?\$180\.05$/)).toBeInTheDocument(); // the average per group
    expect(document.body.textContent).not.toMatch(/460[.,]10/);
  });

  it("words stored codes in the window's language: the groups, a filter's choices and what the filter picked", async () => {
    setLanguage("el");
    saved = [{
      publicId: "RPT-AAAA1111", name: "Spend by status", createdAt: 1, updatedAt: 1, version: 1,
      config: { ...DEFAULT_QUERY, groupBy: "status", chartType: "table", filters: [{ field: "supplier", value: "SUP-AAAA1111" }, { field: "status", value: "received" }] },
    }];
    result = {
      rows: [
        { key: "received", label: "Received", value: 300, count: 2, currency: "EUR" },
        { key: "received", label: "Received", value: 20, count: 1, currency: "USD" },
      ],
      meta: {
        source: "expenses",
        metricMoney: true,
        groupKind: "enum",
        filterLabels: [{ field: "supplier", label: "Acme Ltd" }, { field: "status", label: "Received" }],
        totals: [{ currency: "EUR", total: 300, average: 300 }, { currency: "USD", total: 20, average: 20 }],
        count: 120,
        records: 3,
      },
    };
    await renderReport();
    fireEvent.click(await screen.findByText("Spend by status"));

    const word = el["Received"]!;
    expect(await screen.findByRole("cell", { name: `${word} · EUR` })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: `${word} · USD` })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/received|SUP-AAAA1111/i);
    // More groups than the report shows: it says so.
    expect(screen.getByText(t("Showing {{shown}} of {{total}}", { shown: "2", total: "120" }))).toBeInTheDocument();
  });

  it("saves the report it shows, and deletes a saved one by its id", async () => {
    saved = [{ publicId: "RPT-AAAA1111", name: "Spend by month", config: DEFAULT_QUERY, createdAt: 1, updatedAt: 1 }];
    await renderReport();

    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    fireEvent.change(await screen.findByLabelText(/^Report name/), { target: { value: "June spend" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Save report" }).at(-1)!);
    await waitFor(() => expect(sentTo("reports.saveReport")).toEqual([{ name: "June spend", config: DEFAULT_QUERY }]));

    // Deleting a saved report asks first.
    fireEvent.click(await screen.findByRole("button", { name: "Delete report" }));
    expect(sentTo("reports.deleteReport")).toEqual([]);
    await holdToConfirm(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Hold to delete" }));
    await waitFor(() => expect(sentTo("reports.deleteReport")).toEqual([{ id: "RPT-AAAA1111" }]));
    expect(sentTo("reports.saveReport")).toHaveLength(1);
  });
});
