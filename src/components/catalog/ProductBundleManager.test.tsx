import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import ProductBundleManager from "@/components/catalog/ProductBundleManager";
import type { StoreCatalogItem } from "@/lib/catalog-storage";

const { saveBundleComponent, toast } = vi.hoisted(() => ({ saveBundleComponent: vi.fn(), toast: vi.fn() }));

// The real toast function is stable; a new one per render would reload the list.
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

vi.mock("@/lib/catalog-storage", async () => ({
  ...(await vi.importActual<typeof import("@/lib/catalog-storage")>("@/lib/catalog-storage")),
  saveBundleComponent,
  removeBundleComponent: vi.fn(),
}));

// The bundle's rows and the catalog come over useRpcQuery (the same objects every render, as the cache keeps them).
const READS: Record<string, unknown> = {
  "productBundles.listBundleComponents": [
    { id: "PBC-1", childProductId: "PSV-SOAP", childProductName: "Soap", childProductType: "product", quantityRequired: 2, notes: "Lavender" },
  ],
  "catalog.listCatalogItems": [
    { id: "PSV-SOAP", customName: "Soap", itemType: "product", categoryLabel: "" },
    { id: "PSV-TOWEL", customName: "Towel", itemType: "product", categoryLabel: "" },
  ],
};
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) => ({ data: READS[name], isPending: false, isError: false }),
}));

const product = { id: "PSV-KIT", customName: "Spa kit", itemType: "bundle" } as unknown as StoreCatalogItem;

describe("ProductBundleManager", () => {
  it("adds a picked item with a quantity of one, as components are added", async () => {
    saveBundleComponent.mockResolvedValueOnce({ id: "PBC-2", childProductId: "PSV-TOWEL", childProductName: "Towel", childProductType: "product", quantityRequired: 1 });
    const user = userEvent.setup();
    render(<ProductBundleManager product={product} />);
    const picker = await screen.findByRole("combobox", { name: /Add bundle item/ });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: /Towel/ }));
    expect(saveBundleComponent).toHaveBeenCalledWith("PSV-KIT", { childProductId: "PSV-TOWEL", quantityRequired: 1 });
    expect(await screen.findByRole("spinbutton", { name: "Quantity: Towel" })).toHaveValue(1);
  });

  it("edits a quantity after the item is added and keeps its note", async () => {
    saveBundleComponent.mockClear();
    saveBundleComponent.mockImplementation(async (_id, component) => component);
    const user = userEvent.setup();
    render(<ProductBundleManager product={product} />);
    const quantity = await screen.findByRole("spinbutton", { name: "Quantity: Soap" });
    await user.type(quantity, "5");
    expect(saveBundleComponent).not.toHaveBeenCalled();
    await user.tab();
    expect(saveBundleComponent).toHaveBeenCalledWith("PSV-KIT", expect.objectContaining({ id: "PBC-1", quantityRequired: 25, notes: "Lavender" }));
  });

  it("edits a component's note in its row and saves it when left", async () => {
    saveBundleComponent.mockClear();
    saveBundleComponent.mockImplementation(async (_id, component) => component);
    const user = userEvent.setup();
    render(<ProductBundleManager product={product} />);
    const notes = await screen.findByRole("textbox", { name: "Notes: Soap" });
    await user.clear(notes);
    await user.type(notes, "Rose");
    expect(saveBundleComponent).not.toHaveBeenCalled();
    await user.tab();
    expect(saveBundleComponent).toHaveBeenCalledWith("PSV-KIT", expect.objectContaining({ id: "PBC-1", quantityRequired: 2, notes: "Rose" }));
  });
});
