import { screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import SupplierDetailPage from "./SupplierDetailPage";
import type { InventorySupplier } from "./suppliers-storage";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { recordRoute } from "@/lib/modules";
import { queryClient } from "@/lib/query-client";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

const SUPPLIER = {
  id: "SUP-AAAABBBB",
  version: 1,
  name: "Example Wholesale",
  address: "Industrial Area, Block 7",
  city: "Thessaloniki",
  postalCode: "570 22",
  country: "GRC",
  supplierType: "wholesaler",
  paymentTerms: "net_30",
  paymentMethod: "bank_transfer",
  currency: "EUR",
} as InventorySupplier;

/** The local service: it finds `found` (null: not there, e.g. deleted). */
let found: InventorySupplier | null = null;
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({ "suppliers.getSupplier": () => found as never });
});

const renderPage = () =>
  renderInApp(
    <PageActionsProvider>
      <MemoryRouter initialEntries={["/operations/suppliers-orders/supplier/SUP-AAAABBBB"]}>
        <Routes>
          <Route path={recordRoute("suppliers-orders")} element={<SupplierDetailPage />} />
        </Routes>
      </MemoryRouter>
    </PageActionsProvider>,
    { business: { currency: "EUR" } },
  );

describe("SupplierDetailPage", () => {
  it("shows the address and the country as text, with no map and no outside request", async () => {
    found = SUPPLIER;

    renderPage();

    expect(await screen.findByRole("heading", { name: "Address details", level: 3 })).toBeInTheDocument();
    const addressFigure = screen.getByText("Industrial Area, Block 7, 570 22 Thessaloniki").closest("dl")!;
    expect(addressFigure).toHaveTextContent("Greece");
    expect(document.querySelector("iframe, canvas, .leaflet-container")).toBeNull();
    expect(service.fetch.mock.calls.every(([url]) => url.startsWith("/api/rpc/"))).toBe(true);
  });

  it("links the supplier's email and phone to the mail and phone apps", async () => {
    found = { ...SUPPLIER, email: "orders@example.test", phone: "+302310000000" };

    renderPage();

    expect(await screen.findByRole("link", { name: "orders@example.test" })).toHaveAttribute("href", "mailto:orders@example.test");
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "tel:+302310000000")).toBe(true);
  });

  it("charts the purchase volume of each currency apart, never adding them up", async () => {
    found = SUPPLIER;
    const order = (id: string, currency: string, total: number) => ({ id, supplierId: SUPPLIER.id, status: "ordered", orderDate: "2026-05-04", currency, total, items: [] });
    service = serveRpc({
      "suppliers.getSupplier": () => found as never,
      "purchaseOrders.listPurchaseOrders": () => [order("POR-1", "EUR", 100), order("POR-2", "USD", 50)] as never,
    });

    renderPage();

    expect(await screen.findByText("Purchase volume: EUR")).toBeInTheDocument();
    expect(screen.getByText("Purchase volume: USD")).toBeInTheDocument();
  });

  // Regression: a deleted supplier's page asked for its products and got a 404.
  it("shows a supplier that isn't there as not found, without asking for its products", async () => {
    found = null;

    renderPage();

    expect(await screen.findAllByText("No supplier found")).not.toHaveLength(0);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(service.calls()).toContain("suppliers.getSupplier");
    expect(service.calls()).not.toContain("productSuppliers.listSupplierProducts");
  });
});
