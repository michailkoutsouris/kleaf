import { screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import RegisterClosurePage from "./RegisterClosurePage";
import type { RegisterClosureRecord } from "./RegisterClosureDialog";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { formatMoney } from "@/lib/formats";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

/** The page against a local service whose page data is `page` (a promise that never settles: still loading). */
function renderPage(page: RpcFixture<"pageData.getRegisterClosurePageData"> | Promise<never>) {
  const service = serveRpc({ "pageData.getRegisterClosurePageData": () => page });
  renderInApp(
    <PageActionsProvider>
      <MemoryRouter>
        <RegisterClosurePage />
      </MemoryRouter>
    </PageActionsProvider>,
  );
  return service;
}

const REGISTER_CLOSURES_FIXTURES: RegisterClosureRecord[] = [
  {
    locationId: null,
    currency: "USD",
    notes: undefined,
    version: 1,
    deletedAt: null,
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
    locationId: null,
    currency: "USD",
    notes: undefined,
    version: 1,
    deletedAt: null,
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
  it("shows the service's register closure totals in the page currency", async () => {
    renderPage({
      closures: REGISTER_CLOSURES_FIXTURES,
      suggestions: REGISTER_CLOSURE_SUGGESTIONS_FIXTURES,
      baseRegisterAmount: 100,
      currency: "USD",
      // The server's totals (service/src/routes/pageData.ts): the page shows them as sent.
      metrics: {
        totalCashSales: [{ currency: "USD", amount: 200 }],
        totalDeclaredSales: [{ currency: "USD", amount: 300 }],
        totalCardSales: [{ currency: "USD", amount: 100 }],
        totalCashMismatch: [{ currency: "USD", amount: 12 }],
      },
    });

    // Each tile's figure leads its description.
    for (const [title, amount] of [
      ["Total cash takings", 200],
      ["Total declared takings", 300],
      ["Total card takings", 100],
      ["Total cash mismatch", 12],
    ] as const) {
      expect(await screen.findByRole("button", { name: title })).toHaveAccessibleDescription(
        expect.stringMatching(new RegExp(`^${formatMoney(amount, "USD").replace(/[$.]/g, "\\$&")}`)),
      );
    }
  });

  it("gives no shares of a total one part of which is below zero", async () => {
    const usd = (amount: number) => [{ currency: "USD", amount }];
    renderPage({
      closures: REGISTER_CLOSURES_FIXTURES, suggestions: [], baseRegisterAmount: 100, currency: "USD",
      metrics: { totalCashSales: usd(-50), totalDeclaredSales: usd(50), totalCardSales: usd(100), totalCashMismatch: usd(0) },
    });
    expect(await screen.findByRole("button", { name: "Total card takings" })).not.toHaveAccessibleDescription(/%/);
    expect(screen.getByRole("button", { name: "Total cash takings" })).not.toHaveAccessibleDescription(/%|of /);
  });

  it("lists the suggested days even without saved closures", async () => {
    renderPage({ closures: [], suggestions: REGISTER_CLOSURE_SUGGESTIONS_FIXTURES, baseRegisterAmount: 100, currency: "USD" });

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("No register closures yet")).not.toBeInTheDocument();
  });

  it("shows the page skeleton, not placeholder figures, while the first load runs", async () => {
    const service = renderPage(new Promise<never>(() => {}));

    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    await waitFor(() => expect(service.fetch).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Total cash takings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
