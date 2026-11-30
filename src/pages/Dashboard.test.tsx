import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { setBusinessTimeZone, setFormatOverride } from "@/lib/formats";
import Dashboard from "@/pages/Dashboard";

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));
vi.mock("@/components/PageTransition", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// Two days of sales: the business's 30 November and its 1 December.
const sale = (date: string, totalAmount: number) => ({ id: date, date, posAmount: 0, totalAmount, registerAmount: totalAmount });
const page = vi.hoisted(() => ({ bills: [] as unknown[] }));
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) =>
    name === "pageData.getDashboardPageData"
      ? { data: { bills: page.bills, suppliers: [], sales: [sale("2026-11-30", 120), sale("2026-12-01", 45)] }, isPending: false }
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
const tileText = (title: string) => screen.getByText(title, { exact: true }).closest(".korvin-metric-tile")!.textContent;
// The Sales tile opens on Today.
const todaysSales = () => tileText("Sales");

describe("the dashboard's today", () => {
  const computerZone = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    setBusinessTimeZone(null);
    setFormatOverride(null);
    process.env.TZ = computerZone;
  });

  // A fixed clock, with the computer on UTC: today's sales are the business time zone's day.
  it.each([
    { zone: "America/Los_Angeles", now: "2026-12-01T07:30:00Z", amount: "£120.00" }, // 23:30 on 30 November there
    { zone: "Pacific/Auckland", now: "2026-11-30T10:30:00Z", amount: "£120.00" }, // 23:30 on 30 November there
    { zone: "Pacific/Auckland", now: "2026-11-30T11:30:00Z", amount: "£45.00" }, // 00:30 on 1 December there
  ])("in $zone at $now, today's sales are $amount", ({ zone, now, amount }) => {
    process.env.TZ = "UTC";
    setFormatOverride("en-US");
    setBusinessTimeZone(zone);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));

    render(
      <TooltipProvider>
        <MemoryRouter>
          <Dashboard />
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(todaysSales()).toContain(amount);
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
    renderDashboard();
    const text = tileText("Outstanding payments");
    expect(text).toContain("£110.00");
    expect(text).toContain("€40.00");
    expect(text).not.toContain("150");
  });

  it("open the bills still owed, filtered to them", () => {
    page.bills = [{ id: "POR-1", supplierId: "SUP-1", amount: 10, currency: null, paidAmount: 0, status: "unpaid", date: "2026-11-01" }];
    renderDashboard();
    const link = screen.getByText("Outstanding payments").closest(".korvin-metric-tile")!.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/operations/suppliers-orders?tab=bills&status=unpaid,partially_paid");
  });
});
