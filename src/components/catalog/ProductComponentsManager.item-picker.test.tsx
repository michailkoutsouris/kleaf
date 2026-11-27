import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import ProductComponentsManager from "@/components/catalog/ProductComponentsManager";
import type { InventoryItem, StoreCatalogItem } from "@/lib/storage";

const { toast } = vi.hoisted(() => ({
  toast: vi.fn(),
}));

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}));

const inventoryItemsFixture: InventoryItem[] = [
  {
    id: "ITM-A",
    sku: "INV-00001",
    name: "Βραστήρας δωματίου",
    unit: "τεμ.",
    costPrice: 12,
    currentStock: 5,
    minimumStock: 1,
    reorderPoint: 1,
    reorderQuantity: 1,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
    isSellable: false,
  } as unknown as InventoryItem,
  {
    id: "ITM-B",
    sku: "INV-00002",
    name: "Κάψουλες καφέ",
    unit: "τεμ.",
    costPrice: 3,
    currentStock: 30,
    minimumStock: 5,
    reorderPoint: 5,
    reorderQuantity: 5,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
    isSellable: false,
  } as unknown as InventoryItem,
];

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>(
    "@/lib/storage",
  );
  return {
    ...actual,
    getProductComponents: vi.fn().mockResolvedValue([]),
    getInventoryItemsForProductComponents: vi
      .fn()
      .mockImplementation(async () => inventoryItemsFixture),
    addProductComponent: vi.fn(),
    removeProductComponent: vi.fn(),
  };
});

const product: StoreCatalogItem = {
  id: "CAT-1",
  customName: "Test Product",
  templateId: "tpl-1",
  isActive: true,
  createdAt: "2026-05-01T00:00:00.000Z",
  updatedAt: "2026-05-01T00:00:00.000Z",
} as unknown as StoreCatalogItem;

const renderManager = () => render(<ProductComponentsManager product={product} />);

describe("ProductComponentsManager inventory item picker", () => {
  it("renders a browse list of items when the search field is empty", async () => {
    renderManager();
    await waitFor(() => {
      expect(screen.getByText("Βραστήρας δωματίου")).toBeInTheDocument();
      expect(screen.getByText("Κάψουλες καφέ")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/browse inventory items, or type to filter/i),
    ).toBeInTheDocument();
  });

  it("filters by SKU even when names are Greek", async () => {
    const user = userEvent.setup();
    renderManager();
    await waitFor(() => {
      expect(screen.getByText("Βραστήρας δωματίου")).toBeInTheDocument();
    });
    const searchInput = screen.getByPlaceholderText(/search inventory items/i);
    await user.type(searchInput, "inv-00002");
    await waitFor(() => {
      expect(screen.getByText("Κάψουλες καφέ")).toBeInTheDocument();
      expect(screen.queryByText("Βραστήρας δωματίου")).not.toBeInTheDocument();
    });
  });

  it("shows an empty state when search matches nothing", async () => {
    const user = userEvent.setup();
    renderManager();
    await waitFor(() => {
      expect(screen.getByText("Βραστήρας δωματίου")).toBeInTheDocument();
    });
    const searchInput = screen.getByPlaceholderText(/search inventory items/i);
    await user.type(searchInput, "zzz-no-match");
    await waitFor(() => {
      expect(
        screen.getByText(/no inventory items found matching your search/i),
      ).toBeInTheDocument();
    });
  });
});
