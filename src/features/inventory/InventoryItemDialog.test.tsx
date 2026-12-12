import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import InventoryItemDialog from "./InventoryItemDialog";
import type { InventoryCategory, InventoryItemDetail } from "./inventory-storage";
import type { InventorySupplier } from "@/features/suppliers-orders/suppliers-storage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const supplierFixture = {
  id: "SUP-AAAA1111",
  version: 1,
  name: "Acme Supplies",
  supplierType: "wholesaler",
  paymentTerms: "net_30",
  paymentMethod: "bank_transfer",
  currency: "EUR",
} as InventorySupplier;

const itemFixture = {
  id: "ITM-AAAA1111",
  sku: "SKU-1",
  name: "Olive Oil",
  categoryId: "CTG-AAAA1111",
  categoryName: "Pantry",
  unit: "pcs",
  costPrice: 10,
  sellingPrice: 16,
  currentStock: 5,
  minimumStock: 1,
  reorderQuantity: 2,
  primarySupplierId: "SUP-AAAA1111",
  primarySupplierName: "Acme Supplies",
  status: "active",
  trackStock: true,
  allowNegativeStock: false,
  suppliers: [
    {
      id: "IAS-AAAA1111",
      supplierId: "SUP-AAAA1111",
      supplierName: "Acme Supplies",
      isPreferred: true,
    },
  ],
} as InventoryItemDetail;

/**
 * The local service: the business's tax groups, its suppliers, the item's full
 * record, and a save that echoes what it was sent. Returns what the dialog saved.
 */
function serve(item: InventoryItemDetail | null, suppliers: InventorySupplier[] = [supplierFixture]) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const name = url.replace("/api/rpc/", "");
    const args = JSON.parse(String(init?.body ?? "{}"));
    if (name === "settings.getSettings") {
      return Response.json({
        currency: "EUR",
        taxCodes: [],
        taxGroups: [
          { id: "vat-24", label: { en: "VAT 24%" }, codes: [] },
          { id: "vat-13", label: { en: "VAT 13%" }, codes: [] },
        ],
        defaultTaxGroup: "vat-24",
      });
    }
    if (name === "inventory.listInventorySuppliers") return Response.json(suppliers);
    if (name === "inventory.getInventoryItem") return Response.json(item);
    if (name === "inventory.upsertInventoryItem") return Response.json({ ...item, ...args });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.filter(([url]) => url === "/api/rpc/inventory.upsertInventoryItem").map(([, init]) => JSON.parse(String(init?.body)));
}

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;

afterEach(() => queryClient.clear());

describe("InventoryItemDialog", () => {
  it("preserves public string ids when saving", async () => {
    const saved = serve(itemFixture);

    render(
      <InventoryItemDialog
        open
        onClose={vi.fn()}
        item={itemFixture}
        categories={[
          {
            id: "CTG-AAAA1111",
            name: "Pantry",
            sortOrder: 0,
          } as InventoryCategory,
        ]}
        onSaved={vi.fn()}
      />,
      { wrapper },
    );

    expect(await screen.findByDisplayValue("SKU-1")).toBeInTheDocument();
    // The supplier list has loaded, so the save keeps the item's supplier.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
    fireEvent.click(screen.getByRole("button", { name: /update item/i }));

    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toEqual(
      expect.objectContaining({
        categoryId: "CTG-AAAA1111",
        primarySupplierId: "SUP-AAAA1111",
        suppliers: [
          expect.objectContaining({
            supplierId: "SUP-AAAA1111",
          }),
        ],
      }),
    );
  });

  it("keeps the item's serial or lot tracking, warranty and tax group when saving it", async () => {
    const tracked: InventoryItemDetail = { ...itemFixture, trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" };
    const saved = serve(tracked);

    render(<InventoryItemDialog open onClose={vi.fn()} item={tracked} categories={[]} onSaved={vi.fn()} />, { wrapper });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
    fireEvent.click(screen.getByRole("button", { name: /update item/i }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" })]));
  });

  it("opens an item with the saved values of every section on one page", async () => {
    serve(itemFixture);

    render(<InventoryItemDialog open onClose={vi.fn()} item={itemFixture} categories={[]} onSaved={vi.fn()} />, { wrapper });

    // No tabs: pricing, stock and suppliers are all there, filled in.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    // The item's own cost comes first; the supplier link below has one too.
    await waitFor(() => expect(screen.getAllByLabelText(/Cost Price/)[0]).toHaveValue(10));
    expect(screen.getByLabelText(/Selling Price/)).toHaveValue(16);
    expect(screen.getByLabelText("Minimum Stock")).toHaveValue(1);
    expect(screen.getByLabelText("Reorder Quantity")).toHaveValue(2);
    // Options that load after the dialog opens still show the saved choice.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
  });

  it("says under each field what a new item still needs, and saves nothing", async () => {
    const saved = serve(null, []);

    render(<InventoryItemDialog open onClose={vi.fn()} categories={[]} onSaved={vi.fn()} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));

    expect(await screen.findByText("SKU is required")).toBeInTheDocument();
    expect(screen.getByText("Item name is required")).toBeInTheDocument();
    // An emptied cost price is refused, as the form refused it: it is never read as zero.
    fireEvent.change(screen.getByLabelText(/Cost Price/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));
    expect(screen.getByText("Cost price is required")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /SKU/ })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: /SKU/ })).toHaveFocus();
    expect(saved()).toEqual([]);
    expect(toast).not.toHaveBeenCalled();

    // Correcting a field clears its message.
    fireEvent.change(screen.getByRole("textbox", { name: /SKU/ }), { target: { value: "bolt-8" } });
    expect(screen.queryByText("SKU is required")).not.toBeInTheDocument();
  });
});
