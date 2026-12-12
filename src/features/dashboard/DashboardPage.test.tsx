import { screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setFormatOverride } from "@/lib/formats";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";
import DashboardPage from "./DashboardPage";

type PageData = RpcFixture<"pageData.getDashboardPageData">;

// Two days of sales: the business's 30 November and its 1 December.
const sale = (date: string, totalSales: number) => ({ id: date, date, totalSales, currency: "GBP" });
const inBusiness = (amount: number) => [{ currency: "GBP", amount }];
// The server counts the figures on the business day (service/src/routes/pageData.ts); the page shows them.
const metrics = (overrides: PageData["metrics"] = {}): PageData["metrics"] => ({
  totalBills: 0,
  unpaidAmounts: [],
  todaySales: inBusiness(45),
  yesterdaySales: inBusiness(120),
  monthSales: inBusiness(45),
  lastMonthSales: inBusiness(120),
  allTimeIncome: inBusiness(165),
  ...overrides,
});

type Reminders = RpcFixture<"reminders.listReminders">["reminders"];

/** The local service: the dashboard's bills and figures. */
const serve = (pageMetrics = metrics(), bills: PageData["bills"] = [], sales = [sale("2026-11-30", 120), sale("2026-12-01", 45)], reminders: Reminders = []) =>
  serveRpc({
    "pageData.getDashboardPageData": { bills, sales, metrics: pageMetrics },
    "reminders.listReminders": { reminders, counts: { total: reminders.length, warning: 0 } },
  });

/** The dashboard of a business in pounds. */
const renderDashboard = (timeZone?: string) =>
  renderInApp(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
    { business: { timeZone, currency: "GBP" } },
  );

/** A tile's figures: its link reads them out as its description. */
const tile = (title: string) => screen.findByRole("link", { name: title });

afterEach(() => {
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
    await expect(tile("Sales")).resolves.toHaveAccessibleDescription(/£45\.00.*Yesterday: £120\.00/);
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
  const bill = (id: string, amount: number, currency: string) => ({ id, supplierId: "SUP-1", amount, currency, paidAmount: 0, status: "unpaid" as const, date: "2026-11-01" });

  it("are one amount per currency, never added across currencies (SPE-19)", async () => {
    setFormatOverride("en-US");
    serve(metrics({ unpaidAmounts: [{ currency: "GBP", amount: 110 }, { currency: "EUR", amount: 40 }] }), [
      bill("POR-1", 100, "GBP"),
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
    serve(metrics({ unpaidAmounts: [{ currency: "GBP", amount: 10 }] }), [bill("POR-1", 10, "GBP")]);
    renderDashboard();
    await expect(tile("Outstanding payments")).resolves.toHaveAttribute("href", "/operations/suppliers-orders?tab=expenses");
  });
});

describe("a business with no sales or bills yet", () => {
  it("still shows what needs attention beside the empty sales figures", async () => {
    const lowStock: Reminders = [
      { id: "low_stock:ITM-OIL00001", category: "low_stock", severity: "warning", title: "Oil 5W30", entityId: "ITM-OIL00001", link: { to: "inventory", id: "ITM-OIL00001" }, meta: { stock: 2, min: 5 } },
    ];
    serve(metrics(), [], [], lowStock);
    renderDashboard();
    expect(await screen.findByText("No data")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Oil 5W30/ })).toBeInTheDocument();
  });
});
