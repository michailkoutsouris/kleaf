// The catalog of products and services on the business file, through the
// local service's dispatch. The owner decides whether an item is a product, a
// service or a bundle; the classification code is optional and never overrides
// that choice.
import { describe, expect, it } from "vitest";

import { taxGroupRate } from "../../../src/shared/tax-engine";
import type { LocalService } from "../../src/local/service";
import { call, freshBusinessFile, inspect, versionOf, clientOf, addLocation } from "./helpers";


const saveItem = (service: LocalService, args: Record<string, unknown>) =>
  call(service, "catalog.upsertCatalogItem", { clientMutationId: crypto.randomUUID(), ...args });

/** A business file with a default location, ready for catalog items. */
async function catalogFile() {
  const file = await freshBusinessFile();
  await addLocation(file.service, "Central Warehouse", "warehouse");
  return file;
}

describe("catalog items", () => {
  it("are created, read, listed, edited and deleted by public id", async () => {
    const { service } = await catalogFile();
    const args = {
      customName: "Web Dev",
      defaultPrice: 100,
      unitLabel: "hour",
      itemType: "service",
      manualTemplate: { categoryCode: "62", categoryLabel: "Programming", templateName: "Web Dev" },
      clientMutationId: "c-svc",
      id: "PSV-AAAA1111",
    };
    const created = await saveItem(service, args);
    expect(created).toMatchObject({ customName: "Web Dev", defaultPrice: 100, itemType: "service", unitLabel: "hour", version: 1 });
    expect(created.id).toMatch(/^PSV-/);

    // A repeated client mutation id replays the first result.
    expect(await saveItem(service, args)).toEqual(created);
    await expect(saveItem(service, { ...args, customName: "SHOULD NOT CHANGE" })).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });

    expect(await call(service, "catalog.getCatalogItem", { id: created.id })).toEqual(created);
    // A list row is the item as it was saved, its location included (the edit dialog keeps it).
    expect(await call(service, "catalog.listCatalogItems")).toEqual([created]);
    expect(created.locationId).toMatch(/^LOC-/);

    const updated = await saveItem(service, {
      id: created.id,
      expectedVersion: await versionOf(service, "catalog.getCatalogItem", created.id),
      templateId: created.templateId,
      customName: "Web Development",
      defaultPrice: 120,
      unitLabel: "hour",
    });
    expect(updated).toMatchObject({ id: created.id, customName: "Web Development", defaultPrice: 120, version: 2 });

    expect(await call(service, "catalog.deleteCatalogItem", { id: created.id, clientMutationId: "c-del" })).toEqual({
      success: true,
    });
    expect(await call(service, "catalog.getCatalogItem", { id: created.id })).toBeNull();
    expect(await call(service, "catalog.listCatalogItems")).toEqual([]);
  });

  it("keep an appointment duration on any topic, a product included", async () => {
    const { service } = await catalogFile();
    const product = await saveItem(service, {
      customName: "Fitted tyre",
      itemType: "product",
      appointmentDurationMinutes: 45,
      manualTemplate: { categoryCode: "45", categoryLabel: "Motor trade", templateName: "Fitted tyre" },
    });
    expect(product).toMatchObject({ itemType: "product", isAppointmentTopic: true, appointmentDurationMinutes: 45 });
  });

  it("refuse a second item from the same template", async () => {
    const { service } = await catalogFile();
    const first = await saveItem(service, {
      customName: "Spark Plug",
      manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Spark Plug" },
    });

    await expect(saveItem(service, { templateId: first.templateId, customName: "Dup" })).rejects.toMatchObject({
      status: 409,
      message: "Template already added to catalog",
    });
  });
});

