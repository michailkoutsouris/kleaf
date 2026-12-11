import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ProductComponentsManager from "@/components/catalog/ProductComponentsManager";
import type { InventoryItem } from "@/lib/inventory-storage";
import type { StoreCatalogItem } from "@/lib/catalog-storage";

const { toast } = vi.hoisted(() => ({
  toast: vi.fn(),
}));

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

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
  } as unknown as InventoryItem,
];

vi.mock("@/lib/catalog-storage", async () => ({
  ...(await vi.importActual<typeof import("@/lib/catalog-storage")>("@/lib/catalog-storage")),
  addProductComponent: vi.fn(),
  removeProductComponent: vi.fn(),
}));

// The manager reads its rows and the inventory over useRpcQuery; each test sets
// what those reads answer (the same objects every render, as the cache keeps them).
const reads: Record<string, unknown> = {};
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) => ({ data: reads[name], isPending: false, isError: false, refetch: vi.fn() }),
}));
beforeEach(() => {
  reads["productComponents.listProductComponents"] = { components: [], totalComponentCost: 0 };
  reads["inventory.listInventoryItems"] = inventoryItemsFixture;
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
    await user.type(screen.getByPlaceholderText("Search"), "inv-00002");
    await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveTextContent("Κάψουλες καφέ"));
  });

  it("shows an empty state when search matches nothing", async () => {
    const user = userEvent.setup();
    await openPicker(user);
    await user.type(screen.getByPlaceholderText("Search"), "zzz-no-match");
    expect(await screen.findByText("No matches")).toBeInTheDocument();
  });

  it("adds the picked item as a component", async () => {
    const { addProductComponent } = await import("@/lib/catalog-storage");
    vi.mocked(addProductComponent).mockResolvedValue({ id: "PIC-1", inventoryItemId: "ITM-B", itemName: "Κάψουλες καφέ", quantityRequired: 1, unitCost: 3 } as never);
    const user = userEvent.setup();
    await openPicker(user);
    await user.click(screen.getByRole("option", { name: /Κάψουλες καφέ/ }));
    expect(addProductComponent).toHaveBeenCalledWith("CAT-1", expect.objectContaining({ inventoryItemId: "ITM-B", quantityRequired: 1, unitCost: 3 }));
  });
});

describe("ProductComponentsManager costs", () => {
  it("counts the waste in the total and saves a quantity once it is left, not per keystroke", async () => {
    const storage = await import("@/lib/catalog-storage");
    reads["productComponents.listProductComponents"] = {
      // The total the service sent before the edit; the page works it out itself.
      totalComponentCost: 0,
      components: [{ id: "PIC-1", inventoryItemId: "ITM-A", itemName: "Kettle", quantityRequired: 2, unitCost: 10, wastePercent: 10 }],
    };
    vi.mocked(storage.addProductComponent).mockClear();
    const user = userEvent.setup();
    renderManager();

    const quantity = await screen.findByRole("spinbutton", { name: /Qty: Kettle/ });
    // 2 × 10 with 10% waste.
    expect(screen.getAllByText("£22.00").length).toBeGreaterThan(0);

    await user.type(quantity, "0");
    expect(screen.getAllByText("£220.00").length).toBeGreaterThan(0);
    expect(storage.addProductComponent).not.toHaveBeenCalled();
    await user.tab();
    expect(storage.addProductComponent).toHaveBeenCalledTimes(1);
    expect(storage.addProductComponent).toHaveBeenCalledWith("CAT-1", expect.objectContaining({ id: "PIC-1", quantityRequired: 20 }));
  });
});
