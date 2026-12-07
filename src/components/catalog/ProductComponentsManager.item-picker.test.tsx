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

/** Opens the Add Component picker once the inventory has loaded. */
async function openPicker(user: ReturnType<typeof userEvent.setup>) {
  renderManager();
  const picker = await screen.findByRole("combobox");
  await waitFor(() => expect(picker).toBeEnabled());
  await user.click(picker);
}

describe("ProductComponentsManager inventory item picker", () => {
  it("lists every inventory item with its code, stock and cost", async () => {
    const user = userEvent.setup();
    await openPicker(user);
    expect(screen.getByRole("option", { name: /Βραστήρας δωματίου/ })).toHaveTextContent("INV-00001");
    expect(screen.getByRole("option", { name: /Κάψουλες καφέ/ })).toHaveTextContent("30");
  });

  it("finds an item by its SKU even when names are Greek, best match first", async () => {
    const user = userEvent.setup();
    await openPicker(user);
    await user.type(screen.getByPlaceholderText(/search inventory items/i), "inv-00002");
    await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveTextContent("Κάψουλες καφέ"));
  });

  it("shows an empty state when search matches nothing", async () => {
    const user = userEvent.setup();
    await openPicker(user);
    await user.type(screen.getByPlaceholderText(/search inventory items/i), "zzz-no-match");
    expect(await screen.findByText(/no inventory items found matching your search/i)).toBeInTheDocument();
  });

  it("adds the picked item as a component", async () => {
    const { addProductComponent } = await import("@/lib/storage");
    vi.mocked(addProductComponent).mockResolvedValue({ id: "PIC-1", inventoryItemId: "ITM-B", itemName: "Κάψουλες καφέ", quantityRequired: 1, unitCost: 3 } as never);
    const user = userEvent.setup();
    await openPicker(user);
    await user.click(screen.getByRole("option", { name: /Κάψουλες καφέ/ }));
    expect(addProductComponent).toHaveBeenCalledWith("CAT-1", expect.objectContaining({ inventoryItemId: "ITM-B", quantityRequired: 1, unitCost: 3 }));
  });
});