describe("the Greek starter catalog", () => {
  it("lists its templates with unit codes the UI translates, filtered by sector, type and search", async () => {
    const { service } = await freshBusinessFile({}, { country: "GR" });

    const all = await call(service, "catalog.listTemplates", { limit: 2000 });
    expect(all).toHaveLength(651);
    expect(new Set(all.map((t: any) => t.unitLabel))).toEqual(new Set(["pcs", "service", "night"]));
    expect(all).toContainEqual({
      id: "TPL-NACE9621",
      categoryCode: "9621",
      categoryLabel: "Δραστηριότητες κομμωτηρίων και κουρείων",
      templateName: "Δραστηριότητες κομμωτηρίων και κουρείων",
      sectorCode: "S",
      itemType: "service",
      unitLabel: "service",
    });

    const lodging = await call(service, "catalog.listTemplates", { sector: "I", limit: 2000 });
    expect(lodging.length).toBeGreaterThan(0);
    expect(lodging.every((t: any) => t.sectorCode === "I" && /^5[56]/.test(t.categoryCode))).toBe(true);
    expect(lodging).toContainEqual(expect.objectContaining({ categoryCode: "5510", unitLabel: "night" }));

    const hair = await call(service, "catalog.listTemplates", { query: "κομμωτ" });
    expect(hair.map((t: any) => t.id)).toEqual(["TPL-NACE9621"]);
    expect(await call(service, "catalog.listTemplates", { query: "9621" })).toEqual(hair);
    const services = await call(service, "catalog.listTemplates", { type: "service", limit: 2000 });
    expect(services.every((t: any) => t.itemType === "service")).toBe(true);
    // The page's multi-select filters send several sectors (and types) at once.
    const lodgingOrServices = await call(service, "catalog.listTemplates", { sector: ["I", "S"], type: ["service", "product"], limit: 2000 });
    const sectors = new Set(lodgingOrServices.map((t: any) => t.sectorCode));
    expect([...sectors].sort()).toEqual(["I", "S"]);
    expect(await call(service, "catalog.listTemplates", { limit: 5 })).toHaveLength(5);
  });

  it("derives a template's displayed rate from the business's default tax group, never a stored copy", async () => {
    const rate = async (setup?: { country: string; currency?: string }) => {
      const { service } = await freshBusinessFile({}, setup);
      const settings = await call(service, "settings.getSettings", {});
      return taxGroupRate(settings);
    };
    expect(await rate({ country: "GR" })).toBe(24);
    expect(await rate({ country: "DE" })).toBe(19);
    expect(await rate()).toBe(0); // no country, no tax setup
  });

  it("creates an item from a template, which keeps its classification and unit", async () => {
    const { service } = await catalogFile();
    const item = await saveItem(service, { templateId: "TPL-NACE9621", customName: "Haircut", defaultPrice: 15 });

    expect(item).toMatchObject({
      templateId: "TPL-NACE9621",
      customName: "Haircut",
      itemType: "service",
      unitLabel: "service",
      categoryCode: "9621",
      categoryLabel: "Δραστηριότητες κομμωτηρίων και κουρείων",
    });
    expect(await call(service, "catalog.listCatalogItems", {})).toEqual([expect.objectContaining({ id: item.id })]);
  });
});

