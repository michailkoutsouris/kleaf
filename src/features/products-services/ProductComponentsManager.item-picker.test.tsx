import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import ProductComponentsManager from "./ProductComponentsManager";
import type { InventoryItem } from "@/features/inventory/inventory-storage";
import type { StoreCatalogItem } from "./catalog-storage";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";
import { holdToConfirm } from "@/test/hold-to-confirm";

const inventoryItemsFixture: InventoryItem[] = [
  {
    id: "ITM-A",
    sku: "INV-00001",
    name: "Βραστήρας δωματίου",
    unit: "τεμ.",
    costPrice: 12,
    currentStock: 5,
    minimumStock: 1,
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
    reorderQuantity: 5,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
  } as unknown as InventoryItem,
];

/** The local service: the product's components are `components`. */
let components: RpcFixture<"productComponents.listProductComponents">["components"] = [];
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  components = [];
  service = serveRpc({
    // The service sends each row's totalCost; the page works out its own as quantities change.
    "productComponents.listProductComponents": () => ({ components, totalComponentCost: 0 }),
    "inventory.listInventoryItems": inventoryItemsFixture,
  });
});
/** Every component save, without its clientMutationId. */
const saves = () => service.sent("productComponents.upsertProductComponent").map(({ clientMutationId: _, ...args }) => args);

const product: StoreCatalogItem = {
  id: "CAT-1",
  customName: "Test Product",
  templateId: "tpl-1",
  isActive: true,
  createdAt: "2026-05-01T00:00:00.000Z",
  updatedAt: "2026-05-01T00:00:00.000Z",
} as unknown as StoreCatalogItem;

const renderManager = () => renderInApp(<ProductComponentsManager product={product} />, { business: { currency: "GBP" } });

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
    const user = userEvent.setup();
    await openPicker(user);
    await user.click(screen.getByRole("option", { name: /Κάψουλες καφέ/ }));
    await waitFor(() => expect(saves()).toEqual([expect.objectContaining({ productId: "CAT-1", inventoryItemId: "ITM-B", quantityRequired: 1, unitCost: 3 })]));
  });
});

describe("ProductComponentsManager costs", () => {
  it("counts the waste in the total and saves a quantity once it is left, not per keystroke", async () => {
    components = [{ id: "PIC-1", inventoryItemId: "ITM-A", itemName: "Kettle", quantityRequired: 2, unitCost: 10, wastePercent: 10, totalCost: 22 }];
    const user = userEvent.setup();
    renderManager();

    const quantity = await screen.findByRole("spinbutton", { name: /Quantity: Kettle/ });
    // 2 × 10 with 10% waste.
    expect(screen.getAllByText("£22.00").length).toBeGreaterThan(0);

    await user.type(quantity, "0");
    expect(screen.getAllByText("£220.00").length).toBeGreaterThan(0);
    expect(saves()).toEqual([]);
    await user.tab();
    await waitFor(() => expect(saves()).toEqual([expect.objectContaining({ id: "PIC-1", productId: "CAT-1", quantityRequired: 20 })]));
  });

  it("removes a component by holding its button, as a bundle's items are removed", async () => {
    components = [{ id: "PIC-1", inventoryItemId: "ITM-A", itemName: "Kettle", quantityRequired: 2, unitCost: 10, wastePercent: 10, totalCost: 22 }];
    renderManager();

    await holdToConfirm(await screen.findByRole("button", { name: /Hold to remove/ }));

    await waitFor(() => expect(service.sent("productComponents.deleteProductComponent")).toEqual([expect.objectContaining({ productId: "CAT-1", componentId: "PIC-1" })]));
    expect(await screen.findByText("No components added yet.")).toBeInTheDocument();
  });
});
