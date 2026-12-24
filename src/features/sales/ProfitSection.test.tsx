import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import type { RpcResult } from "@/lib/rpc-api";
import { renderPage } from "@/test/render";
import { serveRpc } from "@/test/service";
import { ProfitSection } from "./ProfitSection";

const downloadCsv = vi.hoisted(() => vi.fn());
vi.mock("@/lib/csv-export", () => ({ downloadCsv }));

type Profit = RpcResult<"reports.getProfit">;
const figures = (fields: Partial<Profit["totals"]> = {}) => ({ net: 0, knownNet: 0, serviceNet: 0, unknownNet: 0, cost: 0, profit: 0, margin: null, ...fields });
const YEAR: Profit = {
  from: "2026-01-01",
  to: "2026-12-31",
  currency: "EUR",
  costsIncludeTax: true,
  totals: { ...figures({ net: 200, knownNet: 120, serviceNet: 30, unknownNet: 50, cost: 62, profit: 88 }), expenses: 40 },
  byItem: [
    { key: "PSV-WASH", name: "Wash", quantity: 1, ...figures({ net: 30, serviceNet: 30, profit: 30 }) },
    { key: "PSV-FILTER", name: "Oil filter", quantity: 12, ...figures({ net: 120, knownNet: 120, cost: 62, profit: 58, margin: 58 / 120 }) },
    { key: ":Old part", name: "Old part", quantity: 1, ...figures({ net: 50, unknownNet: 50 }) },
  ],
  byCustomer: [
    { key: "", name: "", ...figures({ net: 80, serviceNet: 30, unknownNet: 50, profit: 30 }) },
    { key: "CUS-1", name: "Eleni", ...figures({ net: 120, knownNet: 120, cost: 62, profit: 58, margin: 58 / 120 }) },
  ],
  byMonth: [
    { key: "2026-05", ...figures(), expenses: 40 },
    { key: "2026-06", ...figures({ net: 200, knownNet: 120, serviceNet: 30, unknownNet: 50, cost: 62, profit: 88 }), expenses: 0 },
  ],
  otherCurrencies: [{ currency: "USD", amount: 50 }],
};
const NOTHING: Profit = { ...YEAR, totals: { ...figures(), expenses: 0 }, byItem: [], byCustomer: [], byMonth: [], otherCurrencies: [] };

let answer: Profit;
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
  answer = YEAR;
  service = serveRpc({
    "settings.getSettings": { version: 3 },
    "reports.getProfit": () => answer,
    "settings.updateProcurementSettings": ({ costsIncludeTax }) => {
      answer = { ...answer, costsIncludeTax: costsIncludeTax! };
      return { version: 4 } as never;
    },
  });
});
afterEach(() => void vi.useRealTimers());

const open = () => renderPage(<ProfitSection />, { business: { currency: "EUR" } });
const tile = async (title: string) => (await screen.findByText(title, { selector: "p, p > a" })).closest<HTMLElement>(".kleaf-metric-tile")!;
/** The table's rows as text, without the header. */
const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));

describe("the Profit tab", () => {
  it("asks once whether typed costs include tax, in place of the figures, and shows them once answered", async () => {
    answer = { ...YEAR, costsIncludeTax: null };
    const user = userEvent.setup();
    open();
    expect(await screen.findByText("Do the costs you type include tax?")).toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "No, they are without tax" }));
    expect(await service.firstSent("settings.updateProcurementSettings")).toEqual({ costsIncludeTax: false, expectedVersion: 3, clientMutationId: expect.any(String) });
    // The change push refreshes every read in the app.
    void queryClient.invalidateQueries();
    expect(await tile("Gross profit")).toHaveTextContent("€88.00");
    expect(screen.queryByText("Do the costs you type include tax?")).not.toBeInTheDocument();
  });

  it("keeps sales with no known cost out of the profit and the margin, says how to fix it, and links to the expenses", async () => {
    open();
    await screen.findByText("Oil filter");
    expect(await tile("Net sales")).toHaveTextContent("€200.00");
    // 150 of the 200 are goods whose cost is known and services: 88 of them is 58.7%, not 44%.
    expect(await tile("Gross profit")).toHaveTextContent("€88.0058.7% margin");
    expect(await tile("Cost not known")).toHaveTextContent("€50.00of €200.0025%");
    expect(await tile("Expenses")).toHaveTextContent("€40.00");
    expect(screen.getByRole("link", { name: "Expenses" })).toHaveAttribute("href", "/operations/suppliers-orders?tab=expenses");
    expect(screen.getByText(/sell the product from a stock item and receive its orders with prices/)).toBeInTheDocument();
    expect(screen.getByText(/Services have no goods in them/)).toBeInTheDocument();
    expect(screen.getByText(/Net sales in other currencies/)).toHaveTextContent("$50.00");
  });

  it("lists items, customers and months, each from the one answer, and saves what it shows as a CSV", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Oil filter");
    // Most profit first; a service and an unknown cost have no margin.
    expect(rows()).toEqual([
      ["Oil filter", "12", "€120.00", "€62.00", "€58.00", "48.3%", "—"],
      ["Wash", "1", "€30.00", "—", "€30.00", "—", "—"],
      ["Old part", "1", "€50.00", "—", "—", "—", "€50.00"],
    ]);
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(downloadCsv).toHaveBeenCalledWith(
      "kleaf-profit-by-item-2026-12-24.csv",
      ["Item", "Quantity", "Net sales", "Cost of goods", "Gross profit", "Profit margin", "Cost not known"],
      expect.arrayContaining([["Oil filter", 12, "120.00", "62.00", "58.00", 48.3, "0.00"]]),
    );

    await user.click(screen.getByRole("radio", { name: "Customer" }));
    expect(rows().map(([name]) => name)).toEqual(["Eleni", "Walk-in customer"]);
    await user.click(screen.getByRole("radio", { name: "Month" }));
    expect(rows()).toEqual([
      ["May 2026", "—", "—", "—", "—", "—", "€40.00"],
      ["June 2026", "€200.00", "€62.00", "€88.00", "58.7%", "€50.00", "—"],
    ]);
    expect(service.sent("reports.getProfit")).toEqual([{ from: "2026-01-01", to: "2026-12-31" }]);
  });

  it("asks for the period picked, and says when nothing happened in it", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Oil filter");
    answer = NOTHING;
    await user.click(screen.getByRole("button", { name: "Last year" }));
    expect(await screen.findByText("Nothing was sold or spent in this period")).toBeInTheDocument();
    expect(service.sent("reports.getProfit").at(-1)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(screen.getByRole("button", { name: "Last year" })).toHaveAttribute("aria-pressed", "true");
  });
});
