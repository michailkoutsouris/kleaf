import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Table } from "@tanstack/react-table";

import RegisterClosuresTable, {
  isSavedClosure,
  type ClosureRow,
  type ClosureSuggestion,
} from "@/components/register-closure/RegisterClosuresTable";
import { tableCsv } from "@/components/ui/data-table/table-csv";
import type { RegisterClosureRecord } from "@/components/register-closure/RegisterClosureDialog";
import { setLanguage } from "@/lib/i18n";

const toastSpy = vi.fn();
const mutationSpy = vi.fn();

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("convex/react", () => ({
  useMutation: () => mutationSpy,
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

vi.mock("@/components/DeleteConfirmDialog", () => ({
  default: () => null,
}));

const closureFixture: RegisterClosureRecord = {
  id: "RCL-AAAABBBB",
  date: "2026-03-03",
  locationId: "LOC-STOREA",
  openingCash: 100,
  cashSales: 150,
  cardSales: 70,
  totalSales: 220,
  closingCash: 248,
  notes: "Mismatch captured",
  expectedTotalSales: 200,
  expectedCashSales: 150,
  expectedCardSales: 50,
  warnings: [
    {
      type: "card_sales_mismatch",
      declared: 70,
      expected: 50,
      variance: 20,
    },
    {
      type: "cash_total_mismatch",
      declared: 248,
      expected: 250,
      variance: -2,
    },
  ],
  createdAt: 1,
  updatedAt: 2,
};

const suggestionFixture: ClosureSuggestion = {
  date: "2026-03-02",
  cashSales: 30,
  cardSales: 50,
  totalSales: 80,
};

describe("RegisterClosuresTable", () => {
  beforeEach(() => {
    setLanguage("en");
    toastSpy.mockReset();
    mutationSpy.mockReset();
    mutationSpy.mockResolvedValue(undefined);
  });

  it("shows one line per closure, marks only what is off, and keeps the expected figures a click away", async () => {
    const user = userEvent.setup();

    render(
      <RegisterClosuresTable
        closures={[closureFixture]}
        suggestions={[suggestionFixture]}
        baseRegisterAmount={100}
        locationNames={{ "LOC-STOREA": "Store A" }}
        onEdit={vi.fn()}
      />,
    );

    // Sortable headers; the amount columns also get their range filter in the toolbar.
    for (const name of ["Date", "Location", "Total (Z)", "Card/Bank", "Cash", "Register"]) {
      expect(within(screen.getByRole("columnheader", { name })).getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("columnheader", { name: "Reconciliation" })).toBeInTheDocument();
    // What the sales say is hidden until asked for, under Columns.
    expect(screen.queryByRole("columnheader", { name: "Expected Card/Bank Sales" })).not.toBeInTheDocument();

    const actualRow = screen.getByText("03/03/2026").closest("tr") as HTMLElement;

    // One closure per location per day: the location has its own column.
    expect(within(actualRow).getByText("Store A")).toBeInTheDocument();

    // A declared amount that matches is plain ink; no accent on every row.
    expect(within(actualRow).getByText("£220.00")).not.toHaveClass("text-primary");
    expect(within(actualRow).getByText("£150.00")).not.toHaveAttribute("title");
    // One that is off takes the warning colour and names what was expected.
    expect(within(actualRow).getByText("£70.00")).toHaveAttribute("title", "Expected £50.00");
    expect(within(actualRow).getByText("£248.00")).toHaveAttribute("title", "Expected £250.00");
    expect(within(actualRow).getByText("2 warnings")).toBeInTheDocument();

    // The suggested day sits in the same columns.
    const suggested = screen.getByText("Suggested").closest("tr") as HTMLElement;
    expect(within(suggested).getAllByRole("cell")).toHaveLength(within(actualRow).getAllByRole("cell").length);
    expect(within(suggested).getByText("£130.00")).toBeInTheDocument(); // the float plus the day's cash

    await user.click(actualRow);

    expect(
      await screen.findByText("Card/Bank Sales Mismatch"),
    ).toBeInTheDocument();
    expect(screen.getByText("Cash Total Mismatch")).toBeInTheDocument();
  });

  it("exports the saved closures, not the suggested days beside them", () => {
    let table: Table<ClosureRow> | null = null;
    render(
      <RegisterClosuresTable
        closures={[closureFixture]}
        suggestions={[suggestionFixture]}
        baseRegisterAmount={100}
        locationNames={{ "LOC-STOREA": "Store A" }}
        onEdit={vi.fn()}
        instanceRef={(instance) => (table = instance)}
      />,
    );

    expect(table!.getSortedRowModel().rows).toHaveLength(2);
    const { rows } = tableCsv(table!, isSavedClosure);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("Store A");
  });
});
