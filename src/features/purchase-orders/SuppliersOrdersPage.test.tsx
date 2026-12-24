import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import SuppliersOrdersPage from "./SuppliersOrdersPage";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const SUPPLIER = { id: "SUP-AAAABBBB", version: 1, name: "Aegean Parts", status: "active", currency: "EUR" } as const;
type Order = RpcFixture<"purchaseOrders.listPurchaseOrders">[number];
const order = (id: string, status: Order["status"], total: number): Order => ({
  id,
  kind: "order",
  supplierId: SUPPLIER.id,
  supplierName: SUPPLIER.name,
  status,
  orderDate: "2026-11-02",
  receivedDate: status === "received" ? "2026-11-20" : undefined,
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
  serveRpc({
    "pageData.getProcurementPageData": {
      suppliers: [SUPPLIER],
      orders: [order("POR-A", "ordered", 120), order("POR-B", "received", 40), order("POR-C", "draft", 30)],
      metrics: { suppliers: 1, activeOrders: 2, receivedOrders: 1, totalOrders: 3, pendingValue: [{ currency: "EUR", amount: 150 }] },
    },
  });
});

const renderPage = () =>
  renderInApp(
    <PageActionsProvider>
      <MemoryRouter initialEntries={["/operations/suppliers-orders"]}>
        <SuppliersOrdersPage />
      </MemoryRouter>
    </PageActionsProvider>,
    { business: { currency: "EUR" } },
  );

describe("Suppliers & Orders metrics", () => {
  it("shows the service's counts and open orders' worth on the tiles", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: "Total suppliers" })).toHaveAccessibleDescription("1");
    expect(screen.getByRole("button", { name: "Active orders" })).toHaveAccessibleDescription(/^2\b.*3/);
    expect(screen.getByRole("button", { name: "Received" })).toHaveAccessibleDescription(/^1\b/);
    expect(screen.getByRole("button", { name: "Pending value" })).toHaveAccessibleDescription("€150.00");
  });

  it("opens the orders tab filtered to the active orders from its tile", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Active orders" }));

    expect(screen.getByRole("tab", { name: "Purchase orders" })).toHaveAttribute("aria-selected", "true");
    const rows = within(screen.getByRole("tabpanel", { name: "Purchase orders" })).getAllByRole("row");
    expect(rows.some((row) => row.textContent?.includes("POR-A"))).toBe(true);
    expect(rows.some((row) => row.textContent?.includes("POR-B"))).toBe(false);
  });
});

describe("the Expenses tab", () => {
  it("shows when each expense is due, and nothing for one without a due date", async () => {
    const user = userEvent.setup();
    const expense = (id: string, dueDate: string | null) => ({ id, supplierId: SUPPLIER.id, name: id, kind: "expense" as const, amount: 10, currency: "EUR", status: "unpaid" as const, paidAmount: 0, payments: [], date: "2026-11-02", dueDate, orderStatus: "draft" as const, version: 1, createdAt: 0, updatedAt: 0 });
    serveRpc({
      "pageData.getProcurementPageData": { suppliers: [SUPPLIER], orders: [], metrics: { suppliers: 1, activeOrders: 0, receivedOrders: 0, totalOrders: 0, pendingValue: [] } },
      "pageData.getExpensesPageData": { bills: [expense("POR-DUE1", "2026-12-02"), expense("POR-NONE", null)] },
      "recurringExpenses.listRecurringExpenses": [],
    });
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Expenses" }));

    const [dated, undated] = [await screen.findByRole("row", { name: /POR-DUE1/ }), screen.getByRole("row", { name: /POR-NONE/ })];
    const column = screen.getAllByRole("columnheader").findIndex((header) => header.textContent?.includes("Due date"));
    expect(within(dated).getAllByRole("cell")[column]).toHaveTextContent("12/02/2026");
    expect(within(undated).getAllByRole("cell")[column]).not.toHaveTextContent(/\d/);
  });
});

describe("an expense on the Orders tab", () => {
  it("opens the bill form, the one editor an expense has", async () => {
    const user = userEvent.setup();
    serveRpc({
      "pageData.getProcurementPageData": {
        suppliers: [SUPPLIER],
        orders: [{ ...order("POR-EXP1", "draft", 55), kind: "expense", notes: "Fuel", payments: [] }],
        metrics: { suppliers: 1, activeOrders: 0, receivedOrders: 0, totalOrders: 1, pendingValue: [] },
      },
    });
    renderPage();

    await user.click(await screen.findByRole("tab", { name: "Purchase orders" }));
    const row = (await screen.findAllByRole("row")).find((candidate) => candidate.textContent?.includes("POR-EXP1"))!;
    await user.click(within(row).getByRole("button", { name: "Edit expense" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit expense" });
    expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveValue("Fuel");
  });
});
