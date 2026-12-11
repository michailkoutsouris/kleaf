import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { setFormatOverride } from "@/lib/formats";
import { businessWrapper } from "@/test/business";
import Dashboard from "@/pages/Dashboard";

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

// Two days of sales: the business's 30 November and its 1 December.
const sale = (date: string, totalSales: number) => ({ id: date, date, totalSales });
// The server counts the figures on the business day (service/src/routes/pageData.ts); the page shows them.
const metrics = (overrides: Record<string, unknown> = {}) => ({
  totalBills: 0,
  unpaidAmounts: [],
  todaySales: 45,
  yesterdaySales: 120,
  monthSales: 45,
  lastMonthSales: 120,
  allTimeIncome: 165,
  ...overrides,
});
const page = vi.hoisted(() => ({ bills: [] as unknown[], metrics: {} as Record<string, unknown> }));
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) =>
    name === "pageData.getDashboardPageData"
      ? { data: { bills: page.bills, sales: [sale("2026-11-30", 120), sale("2026-12-01", 45)], metrics: page.metrics }, isPending: false }
      : { data: undefined, isPending: false },
}));

const renderDashboard = () =>
  render(
    <TooltipProvider>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </TooltipProvider>,
  );
const tileText = (title: string) => screen.getByText(title, { exact: true }).closest(".kleaf-metric-tile")!.textContent;
// The Sales tile opens on Today.
const todaysSales = () => tileText("Sales");

describe("the dashboard's today", () => {
  const computerZone = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    setFormatOverride(null);
    process.env.TZ = computerZone;
  });

  it("shows the server's today and yesterday", () => {
    setFormatOverride("en-US");
    page.metrics = metrics();
    renderDashboard();
    expect(todaysSales()).toContain("£45.00");
    expect(todaysSales()).toContain("Yesterday £120.00");
  });

  // A fixed clock, with the computer on UTC: the greeting follows the business clock.
  it.each([
    { zone: "Pacific/Auckland", now: "2026-11-30T20:30:00Z", greeting: "Good morning" }, // 09:30 there
    { zone: "America/Los_Angeles", now: "2026-11-30T09:30:00Z", greeting: "Good morning" }, // 01:30 there
    { zone: "UTC", now: "2026-11-30T20:30:00Z", greeting: "Good evening" },
  ])("in $zone at $now, the greeting is $greeting", ({ zone, now, greeting }) => {
    process.env.TZ = "UTC";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    page.metrics = metrics();

    render(
      <TooltipProvider>
        <MemoryRouter>
          <Dashboard />
        </MemoryRouter>
      </TooltipProvider>,
      { wrapper: businessWrapper({ timeZone: zone }) },
    );

    expect(screen.getByText(greeting)).toBeTruthy();
  });
});

describe("the dashboard's outstanding payments", () => {
  afterEach(() => {
    page.bills = [];
    setFormatOverride(null);
  });

  it("are one amount per currency, never added across currencies (SPE-19)", () => {
    setFormatOverride("en-US");
    const bill = (id: string, amount: number, currency: string | null) => ({ id, supplierId: "SUP-1", amount, currency, paidAmount: 0, status: "unpaid", date: "2026-11-01" });
    page.bills = [bill("POR-1", 100, null), bill("POR-2", 40, "EUR"), bill("POR-3", 10, "GBP")];
    page.metrics = metrics({ unpaidAmounts: [{ currency: "GBP", amount: 110 }, { currency: "EUR", amount: 40 }] });
    renderDashboard();
    const text = tileText("Outstanding payments");
    expect(text).toContain("£110.00");
    expect(text).toContain("€40.00");
    expect(text).not.toContain("150");
  });

  it("open the bills still owed, filtered to them", () => {
    page.bills = [{ id: "POR-1", supplierId: "SUP-1", amount: 10, currency: null, paidAmount: 0, status: "unpaid", date: "2026-11-01" }];
    page.metrics = metrics({ unpaidAmounts: [{ currency: "GBP", amount: 10 }] });
    renderDashboard();
    const link = screen.getByText("Outstanding payments").closest(".kleaf-metric-tile")!.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/operations/suppliers-orders?tab=expenses&status=unpaid,partial");
  });
});
