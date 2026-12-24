import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CatalogItemDialog from "./CatalogItemDialog";
import type { ProductServiceTemplate, StoreCatalogItem } from "./catalog-storage";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const code = (id: string, rate: number, label: string) => ({ id, label: { en: label }, rate, kind: "standard" as const, note: {}, applyOnTop: false });
/** A business file in euros, with the tax groups a Greek business file's setup seeded. */
const SETTINGS: RpcFixture<"settings.getSettings"> = {
  version: 1,
  currency: "EUR",
  taxCodes: [code("vat-24", 24, "VAT 24%"), code("vat-13", 13, "VAT 13%")],
  taxGroups: [
    { id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat-24"] },
    { id: "vat-13", label: { en: "VAT 13%" }, codes: ["vat-13"] },
  ],
  defaultTaxGroup: "vat-24",
};

/** The local service: no lists of its own; a catalog save answers the fixture. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({ "settings.getSettings": SETTINGS, "catalog.upsertCatalogItem": () => catalogItemFixture });
});

const render = (ui: ReactElement) => renderInApp(ui, { business: { currency: "EUR" } });
/** The one catalog save, once it is sent. */
const saved = async () => {
  await waitFor(() => expect(service.sent("catalog.upsertCatalogItem")).toHaveLength(1));
  return service.sent("catalog.upsertCatalogItem")[0];
};

const templateFixture: ProductServiceTemplate = {
  id: "TPL-AAAABBBB",
  categoryCode: "CAT-Z",
  categoryLabel: "Zeta",
  templateName: "Zulu Template",
  itemType: "product",
  unitLabel: "pcs",
  description: "Template description from AADE",
  sectorCode: "A",
};

const catalogItemFixture = {
  id: "PSV-AAAABBBB",
  version: 1,
  templateId: "TPL-AAAABBBB",
  categoryCode: "CAT-Z",
  categoryLabel: "Zeta",
  templateName: "Zulu Template",
  customName: "Zulu Product",
  defaultPrice: 12,
  unitLabel: "pcs",
  itemType: "product",
  isActive: true,
  isMadeInHouse: false,
  notes: null,
} as StoreCatalogItem;

describe("the stock item a product is sold from", () => {
  const serveStock = () => {
    service = serveRpc({
      "settings.getSettings": SETTINGS,
      "catalog.upsertCatalogItem": () => catalogItemFixture,
      "inventory.listInventoryItems": [{ id: "ITM-1", name: "Filter", sku: "F-1", unit: "pcs", currentStock: 10, costPrice: 5, status: "active" }] as never,
    });
  };

  it("is picked on the product, sent with it, and goes when the product is made in house", async () => {
    const user = userEvent.setup();
    serveStock();
    render(<CatalogItemDialog open item={catalogItemFixture} onClose={vi.fn()} />);
    await user.click(await screen.findByRole("combobox", { name: "Stock item" }));
    await user.click(await screen.findByRole("option", { name: /^Filter/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await saved()).toMatchObject({ inventoryItemId: "ITM-1", isMadeInHouse: false });
    await user.click(screen.getByRole("switch", { name: "Made in house" }));
    expect(screen.queryByRole("combobox", { name: "Stock item" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(service.sent("catalog.upsertCatalogItem")[1]).toMatchObject({ inventoryItemId: null, isMadeInHouse: true }));
  });

  it("is shown on a product that has one, and kept by an edit of something else", async () => {
    const user = userEvent.setup();
    serveStock();
    render(<CatalogItemDialog open item={{ ...catalogItemFixture, inventoryItemId: "ITM-1" }} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Stock item" })).toHaveTextContent("Filter"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await saved()).toMatchObject({ inventoryItemId: "ITM-1" });
  });
});

describe("CatalogItemDialog", () => {
  it("creates the item from its template, reports it and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSaved = vi.fn();

    render(
      <CatalogItemDialog
        open
       
        template={templateFixture}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Add catalog item" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSaved).toHaveBeenCalledWith(catalogItemFixture);
    expect(await saved()).toMatchObject({ customName: "Zulu Template", defaultPrice: 0, templateId: templateFixture.id });
  });

  it("updates the item it edits", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(<CatalogItemDialog open item={catalogItemFixture} onClose={vi.fn()} onSaved={onSaved} />);

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(catalogItemFixture));
    expect(await saved()).toMatchObject({ id: "PSV-AAAABBBB", templateId: "TPL-AAAABBBB", customName: "Zulu Product" });
  });

  it("saves the item's supplier links with it, and a removed link with the save, not before", async () => {
    const user = userEvent.setup();
    service.answer({
      "suppliers.listSuppliers": () => [{ id: "SUP-ACME0001", name: "Acme" }, { id: "SUP-BETA0001", name: "Beta" }],
      "productSuppliers.listProductSuppliers": () => [
        { id: "PSS-1", supplierId: "SUP-ACME0001", supplierName: "Acme", costPrice: 4, isPrimary: true },
        { id: "PSS-2", supplierId: "SUP-BETA0001", supplierName: "Beta", costPrice: 5, isPrimary: false },
      ],
    });
    render(<CatalogItemDialog open item={catalogItemFixture} onClose={vi.fn()} />);

    const remove = await screen.findAllByRole("button", { name: "Remove supplier" });
    await user.click(remove[1]);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect((await saved()).suppliers).toEqual([expect.objectContaining({ supplierId: "SUP-ACME0001", costPrice: 4, isPrimary: true })]);
  });

  it("shows template reference metadata without repeating prefilled title and description in the summary", () => {
    render(
      <CatalogItemDialog
        open
       
        template={templateFixture}
        onClose={vi.fn()}
      />,
    );

    // The classification is a section of facts: shown, not edited.
    const summary = screen.getByRole("heading", { name: "Classification" }).closest("section");
    expect(summary).not.toBeNull();

    const summaryRegion = summary as HTMLElement;
    expect(within(summaryRegion).getByText("Zeta")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("CAT-Z")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("Section A — Agriculture, forestry and fishing")).toBeInTheDocument();
    expect(within(summaryRegion).queryByText("Zulu Template")).not.toBeInTheDocument();
    expect(
      within(summaryRegion).queryByText("Template description from AADE"),
    ).not.toBeInTheDocument();

    expect(screen.getByDisplayValue("Zulu Template")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Template description from AADE"),
    ).toBeInTheDocument();
  });

  it("shows where components will be linked once made in house is enabled on a new item", async () => {
    const user = userEvent.setup();

    render(
      <CatalogItemDialog
        open
       
        template={templateFixture}
        onClose={vi.fn()}
      />,
    );

    // One scrolling page: no tabs hide a part of the form.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    const hint = "Save this catalog item first, then return here to link the inventory components it consumes.";
    expect(screen.queryByText(hint)).not.toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Made in house" }));

    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("saves the item type the owner picks, whatever the template's classification", async () => {
    const user = userEvent.setup();
    render(
      <CatalogItemDialog
        open
       
        template={{ ...templateFixture, itemType: "service", unitLabel: "service" }}
        onClose={vi.fn()}
      />,
    );

    const itemType = screen.getByRole("combobox", { name: "Item type" });
    expect(itemType).toHaveTextContent("Service");
    await user.click(itemType);
    await user.click(screen.getByRole("option", { name: "Product" }));
    await user.click(screen.getByRole("button", { name: "Add catalog item" }));

    expect(await saved()).toMatchObject({ itemType: "product", unitLabel: "service" });
  });

  it("offers the business file's tax groups, starting from the business default, and saves the one picked", async () => {
    const user = userEvent.setup();
    render(<CatalogItemDialog open onClose={vi.fn()} />);

    await user.type(screen.getByRole("textbox", { name: /Display name/ }), "Window cleaning");
    const taxGroup = screen.getByRole("combobox", { name: "Tax group" });
    await waitFor(() => expect(taxGroup).toHaveTextContent("VAT 24%"));
    await user.click(taxGroup);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["VAT 24%", "VAT 13%"]);
    await user.click(screen.getByRole("option", { name: "VAT 13%" }));
    await user.click(screen.getByRole("button", { name: "Add catalog item" }));

    expect(await saved()).toMatchObject({ taxGroupId: "vat-13" });
    expect(await saved()).not.toHaveProperty("vatRate");
  });

  it("shows an item's own tax group when editing it", async () => {
    render(
      <CatalogItemDialog
        open
       
        item={{ ...catalogItemFixture, taxGroupId: "vat-13" }}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Tax group" })).toHaveTextContent("VAT 13%"));
  });

  it.each([
    ["an empty", "", "service"],
    ["a non-numeric", "n/a", "product"],
  ])("keeps the owner's item type with %s classification code (regression: the old classifiers disagreed on these)", async (_, code, itemType) => {
    const user = userEvent.setup();
    render(
      <CatalogItemDialog
        open
       
        template={{ ...templateFixture, categoryCode: code, itemType: itemType === "service" ? "product" : "service" }}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Item type" }));
    await user.click(screen.getByRole("option", { name: itemType === "service" ? "Service" : "Product" }));
    await user.click(screen.getByRole("button", { name: "Add catalog item" }));

    expect(await saved()).toMatchObject({ itemType });
  });

  it("saves a manual item with no classification code", async () => {
    const user = userEvent.setup();
    render(<CatalogItemDialog open onClose={vi.fn()} />);

    await user.type(screen.getByRole("textbox", { name: /Display name/ }), "Window cleaning");
    await user.click(screen.getByRole("combobox", { name: "Item type" }));
    await user.click(screen.getByRole("option", { name: "Service" }));
    await user.click(screen.getByRole("button", { name: "Add catalog item" }));

    const item = await saved();
    expect(item).toMatchObject({
      customName: "Window cleaning",
      itemType: "service",
      manualTemplate: expect.objectContaining({ templateName: "Window cleaning", itemType: "service" }),
    });
    expect(item.manualTemplate).not.toHaveProperty("categoryCode");
  });

  it("shows a saved item's suppliers on the same page as its details, under the same footer", async () => {
    render(
      <CatalogItemDialog
        open
       
        item={catalogItemFixture}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue(catalogItemFixture.customName)).toBeInTheDocument();
    expect(await screen.findByText("No suppliers available. Add suppliers first.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});
