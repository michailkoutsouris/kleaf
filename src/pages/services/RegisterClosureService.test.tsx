import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";
import { formatMoney, getCurrencyLocale } from "@/shared/currency";
import type { RegisterClosureRecord } from "@/components/register-closure/RegisterClosureDialog";

const useRpcQueryMock = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    hasOrganization: true,
  }),
}));

vi.mock("@/hooks/useOrgRole", () => ({
  useOrgRole: () => ({
    canEdit: true,
  }),
}));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/components/register-closure/RegisterClosuresTable", () => ({
  default: () => <div data-testid="register-closures-table" />,
}));

vi.mock("@/components/register-closure/RegisterClosureDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/services/ServicePageShell", () => ({
  ServicePageShell: ({
    metrics,
    children,
    showEmptyState,
    emptyState,
  }: {
    metrics?: ReactNode;
    children?: ReactNode;
    showEmptyState?: boolean;
    emptyState?: ReactNode;
  }) => (
    <div>
      {metrics}
      {showEmptyState ? emptyState : children}
    </div>
  ),
  ServicePageInitialSkeleton: () => <div data-testid="service-page-skeleton" />,
}));

import RegisterClosureService from "@/pages/services/RegisterClosureService";

const REGISTER_CLOSURES_FIXTURES: RegisterClosureRecord[] = [
  {
    id: "RCL-AAAABBBB",
    date: "2026-03-03",
    openingCash: 100,
    cashSales: 150,
    cardSales: 75,
    totalSales: 225,
    closingCash: 245,
    expectedTotalSales: 235,
    expectedCashSales: 150,
    expectedCardSales: 85,
    warnings: [
      {
        type: "cash_total_mismatch",
        declared: 245,
        expected: 250,
        variance: -5,
      },
      {
        type: "sales_total_mismatch",
        declared: 225,
        expected: 235,
        variance: -10,
      },
    ],
    createdAt: 1,
    updatedAt: 2,
  },
  {
    id: "RCL-AAAABBBC",
    date: "2026-03-02",
    openingCash: 100,
    cashSales: 50,
    cardSales: 25,
    totalSales: 75,
    closingCash: 157,
    expectedTotalSales: 75,
    expectedCashSales: 50,
    expectedCardSales: 25,
    warnings: [
      {
        type: "cash_total_mismatch",
        declared: 157,
        expected: 150,
        variance: 7,
      },
    ],
    createdAt: 3,
    updatedAt: 4,
  },
];

const REGISTER_CLOSURE_SUGGESTIONS_FIXTURES = [
  {
    date: "2026-03-01",
    cashSales: 30,
    cardSales: 20,
    totalSales: 50,
  },
];

describe("/operations/register-closure", () => {
  beforeEach(() => {
    setLanguage("en");
    useRpcQueryMock.mockReset();
    useRpcQueryMock.mockReturnValue({
      data: {
        closures: REGISTER_CLOSURES_FIXTURES,
        suggestions: REGISTER_CLOSURE_SUGGESTIONS_FIXTURES,
        baseRegisterAmount: 100,
        currency: "USD",
      },
    });
  });

  it("projects the refreshed register closure metrics using the page currency", () => {
    const locale = getCurrencyLocale("en");

    render(<RegisterClosureService />);

    expect(screen.getByText("Total Cash Sales")).toBeInTheDocument();
    expect(screen.getByText("Total Declared Sales")).toBeInTheDocument();
    expect(screen.getByText("Total Card/Bank Sales")).toBeInTheDocument();
    expect(screen.getByText("Total Cash Mismatch")).toBeInTheDocument();

    expect(
      screen.getByText(formatMoney(200, "USD", { locale })),
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatMoney(300, "USD", { locale })),
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatMoney(100, "USD", { locale })),
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatMoney(12, "USD", { locale })),
    ).toBeInTheDocument();
  });

  it("renders the table when suggestions exist even without saved closures", () => {
    useRpcQueryMock.mockReturnValue({
      data: {
        closures: [],
        suggestions: REGISTER_CLOSURE_SUGGESTIONS_FIXTURES,
        baseRegisterAmount: 100,
        currency: "USD",
      },
    });

    render(<RegisterClosureService />);

    expect(screen.getByTestId("register-closures-table")).toBeInTheDocument();
    expect(
      screen.queryByText("No register closures yet"),
    ).not.toBeInTheDocument();
  });

  it("shows placeholder values for the metric projection while loading", () => {
    useRpcQueryMock.mockReturnValue({
      data: undefined,
      isPending: true,
    });

    render(<RegisterClosureService />);

    expect(screen.getByText("Total Cash Sales")).toBeInTheDocument();
    expect(screen.getByText("Total Declared Sales")).toBeInTheDocument();
    expect(screen.getByText("Total Card/Bank Sales")).toBeInTheDocument();
    expect(screen.getByText("Total Cash Mismatch")).toBeInTheDocument();

    expect(screen.getAllByText("-")).toHaveLength(4);
  });
});