describe("bundles", () => {
  const bundleFile = async () => {
    const file = await catalogFile();
    const item = (customName: string, itemType: string) =>
      saveItem(file.service, { customName, itemType, defaultPrice: 10, manualTemplate: { templateName: customName } });
    return { ...file, parent: await item("Combo", "bundle"), child: await item("Child Item", "product"), item };
  };
  const upsertLink = (service: LocalService, args: Record<string, unknown>) =>
    call(service, "productBundles.upsertBundleComponent", { clientMutationId: crypto.randomUUID(), ...args });

  it("save, list and delete their items, and a repeated client mutation id adds no second row", async () => {
    const { service, path, parent, child } = await bundleFile();
    const args = { id: "PBC-TEST0001", productId: parent.id, childProductId: child.id, quantityRequired: 2, clientMutationId: "bl1" };

    const link = await upsertLink(service, args);
    expect(link).toEqual({
      id: "PBC-TEST0001",
      childProductId: child.id,
      childProductName: "Child Item",
      childProductType: "product",
      childIsMadeInHouse: false,
      quantityRequired: 2,
      notes: undefined,
      version: 1,
    });
    expect(await upsertLink(service, args)).toEqual(link);
    expect(await call(service, "productBundles.listBundleComponents", { productId: parent.id })).toEqual([link]);
    expect(await call(service, "catalog.getCatalogItem", { id: parent.id })).toMatchObject({
      compositionType: "bundle",
      componentCount: 1,
    });
    const db = await inspect(path);
    expect(db.all("SELECT public_id, quantity_required FROM product_service_bundle_components")).toEqual([
      { public_id: "PBC-TEST0001", quantity_required: 2 },
    ]);

    const remove = { productId: parent.id, componentId: link.id, clientMutationId: "bl-del" };
    expect(await call(service, "productBundles.deleteBundleComponent", remove)).toEqual({ success: true });
    expect(await call(service, "productBundles.deleteBundleComponent", remove)).toEqual({ success: true });
    expect(await call(service, "productBundles.listBundleComponents", { productId: parent.id })).toEqual([]);
    expect(db.all("SELECT deleted_at IS NOT NULL AS deleted FROM product_service_bundle_components")).toEqual([{ deleted: 1 }]);
  });

  it("take an edit at the version listed, and leave the bundle's own version alone", async () => {
    const { service, parent, child } = await bundleFile();
    await upsertLink(service, { productId: parent.id, childProductId: child.id, quantityRequired: 2 });
    const [link] = await call(service, "productBundles.listBundleComponents", { productId: parent.id });
    const edit = { id: link.id, productId: parent.id, childProductId: child.id, quantityRequired: 5, expectedVersion: link.version };
    expect(await upsertLink(service, edit)).toMatchObject({ id: link.id, quantityRequired: 5, version: link.version + 1 });
    await expect(upsertLink(service, edit)).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    // The bundle's dialog is open while its items are saved: its own save still fits.
    expect((await call(service, "catalog.getCatalogItem", { id: parent.id })).version).toBe(parent.version);
  });

  it("refuse an item that is not a bundle, the bundle itself, a nested bundle and a quantity of zero", async () => {
    const { service, parent, child, item } = await bundleFile();
    const other = await item("Other Combo", "bundle");
    const refused = [
      [{ productId: child.id, childProductId: parent.id, quantityRequired: 1 }, "Only bundle catalog items can define bundle items"],
      [{ productId: parent.id, childProductId: parent.id, quantityRequired: 1 }, "A bundle cannot include itself"],
      [{ productId: parent.id, childProductId: other.id, quantityRequired: 1 }, "Nested bundles are not supported yet"],
      [{ productId: parent.id, childProductId: child.id, quantityRequired: 0 }, "Bundle item quantity must be greater than zero"],
    ] as const;
    for (const [args, message] of refused) {
      await expect(upsertLink(service, args), message).rejects.toMatchObject({ message });
    }
    expect(await call(service, "productBundles.listBundleComponents", { productId: parent.id })).toEqual([]);
  });
});

/** An inventory item and two suppliers, through their own handlers. */
async function seedStock(service: LocalService) {
  const { mutate } = clientOf(service);
  await mutate("inventory.upsertInventoryItem", { id: "ITM-BOLT0001", sku: "SK1", name: "Bolt", currentStock: 5, costPrice: 5 });
  await mutate("suppliers.upsertSupplier", { id: "SUP-ACME0001", name: "Acme" });
  await mutate("suppliers.upsertSupplier", { id: "SUP-BETA0001", name: "Beta" });
}

