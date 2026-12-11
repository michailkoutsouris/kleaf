import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";
import { formatMoney } from "@/lib/formats";
import type { RegisterClosureRecord } from "@/components/register-closure/RegisterClosureDialog";

const useRpcQueryMock = vi.fn();

vi.mock("@/lib/rpc-hooks", () => ({
  // The locations list is a list; every other read is the page data.
  useRpcQuery: (...args: unknown[]) => {
    const page = useRpcQueryMock(...args);
    return String(args[0]) === "locations.listLocations" ? { data: [] } : page;
  },
}));

vi.mock("@/components/register-closure/RegisterClosuresTable", () => ({
  default: () => <div data-testid="register-closures-table" />,
  isSavedClosure: () => true,
}));

vi.mock("@/components/register-closure/RegisterClosureDialog", () => ({
  default: () => null,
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
        // The server's totals (service/src/routes/pageData.ts): the page shows them as sent.
        metrics: { totalCashSales: 200, totalDeclaredSales: 300, totalCardSales: 100, totalCashMismatch: 12 },
      },
    });
  });

  it("projects the refreshed register closure metrics using the page currency", () => {

    render(<RegisterClosureService />, { wrapper: MemoryRouter });

    expect(screen.getByText("Total Cash Sales")).toBeInTheDocument();
    expect(screen.getByText("Total Declared Sales")).toBeInTheDocument();
    expect(screen.getByText("Total card/bank sales")).toBeInTheDocument();
    expect(screen.getByText("Total Cash Mismatch")).toBeInTheDocument();

    // Each tile's figure; a breakdown's legend and an attention tile's records repeat amounts beside it.
    const figures = screen
      .getAllByText((_, element) => element?.classList.contains("kleaf-metric-figure") ?? false)
      .map((figure) => figure.firstChild?.textContent);
    expect(figures).toEqual(
      expect.arrayContaining([200, 300, 100, 12].map((amount) => formatMoney(amount, "USD"))),
    );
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

    render(<RegisterClosureService />, { wrapper: MemoryRouter });

    expect(screen.getByTestId("register-closures-table")).toBeInTheDocument();
    expect(
      screen.queryByText("No register closures yet"),
    ).not.toBeInTheDocument();
  });

  it("shows the page skeleton, not placeholder figures, while the first load runs", () => {
    useRpcQueryMock.mockReturnValue({
      data: undefined,
      isPending: true,
    });

    render(<RegisterClosureService />, { wrapper: MemoryRouter });

    expect(screen.getByTestId("service-page-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("Total Cash Sales")).not.toBeInTheDocument();
    expect(screen.queryByTestId("register-closures-table")).not.toBeInTheDocument();
  });
});
