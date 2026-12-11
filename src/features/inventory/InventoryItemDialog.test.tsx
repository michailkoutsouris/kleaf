import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import InventoryItemDialog from "./InventoryItemDialog";
import type { InventoryCategory, InventoryItemDetail } from "./inventory-storage";
import type { InventorySupplier } from "@/features/suppliers-orders/suppliers-storage";

const {
  toast,
  saveInventoryItem,
  getInventoryItemById,
  getInventorySuppliers,
} = vi.hoisted(() => ({
  toast: vi.fn(),
  saveInventoryItem: vi.fn(),
  getInventoryItemById: vi.fn(),
  getInventorySuppliers: vi.fn(),
}));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({
    currencyCode: "EUR",
  }),
}));

// The business file's tax groups (useTaxSettings reads settings through useRpcQuery).
vi.mock("@/hooks/use-tax-settings", () => {
  const settings = {
    taxCodes: [],
    taxGroups: [
      { id: "vat-24", label: { en: "VAT 24%" }, codes: [] },
      { id: "vat-13", label: { en: "VAT 13%" }, codes: [] },
    ],
    defaultTaxGroup: "vat-24",
  };
  return {
    useTaxSettings: () => ({
      settings,
      loaded: true,
      language: "en",
      wording: (w: Record<string, string>) => w?.en ?? "",
      groupLabel: (id: string | null) => settings.taxGroups.find((group) => group.id === id)?.label.en ?? "No tax",
    }),
  };
});

// The location picker reads its list over RPC; this focused test has no QueryClient.
// The dialog reads its suppliers and the item's full record through useRpcQuery.
const EMPTY: unknown[] = [];
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) => ({
    data:
      name === "inventory.listInventorySuppliers"
        ? getInventorySuppliers()
        : name === "inventory.getInventoryItem"
          ? getInventoryItemById()
          : EMPTY,
  }),
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

vi.mock("./inventory-storage", async () => ({
  ...(await vi.importActual<typeof import("./inventory-storage")>("./inventory-storage")),
  saveInventoryItem,
}));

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

describe("InventoryItemDialog", () => {
  it("preserves public string ids when saving", async () => {
    getInventorySuppliers.mockReturnValue([supplierFixture]);
    getInventoryItemById.mockReturnValue(itemFixture);
    saveInventoryItem.mockResolvedValue(itemFixture);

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
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue("SKU-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /update item/i }));

    await waitFor(() => {
      expect(saveInventoryItem).toHaveBeenCalled();
    });

    expect(saveInventoryItem).toHaveBeenCalledWith(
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
    getInventorySuppliers.mockReturnValue([supplierFixture]);
    const tracked: InventoryItemDetail = { ...itemFixture, trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" };
    getInventoryItemById.mockReturnValue(tracked);
    saveInventoryItem.mockResolvedValue(tracked);

    render(<InventoryItemDialog open onClose={vi.fn()} item={tracked} categories={[]} onSaved={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByDisplayValue("SKU-1")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /update item/i }));

    await waitFor(() => {
      expect(saveInventoryItem).toHaveBeenCalledWith(expect.objectContaining({ trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" }));
    });
  });

  it("opens an item with the saved values of every section on one page", async () => {
    getInventorySuppliers.mockReturnValue([supplierFixture]);
    getInventoryItemById.mockReturnValue(itemFixture);

    render(<InventoryItemDialog open onClose={vi.fn()} item={itemFixture} categories={[]} onSaved={vi.fn()} />);

    // No tabs: pricing, stock and suppliers are all there, filled in.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    // The item's own cost comes first; the supplier link below has one too.
    await waitFor(() => expect(screen.getAllByLabelText(/Cost Price/)[0]).toHaveValue(10));
    expect(screen.getByLabelText(/Selling Price/)).toHaveValue(16);
    expect(screen.getByLabelText("Minimum Stock")).toHaveValue(1);
    expect(screen.getByLabelText("Reorder Quantity")).toHaveValue(2);
    // Options that load after the dialog opens still show the saved choice.
    expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies");
  });

  it("says under each field what a new item still needs, and saves nothing", async () => {
    getInventorySuppliers.mockReturnValue([]);
    saveInventoryItem.mockClear();
    toast.mockClear();

    render(<InventoryItemDialog open onClose={vi.fn()} categories={[]} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));

    expect(await screen.findByText("SKU is required")).toBeInTheDocument();
    expect(screen.getByText("Item name is required")).toBeInTheDocument();
    // An emptied cost price is refused, as the form refused it: it is never read as zero.
    fireEvent.change(screen.getByLabelText(/Cost Price/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));
    expect(screen.getByText("Cost price is required")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /SKU/ })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: /SKU/ })).toHaveFocus();
    expect(saveInventoryItem).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();

    // Correcting a field clears its message.
    fireEvent.change(screen.getByRole("textbox", { name: /SKU/ }), { target: { value: "bolt-8" } });
    expect(screen.queryByText("SKU is required")).not.toBeInTheDocument();
  });
});
