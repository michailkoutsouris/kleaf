import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import ProductBundleManager from "./ProductBundleManager";
import type { StoreCatalogItem } from "./catalog-storage";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const CATALOG: RpcFixture<"catalog.listCatalogItems"> = [
  { id: "PSV-SOAP", customName: "Soap", itemType: "product", categoryLabel: "" },
  { id: "PSV-TOWEL", customName: "Towel", itemType: "product", categoryLabel: "" },
];

/** The local service: it keeps the bundle's rows, which a save adds to or changes. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  let rows: RpcFixture<"productBundles.listBundleComponents"> = [
    { id: "PBC-1", childProductId: "PSV-SOAP", childProductName: "Soap", childProductType: "product", quantityRequired: 2, notes: "Lavender" },
  ];
  service = serveRpc({
    "productBundles.listBundleComponents": () => rows,
    "catalog.listCatalogItems": CATALOG,
    "productBundles.upsertBundleComponent": ({ id, childProductId, quantityRequired, notes }) => {
      const child = CATALOG.find((item) => item.id === childProductId)!;
      const saved = { id: id ?? undefined, childProductId, quantityRequired: quantityRequired ?? undefined, notes: notes ?? undefined, childProductName: child.customName, childProductType: child.itemType };
      rows = [...rows.filter((row) => row.id !== id), saved];
      return saved;
    },
  });
});
/** Every bundle save, without its clientMutationId. */
const saves = () => service.sent("productBundles.upsertBundleComponent").map(({ clientMutationId: _, ...args }) => args);

const product = { id: "PSV-KIT", customName: "Spa kit", itemType: "bundle" } as unknown as StoreCatalogItem;
const renderManager = () => renderInApp(<ProductBundleManager product={product} />);

describe("ProductBundleManager", () => {
  it("adds a picked item with a quantity of one, as components are added", async () => {
    const user = userEvent.setup();
    renderManager();
    const picker = await screen.findByRole("combobox", { name: /Add bundle item/ });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: /Towel/ }));

    expect(await screen.findByRole("spinbutton", { name: "Quantity: Towel" })).toHaveValue(1);
    expect(saves()).toEqual([{ id: expect.stringMatching(/^PBC-/), productId: "PSV-KIT", childProductId: "PSV-TOWEL", quantityRequired: 1 }]);
  });

  it("edits a quantity after the item is added and keeps its note", async () => {
    const user = userEvent.setup();
    renderManager();
    const quantity = await screen.findByRole("spinbutton", { name: "Quantity: Soap" });
    await user.type(quantity, "5");
    expect(saves()).toEqual([]);
    await user.tab();
    await waitFor(() => expect(saves()).toEqual([expect.objectContaining({ id: "PBC-1", quantityRequired: 25, notes: "Lavender" })]));
  });

  it("edits a component's note in its row and saves it when left", async () => {
    const user = userEvent.setup();
    renderManager();
    const notes = await screen.findByRole("textbox", { name: "Notes: Soap" });
    await user.clear(notes);
    await user.type(notes, "Rose");
    expect(saves()).toEqual([]);
    await user.tab();
    await waitFor(() => expect(saves()).toEqual([expect.objectContaining({ id: "PBC-1", quantityRequired: 2, notes: "Rose" })]));
  });
});
