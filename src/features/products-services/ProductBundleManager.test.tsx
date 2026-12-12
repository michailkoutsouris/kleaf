import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ProductBundleManager from "./ProductBundleManager";
import type { StoreCatalogItem } from "./catalog-storage";
import { queryClient } from "@/lib/query-client";

const CATALOG = [
  { id: "PSV-SOAP", customName: "Soap", itemType: "product", categoryLabel: "" },
  { id: "PSV-TOWEL", customName: "Towel", itemType: "product", categoryLabel: "" },
];

/** The local service: it keeps the bundle's rows, which a save adds to or changes; every save is kept in `saves`. */
let rows: Array<Record<string, unknown>> = [];
let saves: Array<Record<string, unknown>> = [];
beforeEach(() => {
  rows = [{ id: "PBC-1", childProductId: "PSV-SOAP", childProductName: "Soap", childProductType: "product", quantityRequired: 2, notes: "Lavender" }];
  saves = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "productBundles.listBundleComponents") return Response.json(rows);
      if (rpc === "catalog.listCatalogItems") return Response.json(CATALOG);
      if (rpc !== "productBundles.upsertBundleComponent") return Response.json(null);
      const { clientMutationId: _, ...args } = JSON.parse(String(init.body));
      saves.push(args);
      const child = CATALOG.find((item) => item.id === args.childProductId)!;
      const saved = { ...args, childProductName: child.customName, childProductType: child.itemType };
      rows = [...rows.filter((row) => row.id !== args.id), saved];
      return Response.json(saved);
    }),
  );
});
afterEach(() => queryClient.clear());

const product = { id: "PSV-KIT", customName: "Spa kit", itemType: "bundle" } as unknown as StoreCatalogItem;
const renderManager = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <ProductBundleManager product={product} />
    </QueryClientProvider>,
  );

describe("ProductBundleManager", () => {
  it("adds a picked item with a quantity of one, as components are added", async () => {
    const user = userEvent.setup();
    renderManager();
    const picker = await screen.findByRole("combobox", { name: /Add bundle item/ });
    await waitFor(() => expect(picker).toBeEnabled());
    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: /Towel/ }));

    expect(await screen.findByRole("spinbutton", { name: "Quantity: Towel" })).toHaveValue(1);
    expect(saves).toEqual([{ id: expect.stringMatching(/^PBC-/), productId: "PSV-KIT", childProductId: "PSV-TOWEL", quantityRequired: 1 }]);
  });

  it("edits a quantity after the item is added and keeps its note", async () => {
    const user = userEvent.setup();
    renderManager();
    const quantity = await screen.findByRole("spinbutton", { name: "Quantity: Soap" });
    await user.type(quantity, "5");
    expect(saves).toEqual([]);
    await user.tab();
    await waitFor(() => expect(saves).toEqual([expect.objectContaining({ id: "PBC-1", quantityRequired: 25, notes: "Lavender" })]));
  });

  it("edits a component's note in its row and saves it when left", async () => {
    const user = userEvent.setup();
    renderManager();
    const notes = await screen.findByRole("textbox", { name: "Notes: Soap" });
    await user.clear(notes);
    await user.type(notes, "Rose");
    expect(saves).toEqual([]);
    await user.tab();
    await waitFor(() => expect(saves).toEqual([expect.objectContaining({ id: "PBC-1", quantityRequired: 2, notes: "Rose" })]));
  });
});
