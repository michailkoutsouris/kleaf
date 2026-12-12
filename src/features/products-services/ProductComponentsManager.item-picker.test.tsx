import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ProductComponentsManager from "./ProductComponentsManager";
import type { InventoryItem } from "@/features/inventory/inventory-storage";
import type { StoreCatalogItem } from "./catalog-storage";
import { queryClient } from "@/lib/query-client";
import { businessWrapper } from "@/test/business";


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

/** The local service: the product's components are `components`; every component save is kept in `saves`. */
let components: Array<Record<string, unknown>> = [];
let saves: Array<Record<string, unknown>> = [];
beforeEach(() => {
  components = [];
  saves = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      // The service sends each row's totalCost; the page works out its own as quantities change.
      if (rpc === "productComponents.listProductComponents") return Response.json({ components, totalComponentCost: 0 });
      if (rpc === "inventory.listInventoryItems") return Response.json(inventoryItemsFixture);
      if (rpc !== "productComponents.upsertProductComponent") return Response.json(null);
      const { clientMutationId: _, ...args } = JSON.parse(String(init.body));
      saves.push(args);
      return Response.json(args);
    }),
  );
});
afterEach(() => queryClient.clear());

const product: StoreCatalogItem = {
  id: "CAT-1",
  customName: "Test Product",
  templateId: "tpl-1",
  isActive: true,
  createdAt: "2026-05-01T00:00:00.000Z",
  updatedAt: "2026-05-01T00:00:00.000Z",
} as unknown as StoreCatalogItem;

const renderManager = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <ProductComponentsManager product={product} />
    </QueryClientProvider>,
    { wrapper: businessWrapper({ currency: "GBP" }) },
  );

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
    await waitFor(() => expect(saves).toEqual([expect.objectContaining({ productId: "CAT-1", inventoryItemId: "ITM-B", quantityRequired: 1, unitCost: 3 })]));
  });
});

describe("ProductComponentsManager costs", () => {
  it("counts the waste in the total and saves a quantity once it is left, not per keystroke", async () => {
    components = [{ id: "PIC-1", inventoryItemId: "ITM-A", itemName: "Kettle", quantityRequired: 2, unitCost: 10, wastePercent: 10, totalCost: 22 }];
    const user = userEvent.setup();
    renderManager();

    const quantity = await screen.findByRole("spinbutton", { name: /Qty: Kettle/ });
    // 2 × 10 with 10% waste.
    expect(screen.getAllByText("£22.00").length).toBeGreaterThan(0);

    await user.type(quantity, "0");
    expect(screen.getAllByText("£220.00").length).toBeGreaterThan(0);
    expect(saves).toEqual([]);
    await user.tab();
    await waitFor(() => expect(saves).toEqual([expect.objectContaining({ id: "PIC-1", productId: "CAT-1", quantityRequired: 20 })]));
  });
});
