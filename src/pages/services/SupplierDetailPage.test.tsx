import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { InventorySupplier } from "@/lib/storage";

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

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) =>
    name === "inventory.getInventorySupplier"
      ? { data: SUPPLIER, isPending: false }
      : { data: [], isPending: false },
}));

vi.mock("@/context/PageActionsContext", () => ({
  useSetPageActions: () => undefined,
}));

vi.mock("@/components/ui/value-line-bar-chart", () => ({
  ValueLineBarChart: () => null,
}));

vi.mock("@/components/services/ServicePageShell", () => ({
  OPERATION_PAGE_ACCENTS: { "suppliers-orders": "none" },
  ServicePageShell: ({ title, children }: { title?: ReactNode; children?: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
  ServicePageInitialSkeleton: () => null,
}));

vi.mock("@/components/suppliers/SupplierDialog", () => ({ default: () => null }));
vi.mock("@/components/suppliers/SupplierOrderHistoryDialog", () => ({
  SupplierOrderHistoryDialog: () => null,
}));

import SupplierDetailPage from "@/pages/services/SupplierDetailPage";

describe("SupplierDetailPage", () => {
  it("shows the address and the country as text, with no map and no outside request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <TooltipProvider delayDuration={0}>
        <MemoryRouter initialEntries={["/operations/suppliers-orders/supplier/SUP-AAAABBBB"]}>
          <Routes>
            <Route
              path="/operations/suppliers-orders/supplier/:supplierId"
              element={<SupplierDetailPage />}
            />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(await screen.findByRole("heading", { name: "Address details", level: 3 })).toBeInTheDocument();
    const addressFigure = screen.getByText("Industrial Area, Block 7, 570 22 Thessaloniki").parentElement!;
    expect(addressFigure).toHaveTextContent("Greece");
    expect(document.querySelector("iframe, canvas, .leaflet-container")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