describe("inventory components", () => {
  it("make only a product made in house: a service sent with the flag keeps none", async () => {
    const { service } = await catalogFile();
    const service_ = await saveItem(service, {
      customName: "Fitting",
      itemType: "service",
      isMadeInHouse: true,
      manualTemplate: { templateName: "Fitting" },
    });
    expect(service_).toMatchObject({ isMadeInHouse: false, compositionType: "none" });
  });

  it("cost their quantity with waste, keep one row per inventory item, and list where an item is used", async () => {
    const { service } = await catalogFile();
    await seedStock(service);
    const product = await saveItem(service, {
      customName: "Assembled Widget",
      itemType: "product",
      isMadeInHouse: true,
      manualTemplate: { templateName: "Assembled Widget" },
    });
    const upsert = (quantityRequired: number) =>
      call(service, "productComponents.upsertProductComponent", {
        productId: product.id,
        inventoryItemId: "ITM-BOLT0001",
        quantityRequired,
        unitCost: 5,
        wastePercent: 10,
        clientMutationId: crypto.randomUUID(),
      });

    expect(await upsert(2)).toMatchObject({ inventoryItemId: "ITM-BOLT0001", itemName: "Bolt", totalCost: 11 });
    await upsert(3); // the same inventory item again: an update

    const list = async () => (await call(service, "productComponents.listProductComponents", { productId: product.id })).components;
    // An edit names the row and the version it was listed at; the item's own version stays, so its open dialog can still save.
    const [listed] = await list();
    await call(service, "productComponents.upsertProductComponent", {
      id: listed.id,
      expectedVersion: listed.version,
      productId: product.id,
      inventoryItemId: "ITM-BOLT0001",
      quantityRequired: 4,
      unitCost: 5,
      wastePercent: 0,
      clientMutationId: crypto.randomUUID(),
    });
    expect((await call(service, "catalog.getCatalogItem", { id: product.id })).version).toBe(product.version);

    const [component] = await list();
    expect(component).toMatchObject({ id: listed.id, quantityRequired: 4, version: listed.version + 1, totalCost: 20 });
    expect(
      await call(service, "productComponents.deleteProductComponent", {
        productId: product.id,
        componentId: component.id,
        clientMutationId: crypto.randomUUID(),
      }),
    ).toEqual({ success: true });
    expect((await call(service, "productComponents.listProductComponents", { productId: product.id })).components).toEqual([]);
  });
});

describe("the barcode of a product", () => {
  it("is its stock item's, in every catalog read, and finds it; one sold from no stock item has none", async () => {
    const { service } = await catalogFile();
    const bolt = await clientOf(service).mutate("inventory.upsertInventoryItem", { sku: "SK1", name: "Bolt", barcode: "5201234567890" });
    const sold = await saveItem(service, { customName: "Bolt, loose", itemType: "product", inventoryItemId: bolt.id, manualTemplate: { templateName: "Bolt, loose" } });
    const plain = await saveItem(service, { customName: "Wash", itemType: "service", manualTemplate: { templateName: "Wash" } });
    expect([sold.barcode, plain.barcode]).toEqual(["5201234567890", null]);

    expect(await call(service, "catalog.getCatalogItem", { id: sold.id })).toMatchObject({ barcode: "5201234567890" });
    const list: Array<{ id: string; barcode: string | null }> = await call(service, "catalog.listCatalogItems");
    expect(new Map(list.map((item) => [item.id, item.barcode]))).toEqual(new Map([[sold.id, "5201234567890"], [plain.id, null]]));
    expect((await call(service, "pageData.searchRecords", { query: "5201234567890" })).catalogItems.map((item: { id: string }) => item.id)).toEqual([sold.id]);
  });
});

