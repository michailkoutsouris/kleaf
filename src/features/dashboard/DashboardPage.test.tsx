import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setFormatOverride } from "@/lib/formats";
import { queryClient } from "@/lib/query-client";
import { businessWrapper } from "@/test/business";
import DashboardPage from "./DashboardPage";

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

/** The local service: a business in pounds, and the dashboard's bills and figures. */
const serve = (pageMetrics: Record<string, unknown> = metrics(), bills: unknown[] = []) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("settings.getSettings")) return Response.json({ currency: "GBP" });
      if (url.endsWith("pageData.getDashboardPageData")) {
        return Response.json({ bills, sales: [sale("2026-11-30", 120), sale("2026-12-01", 45)], metrics: pageMetrics });
      }
      if (url.endsWith("reminders.listReminders")) return Response.json({ reminders: [], counts: { total: 0, warning: 0 } });
      return Response.json([]);
    }),
  );

const renderDashboard = (timeZone?: string) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
    timeZone ? { wrapper: businessWrapper({ timeZone }) } : undefined,
  );

/** A tile's figures: its link reads them out as its description. */
const tile = (title: string) => screen.findByRole("link", { name: title });

afterEach(() => {
  queryClient.clear();
  setFormatOverride(null);
});

describe("the dashboard's today", () => {
  const computerZone = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = computerZone;
  });

  // The Sales tile opens on Today.
  it("shows the server's today and yesterday", async () => {
    setFormatOverride("en-US");
    serve();
    renderDashboard();
    await expect(tile("Sales")).resolves.toHaveAccessibleDescription(/£45\.00.*Yesterday £120\.00/);
  });

  // A fixed clock, with the computer on UTC: the greeting follows the business clock.
  it.each([
    { zone: "Pacific/Auckland", now: "2026-11-30T20:30:00Z", greeting: "Good morning" }, // 09:30 there
    { zone: "America/Los_Angeles", now: "2026-11-30T09:30:00Z", greeting: "Good morning" }, // 01:30 there
    { zone: "UTC", now: "2026-11-30T20:30:00Z", greeting: "Good evening" },
  ])("in $zone at $now, the greeting is $greeting", async ({ zone, now, greeting }) => {
    process.env.TZ = "UTC";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    serve();
    renderDashboard(zone);

    expect(await screen.findByText(greeting)).toBeInTheDocument();
  });
});

describe("the dashboard's outstanding payments", () => {
  const bill = (id: string, amount: number, currency: string | null) => ({ id, supplierId: "SUP-1", amount, currency, paidAmount: 0, status: "unpaid", date: "2026-11-01" });

  it("are one amount per currency, never added across currencies (SPE-19)", async () => {
    setFormatOverride("en-US");
    serve(metrics({ unpaidAmounts: [{ currency: "GBP", amount: 110 }, { currency: "EUR", amount: 40 }] }), [
      bill("POR-1", 100, null),
      bill("POR-2", 40, "EUR"),
      bill("POR-3", 10, "GBP"),
    ]);
    renderDashboard();
    const owed = await tile("Outstanding payments");
    expect(owed).toHaveAccessibleDescription(/£110\.00/);
    expect(owed).toHaveAccessibleDescription(/€40\.00/);
    expect(owed).not.toHaveAccessibleDescription(/150/);
  });

  it("open the bills still owed, filtered to them", async () => {
    serve(metrics({ unpaidAmounts: [{ currency: "GBP", amount: 10 }] }), [bill("POR-1", 10, null)]);
    renderDashboard();
    await expect(tile("Outstanding payments")).resolves.toHaveAttribute("href", "/operations/suppliers-orders?tab=expenses&status=unpaid,partial");
  });
});
