import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import InventoryItemDialog from "@/components/inventory/InventoryItemDialog";
import type { InventoryItem, InventorySupplier, ProductServiceTemplate } from "@/lib/storage";

const {
  toast,
  saveInventoryItem,
  getInventoryItemById,
  getInventorySuppliers,
  fetchProductServiceTemplates,
} = vi.hoisted(() => ({
  toast: vi.fn(),
  saveInventoryItem: vi.fn(),
  getInventoryItemById: vi.fn(),
  getInventorySuppliers: vi.fn(),
  fetchProductServiceTemplates: vi.fn(),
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

// LocationSelect reads via useRpcQuery (needs Auth + QueryClient providers this
// focused unit test doesn't wrap); stub it out.
vi.mock("@/components/locations/LocationSelect", () => ({
  LocationSelect: () => <div data-testid="location-select" />,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast,
  }),
}));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>("@/lib/storage");
  return {
    ...actual,
    saveInventoryItem,
    getInventoryItemById,
    getInventorySuppliers,
    fetchProductServiceTemplates,
  };
});

const supplierFixture: InventorySupplier = {
  id: "SUP-AAAA1111",
  name: "Acme Supplies",
  supplierType: "wholesaler",
  paymentTerms: "net_30",
  paymentMethod: "bank_transfer",
  currency: "EUR",
};

const templateFixture: ProductServiceTemplate = {
  id: "TPL-AAAA1111",
  categoryCode: "5610",
  categoryLabel: "Restaurant services",
  templateName: "Stocked Item",
  itemType: "product",
  vatRate: 24,
  unitLabel: "pcs",
};

const itemFixture: InventoryItem = {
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
  reorderPoint: 1,
  reorderQuantity: 2,
  primarySupplierId: "SUP-AAAA1111",
  primarySupplierName: "Acme Supplies",
  status: "active",
  trackStock: true,
  allowNegativeStock: false,
  isSellable: true,
  linkedCatalogItemId: "PSV-AAAA1111",
  linkedCatalogItemName: "Olive Oil",
  linkedCatalogSummary: {
    id: "PSV-AAAA1111",
    customName: "Olive Oil",
    templateId: "TPL-AAAA1111",
    itemType: "product",
    isActive: true,
    isMadeInHouse: true,
  },
  suppliers: [
    {
      id: "IAS-AAAA1111",
      supplierId: "SUP-AAAA1111",
      supplierName: "Acme Supplies",
      isPreferred: true,
    },
  ],
};

describe("InventoryItemDialog", () => {
  it("preserves public string ids and submits linked sellable inventory config", async () => {
    getInventorySuppliers.mockResolvedValue([supplierFixture]);
    fetchProductServiceTemplates.mockResolvedValue([templateFixture]);
    getInventoryItemById.mockResolvedValue(itemFixture);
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
          },
        ]}
        onUpdate={vi.fn()}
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
        sellableConfig: {
          enabled: true,
          templateId: "TPL-AAAA1111",
          isMadeInHouse: true,
        },
      }),
    );
  });

  it("keeps the item's serial or lot tracking, warranty and tax group when saving it", async () => {
    getInventorySuppliers.mockResolvedValue([supplierFixture]);
    fetchProductServiceTemplates.mockResolvedValue([templateFixture]);
    const tracked: InventoryItem = { ...itemFixture, trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" };
    getInventoryItemById.mockResolvedValue(tracked);
    saveInventoryItem.mockResolvedValue(tracked);

    render(<InventoryItemDialog open onClose={vi.fn()} item={tracked} categories={[]} onUpdate={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByDisplayValue("SKU-1")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /update item/i }));

    await waitFor(() => {
      expect(saveInventoryItem).toHaveBeenCalledWith(expect.objectContaining({ trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" }));
    });
  });
});
