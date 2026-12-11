import { render, screen } from "@testing-library/react";
import { recordRoute } from "@/lib/modules";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { InventorySupplier } from "@/lib/suppliers-storage";

const SUPPLIER: InventorySupplier = {
  id: "SUP-AAAABBBB",
  name: "Example Wholesale",
  address: "Industrial Area, Block 7",
  city: "Thessaloniki",
  postalCode: "570 22",
  country: "GRC",
  supplierType: "wholesaler",
  paymentTerms: "net_30",
  paymentMethod: "bank_transfer",
  currency: "EUR",
};

// The supplier the page finds (null: not there, e.g. deleted), and the reads it enables.
const found = vi.hoisted(() => ({ supplier: null as unknown, enabledReads: new Set<string>() }));
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string, _args: unknown, options?: { enabled?: boolean }) => {
    if (options?.enabled !== false) found.enabledReads.add(name);
    return name === "inventory.getInventorySupplier"
      ? { data: found.supplier, isPending: false }
      : { data: [], isPending: false };
  },
}));

vi.mock("@/context/PageActionsContext", () => ({
  useSetPageActions: () => undefined,
}));

vi.mock("@/components/ui/value-line-bar-chart", () => ({
  ValueLineBarChart: () => null,
}));

vi.mock("@/components/services/ServicePageShell", () => ({
  ServicePageShell: ({
    breadcrumbs,
    title,
    description,
    actions,
    metrics,
    children,
    state,
  }: {
    breadcrumbs?: ReactNode;
    title?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    metrics?: ReactNode;
    children?: ReactNode;
    state?: string;
  }) => (
    <div>
      <h1>{title}</h1>
      {state === "loading" ? <div data-testid="service-page-skeleton" /> : null}
      {state === "error" ? <p>Unable to load data. Please try again.</p> : null}
      {!state || state === "ready" ? (
        <>
          {metrics}
          {children}
        </>
      ) : null}
    </div>
  ),
}));

vi.mock("@/components/suppliers/SupplierDialog", () => ({ default: () => null }));
vi.mock("@/components/suppliers/SupplierOrderHistoryDialog", () => ({
  SupplierOrdersTable: () => null,
}));

import SupplierDetailPage from "@/pages/services/SupplierDetailPage";

const renderPage = () =>
  render(
    <TooltipProvider delayDuration={0}>
      <MemoryRouter initialEntries={["/operations/suppliers-orders/supplier/SUP-AAAABBBB"]}>
        <Routes>
          <Route
            path={recordRoute("suppliers-orders")}
            element={<SupplierDetailPage />}
          />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  );

describe("SupplierDetailPage", () => {
  it("shows the address and the country as text, with no map and no outside request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    found.supplier = SUPPLIER;

    renderPage();

    expect(await screen.findByRole("heading", { name: "Address details", level: 3 })).toBeInTheDocument();
    const addressFigure = screen.getByText("Industrial Area, Block 7, 570 22 Thessaloniki").closest("dl")!;
    expect(addressFigure).toHaveTextContent("Greece");
    expect(document.querySelector("iframe, canvas, .leaflet-container")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Regression (the ticket/18 merge onto ticket/17's catalog port): once the supplier's
  // products ran on the business file, a deleted supplier's page asked for them and got a 404.
  it("shows a supplier that isn't there as not found, without asking for its products", async () => {
    found.supplier = null;
    found.enabledReads.clear();

    renderPage();

    expect(await screen.findAllByText("No supplier found")).not.toHaveLength(0);
    expect(found.enabledReads).toContain("inventory.getInventorySupplier");
    expect(found.enabledReads).not.toContain("productSuppliers.listSupplierProducts");
  });
});
