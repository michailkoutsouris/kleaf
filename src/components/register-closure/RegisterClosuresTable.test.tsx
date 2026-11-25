import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RegisterClosuresTable, {
  type ClosureSuggestion,
} from "@/components/register-closure/RegisterClosuresTable";
import type { RegisterClosureRecord } from "@/components/register-closure/RegisterClosureDialog";
import { setLanguage } from "@/lib/i18n";

const toastSpy = vi.fn();
const mutationSpy = vi.fn();

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("convex/react", () => ({
  useMutation: () => mutationSpy,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: toastSpy,
  }),
}));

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

  it("renders the updated columns, emphasizes actual sales values, and shows card/bank mismatch warnings", async () => {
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

    // Merged columns: one short header per metric, declared over expected.
    expect(screen.getByRole("button", { name: "Date" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Total (Z)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Card/Bank" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cash" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Register" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Reconciliation" }),
    ).toBeInTheDocument();
    // The per-value columns are gone — their data lives inside the stacks.
    expect(
      screen.queryByRole("columnheader", { name: "Expected Card/Bank Sales" }),
    ).not.toBeInTheDocument();

    const actualRow = screen.getByText("03/03/2026").closest("tr") as HTMLElement;

    // The closure's location renders under its date (one closure per
    // location per day — the location is part of the row's identity).
    expect(within(actualRow).getByText("Store A")).toBeInTheDocument();

    // Declared amounts stay emphasized.
    expect(within(actualRow).getByText("£220.00")).toHaveClass("text-primary");
    expect(within(actualRow).getByText("£70.00")).toHaveClass("text-primary");
    expect(within(actualRow).getByText("£150.00")).toHaveClass("text-primary");
    // Every counterpart value is still visible, labeled on the second line.
    expect(
      within(actualRow).getByText("Expected £200.00"),
    ).toBeInTheDocument();
    expect(within(actualRow).getByText("Expected £150.00")).toBeInTheDocument();
    expect(within(actualRow).getByText("Opening £100.00")).toBeInTheDocument();
    // Mismatches tint the affected value: the expected card line and the
    // declared closing cash.
    expect(within(actualRow).getByText("Expected £50.00")).toHaveClass(
      "text-warning",
    );
    expect(within(actualRow).getByText("£248.00")).toHaveClass("text-warning");

    await user.click(actualRow);

    expect(
      await screen.findByText("Card/Bank Sales Mismatch"),
    ).toBeInTheDocument();
    expect(screen.getByText("Cash Total Mismatch")).toBeInTheDocument();
  });
});
