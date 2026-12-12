import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SupplierDetailPage from "./SupplierDetailPage";
import type { InventorySupplier } from "./suppliers-storage";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { recordRoute } from "@/lib/modules";
import { queryClient } from "@/lib/query-client";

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

/** The local service: it finds `found` (null: not there, e.g. deleted); every request's URL is kept in `asked`. */
let found: InventorySupplier | null = null;
let asked: string[] = [];
beforeEach(() => {
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      if (url.endsWith("/inventory.getInventorySupplier")) return Response.json(found);
      if (url.endsWith("/settings.getSettings")) return Response.json({ currency: "EUR", version: 1 });
      return Response.json([]);
    }),
  );
});
afterEach(() => queryClient.clear());

const renderPage = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <PageActionsProvider>
        <MemoryRouter initialEntries={["/operations/suppliers-orders/supplier/SUP-AAAABBBB"]}>
          <Routes>
            <Route path={recordRoute("suppliers-orders")} element={<SupplierDetailPage />} />
          </Routes>
        </MemoryRouter>
      </PageActionsProvider>
    </QueryClientProvider>,
  );

describe("SupplierDetailPage", () => {
  it("shows the address and the country as text, with no map and no outside request", async () => {
    found = SUPPLIER;

    renderPage();

    expect(await screen.findByRole("heading", { name: "Address details", level: 3 })).toBeInTheDocument();
    const addressFigure = screen.getByText("Industrial Area, Block 7, 570 22 Thessaloniki").closest("dl")!;
    expect(addressFigure).toHaveTextContent("Greece");
    expect(document.querySelector("iframe, canvas, .leaflet-container")).toBeNull();
    expect(asked.every((url) => url.startsWith("/api/rpc/"))).toBe(true);
  });

  it("links the supplier's email and phone to the mail and phone apps", async () => {
    found = { ...SUPPLIER, email: "orders@example.test", phone: "+302310000000" };

    renderPage();

    expect(await screen.findByRole("link", { name: "orders@example.test" })).toHaveAttribute("href", "mailto:orders@example.test");
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "tel:+302310000000")).toBe(true);
  });

  // Regression: a deleted supplier's page asked for its products and got a 404.
  it("shows a supplier that isn't there as not found, without asking for its products", async () => {
    found = null;

    renderPage();

    expect(await screen.findAllByText("No supplier found")).not.toHaveLength(0);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(asked).toContain("/api/rpc/inventory.getInventorySupplier");
    expect(asked).not.toContain("/api/rpc/productSuppliers.listSupplierProducts");
  });
});