describe("product suppliers", () => {
  it("keep one primary supplier, whose cost the catalog shows, and are listed by supplier", async () => {
    const { service } = await catalogFile();
    await seedStock(service);
    const product = await saveItem(service, { customName: "Widget", manualTemplate: { templateName: "Widget" } });
    const link = (supplierId: string, costPrice: number) =>
      call(service, "productSuppliers.upsertProductSupplier", {
        productId: product.id,
        supplierId,
        costPrice,
        isPrimary: true,
        clientMutationId: crypto.randomUUID(),
      });

    const acme = await link("SUP-ACME0001", 4);
    expect(acme).toMatchObject({ supplierId: "SUP-ACME0001", supplierName: "Acme", isPrimary: true });
    expect(await call(service, "productSuppliers.listSupplierProducts", { supplierId: "SUP-ACME0001" })).toEqual([
      expect.objectContaining({ productId: product.id }),
    ]);
    await link("SUP-BETA0001", 2.999);
    const links = await call(service, "productSuppliers.listProductSuppliers", { productId: product.id });
    expect(links.map((l: any) => [l.supplierName, l.isPrimary, l.costPrice])).toEqual([
      ["Beta", true, 3],
      ["Acme", false, 4],
    ]);
    expect(await call(service, "catalog.listCatalogItems")).toEqual([
      expect.objectContaining({ id: product.id, costPrice: 3, supplierCount: 2 }),
    ]);
  });

  it("are saved with the item: sent links replace the item's, left out they stay", async () => {
    const { service } = await catalogFile();
    await seedStock(service);
    const links = (id: string) => call(service, "productSuppliers.listProductSuppliers", { productId: id });
    const created = await saveItem(service, {
      customName: "Widget",
      manualTemplate: { templateName: "Widget" },
      suppliers: [
        { supplierId: "SUP-ACME0001", costPrice: 4, isPrimary: true },
        { supplierId: "SUP-BETA0001", costPrice: 5, isPrimary: true },
      ],
    });
    // One preferred supplier: the first one sent.
    expect((await links(created.id)).map((l: any) => [l.supplierName, l.isPrimary, l.costPrice])).toEqual([
      ["Acme", true, 4],
      ["Beta", false, 5],
    ]);
    const acmeId = (await links(created.id))[0].id;

    const edited = await saveItem(service, {
      id: created.id,
      expectedVersion: await versionOf(service, "catalog.getCatalogItem", created.id),
      templateId: created.templateId,
      customName: "Widget",
      suppliers: [{ supplierId: "SUP-ACME0001", costPrice: 3.5, isPrimary: true }],
    });
    // The kept supplier keeps its link; the one left out is removed.
    expect(await links(created.id)).toEqual([expect.objectContaining({ id: acmeId, costPrice: 3.5 })]);
    expect(edited.version).toBe(await versionOf(service, "catalog.getCatalogItem", created.id));

    await saveItem(service, {
      id: created.id,
      expectedVersion: edited.version,
      templateId: created.templateId,
      customName: "Widget renamed",
    });
    expect(await links(created.id)).toHaveLength(1);
  });
});

describe("the item type", () => {
  it("is the owner's choice: a classification code the old classifier read the other way never overrides it", async () => {
    const { service } = await catalogFile();
    // The old classifier made division 62 a service and division 47 a product.
    const product = await saveItem(service, {
      customName: "Boxed software",
      itemType: "product",
      manualTemplate: { categoryCode: "62", categoryLabel: "Programming", templateName: "Boxed software" },
    });
    const service47 = await saveItem(service, {
      customName: "Gift wrapping",
      itemType: "service",
      manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Gift wrapping" },
    });
    expect([product.itemType, service47.itemType]).toEqual(["product", "service"]);

    // An edit that does not mention the type keeps it; one that does changes it.
    const kept = await saveItem(service, { id: product.id, expectedVersion: await versionOf(service, "catalog.getCatalogItem", product.id), templateId: product.templateId, customName: "Boxed software v2" });
    expect(kept.itemType).toBe("product");
    const changed = await saveItem(service, {
      id: service47.id,
      expectedVersion: await versionOf(service, "catalog.getCatalogItem", service47.id),
      templateId: service47.templateId,
      customName: "Gift wrapping",
      itemType: "product",
    });
    expect(changed.itemType).toBe("product");
    expect((await call(service, "catalog.listCatalogItems")).map((i: any) => [i.customName, i.itemType])).toEqual([
      ["Boxed software v2", "product"],
      ["Gift wrapping", "product"],
    ]);
  });

  it("stays the owner's choice with an empty or non-numeric classification code (regression: the old classifiers disagreed on these)", async () => {
    const { service } = await catalogFile();
    const saved = [];
    for (const [categoryCode, itemType] of [["", "service"], ["", "product"], ["n/a", "service"], ["ΚΑΔ", "product"]]) {
      const templateName = `${itemType} ${categoryCode || "blank"}`;
      saved.push(await saveItem(service, { customName: templateName, itemType, manualTemplate: { categoryCode, templateName } }));
    }

    expect(saved.map((item: any) => item.itemType)).toEqual(["service", "product", "service", "product"]);
    expect((await call(service, "catalog.listCatalogItems")).map((i: any) => [i.customName, i.itemType])).toEqual([
      ["product blank", "product"],
      ["product ΚΑΔ", "product"],
      ["service blank", "service"],
      ["service n/a", "service"],
    ]);
  });

  it("needs no classification code at all", async () => {
    const { service, path } = await catalogFile();
    const saved = await saveItem(service, {
      customName: "Window cleaning",
      itemType: "service",
      unitLabel: "hour",
      manualTemplate: { templateName: "Window cleaning" },
    });

    expect(saved).toMatchObject({ customName: "Window cleaning", itemType: "service", categoryCode: "", categoryLabel: "" });
    const db = await inspect(path);
    expect(db.all("SELECT category_code, item_type FROM products_services")).toEqual([
      { category_code: null, item_type: "service" },
    ]);
  });
});

