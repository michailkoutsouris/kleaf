import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SuppliersOrdersPage from "./SuppliersOrdersPage";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { queryClient } from "@/lib/query-client";

const SUPPLIER = { id: "SUP-AAAABBBB", version: 1, name: "Aegean Parts", status: "active", currency: "EUR" };
const order = (id: string, status: string, total: number) => ({
  id,
  kind: "order",
  supplierId: SUPPLIER.id,
  supplierName: SUPPLIER.name,
  status,
  orderDate: "2026-11-02",
  receivedDate: status === "received" ? "2026-11-20" : null,
  subtotal: total,
  taxAmount: 0,
  total,
  currency: "EUR",
  paymentStatus: "unpaid",
  itemCount: 1,
  version: 1,
});

// The local service: the counts and the open orders' worth are its own, as the page shows them.
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/pageData.getProcurementPageData"))
        return Response.json({
          suppliers: [SUPPLIER],
          orders: [order("POR-A", "ordered", 120), order("POR-B", "received", 40), order("POR-C", "draft", 30)],
          inventoryItems: [],
          metrics: { suppliers: 1, activeOrders: 2, receivedOrders: 1, totalOrders: 3, pendingValue: [{ currency: "EUR", amount: 150 }] },
        });
      if (url.endsWith("/settings.getSettings")) return Response.json({ currency: "EUR", version: 1 });
      return Response.json(url.includes(".list") ? [] : null);
    }),
  );
});
afterEach(() => queryClient.clear());

const renderPage = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <PageActionsProvider>
        <MemoryRouter initialEntries={["/operations/suppliers-orders"]}>
          <SuppliersOrdersPage />
        </MemoryRouter>
      </PageActionsProvider>
    </QueryClientProvider>,
  );

describe("Suppliers & Orders metrics", () => {
  it("shows the service's counts and open orders' worth on the tiles", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: "Total Suppliers" })).toHaveAccessibleDescription("1");
    expect(screen.getByRole("button", { name: "Active Orders" })).toHaveAccessibleDescription(/^2\b.*3/);
    expect(screen.getByRole("button", { name: "Received" })).toHaveAccessibleDescription(/^1\b/);
    expect(screen.getByRole("button", { name: "Pending Value" })).toHaveAccessibleDescription("€150.00");
  });

  it("opens the orders tab filtered to the active orders from its tile", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Active Orders" }));

    expect(screen.getByRole("tab", { name: "Purchase orders" })).toHaveAttribute("aria-selected", "true");
    const rows = within(screen.getByRole("tabpanel", { name: "Purchase orders" })).getAllByRole("row");
    expect(rows.some((row) => row.textContent?.includes("POR-A"))).toBe(true);
    expect(rows.some((row) => row.textContent?.includes("POR-B"))).toBe(false);
  });
});