describe("deleting a catalog item", () => {
  const SUPPLIER_LINK = { key: "supplier_links", label: "Supplier link", kind: "cascade", count: 1 };
  const BUNDLE_LINK = { key: "bundle_links", label: "Bundle link", kind: "cascade", count: 1 };

  /** A product sold in a bundle and by a supplier: two operational dependents. */
  async function linkedProduct() {
    const file = await catalogFile();
    const { service, path } = file;
    const item = (customName: string, itemType: string) =>
      saveItem(service, { customName, itemType, manualTemplate: { templateName: customName } });
    const product = await item("Widget", "product");
    const bundle = await item("Widget pack", "bundle");
    await call(service, "productBundles.upsertBundleComponent", {
      productId: bundle.id,
      childProductId: product.id,
      quantityRequired: 3,
      clientMutationId: crypto.randomUUID(),
    });
    await seedStock(service);
    await call(service, "productSuppliers.upsertProductSupplier", {
      productId: product.id,
      supplierId: "SUP-ACME0001",
      clientMutationId: crypto.randomUUID(),
    });
    return { ...file, product, bundle, db: await inspect(path) };
  }

  it("reports its dependents, and refuses until the delete cascades to them", async () => {
    const { service, product, db } = await linkedProduct();
    const analysis = {
      entityType: "product_service",
      publicId: product.id,
      blockers: [SUPPLIER_LINK, BUNDLE_LINK],
      cascadeable: [SUPPLIER_LINK, BUNDLE_LINK],
      manual: [],
      canDelete: false,
      canCascade: true,
    };
    expect(await call(service, "entities.deleteAnalyze", { entityType: "product_service", id: product.id })).toEqual(analysis);
    await expect(
      call(service, "catalog.deleteCatalogItem", { id: product.id, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ status: 409, code: "DELETE_BLOCKED", details: analysis });
    expect(await call(service, "catalog.getCatalogItem", { id: product.id })).toMatchObject({ id: product.id });

    expect(
      await call(service, "catalog.deleteCatalogItem", { id: product.id, cascade: true, clientMutationId: crypto.randomUUID() }),
    ).toEqual({ success: true });
    expect(await call(service, "catalog.getCatalogItem", { id: product.id })).toBeNull();
    expect(
      db.all(`SELECT 'supplier' AS link, deleted_at IS NOT NULL AS deleted FROM product_service_suppliers
              UNION ALL SELECT 'bundle', deleted_at IS NOT NULL FROM product_service_bundle_components`),
    ).toEqual([
      { link: "supplier", deleted: 1 },
      { link: "bundle", deleted: 1 },
    ]);
  });

  it("is refused while a sale line refers to it, even with cascade", async () => {
    const { service } = await catalogFile();
    const item = await saveItem(service, { customName: "Repair", itemType: "service", defaultPrice: 40, manualTemplate: { templateName: "Repair" } });
    await call(service, "customerSales.upsertCustomerSale", {
      date: "2026-02-01",
      paymentMethod: "cash",
      items: [{ catalogItemId: item.id, quantity: 1, unitPrice: 40 }],
      clientMutationId: crypto.randomUUID(),
    });

    expect(await call(service, "entities.deleteAnalyze", { entityType: "product_service", id: item.id })).toMatchObject({
      manual: [{ key: "sales", label: "Sale line", kind: "manual", count: 1 }],
      canCascade: false,
    });
    await expect(
      call(service, "catalog.deleteCatalogItem", { id: item.id, cascade: true, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "DELETE_BLOCKED", message: "Resolve these first: 1 sale line" });
    expect(await call(service, "catalog.getCatalogItem", { id: item.id })).toMatchObject({ id: item.id });
  });
});

describe("catalog changes in History", () => {
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Array<{ id: string; action: string; entityType: string; changeSource: string }>)
      .slice()
      .reverse(); // oldest first

  it("show their change source, and undoing an edit restores the item", async () => {
    const { service } = await catalogFile();
    const created = await saveItem(service, {
      customName: "Oil change",
      itemType: "service",
      defaultPrice: 40,
      unitLabel: "service",
      manualTemplate: { templateName: "Oil change" },
    });
    await service.dispatch(
      "catalog.upsertCatalogItem",
      { id: created.id, expectedVersion: created.version, templateId: created.templateId, customName: "Oil service", defaultPrice: 55, itemType: "product", clientMutationId: "agent-edit" },
      "mcp:Test agent",
    );
    const entries = (await history(service)).filter((e) => e.entityType === "product_service");
    expect(entries.map((e) => [e.action, e.entityType, e.changeSource])).toEqual([
      ["create", "product_service", "desktop"],
      ["update", "product_service", "mcp:Test agent"],
    ]);

    expect(await call(service, "activity.reverse", { id: entries[1].id, clientMutationId: crypto.randomUUID() })).toEqual({
      reversed: true,
    });
    expect(await call(service, "catalog.getCatalogItem", { id: created.id })).toMatchObject({
      customName: "Oil change",
      defaultPrice: 40,
      itemType: "service",
      version: 3,
    });
  });
});

describe("prices and costs", () => {
  it("are stored rounded to 2 decimals", async () => {
    const { service, path } = await catalogFile();
    const item = await saveItem(service, {
      customName: "Rounded",
      defaultPrice: 10.005,
      manualTemplate: { templateName: "Rounded" },
    });
    expect(item.defaultPrice).toBe(10.01);
    await seedStock(service);
    await call(service, "productSuppliers.upsertProductSupplier", {
      productId: item.id,
      supplierId: "SUP-ACME0001",
      costPrice: 1.005,
      clientMutationId: crypto.randomUUID(),
    });
    await call(service, "productComponents.upsertProductComponent", {
      productId: item.id,
      inventoryItemId: "ITM-BOLT0001",
      quantityRequired: 1.23456,
      unitCost: 2.675,
      wastePercent: 1.234567,
      clientMutationId: crypto.randomUUID(),
    });

    const db = await inspect(path);
    expect(db.all("SELECT default_price FROM products_services")).toEqual([{ default_price: 10.01 }]);
    expect(db.all("SELECT cost_price FROM product_service_suppliers")).toEqual([{ cost_price: 1.01 }]);
    expect(db.all("SELECT unit_cost, quantity_required, waste_percent FROM product_inventory_components")).toEqual([
      { unit_cost: 2.68, quantity_required: 1.235, waste_percent: 1.2346 },
    ]);
  });
});
