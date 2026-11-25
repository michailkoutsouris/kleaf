// Parity fixture ported from scripts/delete-guard-test.ts and
// scripts/delete-guard-rpc-test.ts, for customers, suppliers, inventory items
// and inventory categories: the delete guard runs inside the delete's write
// transaction on the business file, reports cascade and manual dependents in
// the DeleteAnalysis shape DeleteConfirmDialog renders, and refuses before
// anything is removed.
import { getTableName, isTable } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import * as schema from "../../src/local/schema";
import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const createCustomer = async (service: LocalService, fullName: string) =>
  (await call(service, "customers.upsertCustomer", {
    fullName,
    country: "GR",
    clientMutationId: crypto.randomUUID(),
  })).publicId as string;

const deleteCustomer = (service: LocalService, id: string, extra: Record<string, unknown> = {}) =>
  call(service, "customers.deleteCustomer", { id, clientMutationId: crypto.randomUUID(), ...extra });

/**
 * Rows that depend on a customer, seeded by raw SQL as the old scripts did:
 * their modules' handlers are not on the business file yet.
 */
async function seedDependents(path: string, customerId: string, which: { cascade?: boolean; manual?: boolean }) {
  const db = await inspect(path, { writable: true });
  const row = (table: string, publicId: string, values: Record<string, unknown>) => {
    const all = { id: crypto.randomUUID(), organization_id: "local", created_at: Date.now(), public_id: publicId, ...values };
    const columns = Object.keys(all);
    db.run(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      ...Object.values(all),
    );
  };
  const appointment = (publicId: string, status: string) =>
    row("service_appointments", publicId, {
      customer_id: customerId,
      status,
      appointment_type: "service",
      scheduled_start: "2026-12-01T09:00",
    });
  if (which.cascade) {
    appointment("APT-UPCOMING", "scheduled");
    appointment("APT-DONE0001", "completed"); // finished work never blocks
    row("vehicles", "VEH-LINKED01", {
      ownership: "customer",
      customer_id: customerId,
      customer_public_id: customerId,
      make: "Toyota",
      model: "Yaris",
    });
  }
  if (which.manual) {
    row("repair_orders", "ROR-OPEN0001", { vehicle_id: "VEH-OTHER001", customer_id: customerId, status: "open" });
    row("rental_agreements", "RNT-ACTIVE01", {
      vehicle_id: "VEH-OTHER001",
      customer_id: customerId,
      pickup_at: "2026-11-20",
      expected_return_at: "2026-11-30",
      daily_rate: 40,
      payment_status: "unpaid",
      agreement_status: "active",
    });
  }
  db.close();
}

const APPOINTMENTS = { key: "appointments", label: "upcoming appointment", kind: "cascade", count: 1 };
const VEHICLES = { key: "linked_vehicles", label: "linked vehicle", kind: "cascade", count: 1 };
const REPAIR_ORDERS = { key: "open_ros", label: "open repair order", kind: "manual", count: 1 };
const RENTALS = { key: "active_rental", label: "active rental agreement", kind: "manual", count: 1 };

describe("deleting a customer", () => {
  it("reports cascade and manual dependents in the dialog's shape and removes nothing", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createCustomer(service, "Nikos Dimas");
    await seedDependents(path, id, { cascade: true, manual: true });
    const analysis = {
      entityType: "customer",
      publicId: id,
      blockers: [APPOINTMENTS, VEHICLES, REPAIR_ORDERS, RENTALS],
      cascadeable: [APPOINTMENTS, VEHICLES],
      manual: [REPAIR_ORDERS, RENTALS],
      canDelete: false,
      canCascade: false,
    };

    expect(await call(service, "entities.deleteAnalyze", { entityType: "customer", id })).toEqual(analysis);
    await expect(deleteCustomer(service, id)).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      message:
        "Cannot delete — still referenced by 1 upcoming appointment, 1 linked vehicle, 1 open repair order, 1 active rental agreement",
      details: analysis,
    });
    await expect(deleteCustomer(service, id, { cascade: true })).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      message: "Resolve these first: 1 open repair order, 1 active rental agreement",
      details: analysis,
    });

    expect(await call(service, "customers.getCustomer", { id })).toMatchObject({ publicId: id });
    const db = await inspect(path);
    expect(db.all("SELECT public_id, deleted_at FROM service_appointments ORDER BY public_id")).toEqual([
      { public_id: "APT-DONE0001", deleted_at: null },
      { public_id: "APT-UPCOMING", deleted_at: null },
    ]);
    expect(db.all("SELECT customer_id, customer_public_id FROM vehicles")).toEqual([
      { customer_id: id, customer_public_id: id },
    ]);
    expect(db.all("SELECT action FROM activity_log")).toEqual([{ action: "create" }]);
    expect(db.all("SELECT operation_name FROM mutation_receipts")).toEqual([
      { operation_name: "customers.upsertCustomer" },
    ]);
  });

  it("with cascade, removes operational dependents along with the customer", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createCustomer(service, "Maria Kosta");
    await seedDependents(path, id, { cascade: true });
    expect(await call(service, "entities.deleteAnalyze", { entityType: "customer", id })).toMatchObject({
      cascadeable: [APPOINTMENTS, VEHICLES],
      manual: [],
      canDelete: false,
      canCascade: true,
    });

    expect(await deleteCustomer(service, id, { cascade: true })).toEqual({ success: true });

    expect(await call(service, "customers.listCustomers")).toEqual([]);
    const db = await inspect(path);
    expect(db.all("SELECT public_id, deleted_at IS NOT NULL AS deleted, version FROM service_appointments ORDER BY public_id")).toEqual([
      { public_id: "APT-DONE0001", deleted: 0, version: 1 },
      { public_id: "APT-UPCOMING", deleted: 1, version: 2 },
    ]);
    expect(db.all("SELECT customer_id, customer_public_id, deleted_at, version FROM vehicles")).toEqual([
      { customer_id: null, customer_public_id: null, deleted_at: null, version: 2 },
    ]);
    expect(db.all("SELECT action FROM activity_log ORDER BY rowid")).toEqual([{ action: "create" }, { action: "delete" }]);
  });

  it("soft-deletes a customer with no dependents and records it in History", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createCustomer(service, "Eleni Georgiou");

    expect(await deleteCustomer(service, id)).toEqual({ success: true });

    expect(await call(service, "customers.listCustomers")).toEqual([]);
    expect(await call(service, "customers.getCustomer", { id })).toBeNull();
    const db = await inspect(path);
    expect(db.all("SELECT is_active, version, deleted_at IS NOT NULL AS deleted FROM customers")).toEqual([
      { is_active: 0, version: 2, deleted: 1 },
    ]);
    expect(db.all("SELECT action, change_source, entity_public_id FROM activity_log ORDER BY rowid")).toEqual([
      { action: "create", change_source: "desktop", entity_public_id: id },
      { action: "delete", change_source: "desktop", entity_public_id: id },
    ]);
  });

  it("is idempotent: a repeated client mutation id replays, and an already-deleted customer stays as it is", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createCustomer(service, "Petros Ioannou");

    const first = await deleteCustomer(service, id, { clientMutationId: "cmid-delete" });
    const repeated = await deleteCustomer(service, id, { clientMutationId: "cmid-delete" });
    const again = await deleteCustomer(service, id); // a fresh id, as from a second window

    expect(repeated).toEqual(first);
    expect(again).toEqual({ success: true });
    const db = await inspect(path);
    expect(db.all("SELECT version FROM customers")).toEqual([{ version: 2 }]);
    expect(db.all("SELECT action FROM activity_log ORDER BY rowid")).toEqual([{ action: "create" }, { action: "delete" }]);
  });

  it("takes table names only from the guard's allow-list: any other entity type has no dependents", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createCustomer(service, "Kept Ltd");
    for (const entityType of ['customers" WHERE 1 = 1; DROP TABLE customers; --', "constructor", "__proto__"]) {
      expect(await call(service, "entities.deleteAnalyze", { entityType, id })).toEqual({
        entityType,
        publicId: id,
        blockers: [],
        cascadeable: [],
        manual: [],
        canDelete: true,
        canCascade: false,
      });
    }
    const db = await inspect(path);
    expect(db.all("SELECT public_id FROM customers")).toEqual([{ public_id: id }]);
  });
});

// A supplier's open purchase orders are not on the business file yet; those
// cases join the run once purchase_orders is in the local schema.
const localTables = new Set(Object.values(schema).filter(isTable).map(getTableName));
const purchaseOrdersPorted = localTables.has("purchase_orders");

const createSupplier = async (service: LocalService, name: string) =>
  (await call(service, "inventory.upsertInventorySupplier", { name, clientMutationId: crypto.randomUUID() }))
    .id as string;

const deleteSupplier = (service: LocalService, id: string, extra: Record<string, unknown> = {}) =>
  call(service, "inventory.deleteInventorySupplier", { id, clientMutationId: crypto.randomUUID(), ...extra });

/** A linked item, a catalog product link, an open and a closed purchase order, seeded by raw SQL as the old scripts did. */
async function seedSupplierDependents(path: string, supplierId: string) {
  const db = await inspect(path, { writable: true });
  const row = (table: string, publicId: string, values: Record<string, unknown>) => {
    const all = { id: crypto.randomUUID(), organization_id: "local", created_at: Date.now(), public_id: publicId, ...values };
    const columns = Object.keys(all);
    db.run(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      ...Object.values(all),
    );
  };
  row("inventory_items", "ITM-DG000001", { sku: "SKU1", item_name: "Widget", primary_supplier_id: supplierId });
  row("product_service_suppliers", "PSS-DG000001", { product_service_id: "PRD-DG000001", supplier_id: supplierId });
  row("purchase_orders", "POR-DG000001", { supplier_id: supplierId, status: "draft" });
  row("purchase_orders", "POR-DGCLOSED", { supplier_id: supplierId, status: "closed" }); // never blocks
  db.close();
}

const ITEMS = { key: "items", label: "inventory item", kind: "cascade", count: 1 };
const PRODUCT_LINKS = { key: "product_links", label: "catalog product link", kind: "cascade", count: 1 };
const OPEN_POS = { key: "open_pos", label: "open purchase order", kind: "cascade", count: 1 };

describe("deleting a supplier", () => {
  it("soft-deletes one nothing depends on, with its contacts, and records it in History", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createSupplier(service, "Acme");
    expect(await call(service, "entities.deleteAnalyze", { entityType: "inventory_supplier", id })).toEqual({
      entityType: "inventory_supplier",
      publicId: id,
      blockers: [],
      cascadeable: [],
      manual: [],
      canDelete: true,
      canCascade: false,
    });

    expect(await deleteSupplier(service, id)).toEqual({ success: true });

    expect(await call(service, "inventory.getInventorySupplier", { id })).toBeNull();
    expect(await call(service, "inventory.listInventorySuppliers")).toEqual([]);
    const db = await inspect(path);
    expect(db.all("SELECT version, deleted_at IS NOT NULL AS deleted FROM inventory_suppliers")).toEqual([
      { version: 2, deleted: 1 },
    ]);
    expect(db.all("SELECT action, change_source, entity_type, entity_public_id FROM activity_log ORDER BY rowid")).toEqual([
      { action: "create", change_source: "desktop", entity_type: "inventory_supplier", entity_public_id: id },
      { action: "delete", change_source: "desktop", entity_type: "inventory_supplier", entity_public_id: id },
    ]);
  });

  it("is idempotent: a repeated client mutation id replays, and an already-deleted supplier is not found", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createSupplier(service, "Acme");

    const first = await deleteSupplier(service, id, { clientMutationId: "cmid-delete" });
    expect(await deleteSupplier(service, id, { clientMutationId: "cmid-delete" })).toEqual(first);
    await expect(deleteSupplier(service, id)).rejects.toMatchObject({ status: 404, message: "Supplier not found" });

    const db = await inspect(path);
    expect(db.all("SELECT version FROM inventory_suppliers")).toEqual([{ version: 2 }]);
    expect(db.all("SELECT action FROM activity_log ORDER BY rowid")).toEqual([{ action: "create" }, { action: "delete" }]);
  });

  it("reports its items and catalog product links as cascade dependents; with cascade unlinks the items and removes the links", async () => {
    const { service, path } = await freshBusinessFile();
    await call(service, "locations.upsertLocation", { name: "Central Warehouse", type: "warehouse", clientMutationId: crypto.randomUUID() });
    const id = await createSupplier(service, "DG Sup");
    const item = await call(service, "inventory.upsertInventoryItem", {
      sku: "SKU1",
      name: "Widget",
      primarySupplierId: id,
      clientMutationId: crypto.randomUUID(),
    });
    const product = await call(service, "catalog.upsertCatalogItem", {
      customName: "Widget",
      manualTemplate: { templateName: "Widget" },
      clientMutationId: crypto.randomUUID(),
    });
    await call(service, "productSuppliers.upsertProductSupplier", {
      productId: product.id,
      supplierId: id,
      clientMutationId: crypto.randomUUID(),
    });
    const analysis = {
      entityType: "inventory_supplier",
      publicId: id,
      blockers: [ITEMS, PRODUCT_LINKS],
      cascadeable: [ITEMS, PRODUCT_LINKS],
      manual: [],
      canDelete: false,
      canCascade: true,
    };

    expect(await call(service, "entities.deleteAnalyze", { entityType: "inventory_supplier", id })).toEqual(analysis);
    await expect(deleteSupplier(service, id)).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      message: "Cannot delete — still referenced by 1 inventory item, 1 catalog product link",
      details: analysis,
    });
    expect(await call(service, "inventory.getInventorySupplier", { id })).toMatchObject({ itemCount: 1, productCount: 1 });

    expect(await deleteSupplier(service, id, { cascade: true })).toEqual({ success: true });

    expect(await call(service, "inventory.getInventorySupplier", { id })).toBeNull();
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ primarySupplierId: undefined });
    expect(await call(service, "productSuppliers.listProductSuppliers", { productId: product.id })).toEqual([]);
    const db = await inspect(path);
    expect(db.all("SELECT primary_supplier_id, deleted_at FROM inventory_items")).toEqual([
      { primary_supplier_id: null, deleted_at: null },
    ]);
  });

  it.skipIf(!purchaseOrdersPorted)(
    "reports its items, product links and open orders as cascade dependents and removes nothing without cascade",
    async () => {
      const { service, path } = await freshBusinessFile();
      const id = await createSupplier(service, "DG Sup");
      await seedSupplierDependents(path, id);
      const analysis = {
        entityType: "inventory_supplier",
        publicId: id,
        blockers: [ITEMS, PRODUCT_LINKS, OPEN_POS],
        cascadeable: [ITEMS, PRODUCT_LINKS, OPEN_POS],
        manual: [],
        canDelete: false,
        canCascade: true,
      };

      expect(await call(service, "entities.deleteAnalyze", { entityType: "inventory_supplier", id })).toEqual(analysis);
      await expect(deleteSupplier(service, id)).rejects.toMatchObject({
        status: 409,
        code: "DELETE_BLOCKED",
        message: "Cannot delete — still referenced by 1 inventory item, 1 catalog product link, 1 open purchase order",
        details: analysis,
      });

      expect(await call(service, "inventory.getInventorySupplier", { id })).toMatchObject({
        id,
        itemCount: 1,
        productCount: 1,
        openOrderCount: 1,
      });
      const db = await inspect(path);
      expect(db.all("SELECT primary_supplier_id FROM inventory_items")).toEqual([{ primary_supplier_id: id }]);
      expect(db.all("SELECT count(*) AS n FROM purchase_orders WHERE deleted_at IS NULL")).toEqual([{ n: 2 }]);
    },
  );

  it.skipIf(!purchaseOrdersPorted)(
    "with cascade, unlinks its items, removes its product links and open orders, and leaves closed orders",
    async () => {
      const { service, path } = await freshBusinessFile();
      const id = await createSupplier(service, "DG Sup");
      await seedSupplierDependents(path, id);

      expect(await deleteSupplier(service, id, { cascade: true })).toEqual({ success: true });

      expect(await call(service, "inventory.getInventorySupplier", { id })).toBeNull();
      const db = await inspect(path);
      expect(db.all("SELECT primary_supplier_id, deleted_at FROM inventory_items")).toEqual([
        { primary_supplier_id: null, deleted_at: null },
      ]);
      expect(db.all("SELECT deleted_at IS NOT NULL AS deleted FROM product_service_suppliers")).toEqual([{ deleted: 1 }]);
      expect(db.all("SELECT public_id, deleted_at IS NOT NULL AS deleted FROM purchase_orders ORDER BY public_id")).toEqual([
        { public_id: "POR-DG000001", deleted: 1 },
        { public_id: "POR-DGCLOSED", deleted: 0 },
      ]);
      expect(await call(service, "entities.deleteAnalyze", { entityType: "inventory_supplier", id })).toMatchObject({
        blockers: [],
        canDelete: true,
      });
    },
  );
});

describe("deleting an inventory item", () => {
  const COMPONENTS = { key: "components", label: "product component link", kind: "cascade", count: 1 };
  const CATALOG_LINK = { key: "catalog_link", label: "linked catalog product", kind: "cascade", count: 1 };

  /** An item used as a product's component and sold through a linked catalog product. */
  async function usedItem() {
    const file = await freshBusinessFile();
    const { service, path } = file;
    const mutate = (name: string, args: Record<string, unknown>) =>
      call(service, name, { clientMutationId: crypto.randomUUID(), ...args });
    await mutate("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
    const item = await mutate("inventory.upsertInventoryItem", { sku: "SKU1", name: "Bolt", currentStock: 5 });
    const product = (customName: string) =>
      mutate("catalog.upsertCatalogItem", { customName, isMadeInHouse: true, manualTemplate: { templateName: customName } });
    const assembled = await product("Assembled Widget");
    await mutate("productComponents.upsertProductComponent", {
      productId: assembled.id,
      inventoryItemId: item.id,
      quantityRequired: 2,
    });
    const sold = await product("Bolt (sold)");
    // No RPC links a catalog product to an inventory item yet: seeded as the old scripts did.
    const db = await inspect(path, { writable: true });
    db.run(
      "UPDATE products_services SET linked_inventory_item_id = ?, linked_inventory_item_public_id = ? WHERE public_id = ?",
      item.id,
      item.id,
      sold.id,
    );
    return { ...file, item, assembled, sold, db };
  }

  it("reports its product components and linked catalog product, and removes nothing without cascade", async () => {
    const { service, item, db } = await usedItem();
    const analysis = {
      entityType: "inventory_item",
      publicId: item.id,
      blockers: [COMPONENTS, CATALOG_LINK],
      cascadeable: [COMPONENTS, CATALOG_LINK],
      manual: [],
      canDelete: false,
      canCascade: true,
    };

    expect(await call(service, "entities.deleteAnalyze", { entityType: "inventory_item", id: item.id })).toEqual(analysis);
    await expect(
      call(service, "inventory.deleteInventoryItem", { id: item.id, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      message: "Cannot delete — still referenced by 1 product component link, 1 linked catalog product",
      details: analysis,
    });

    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 5 });
    expect(db.all("SELECT deleted_at FROM product_inventory_components")).toEqual([{ deleted_at: null }]);
  });

  it("with cascade, removes its product components and unlinks the catalog product, which stays", async () => {
    const { service, item, assembled, sold, db } = await usedItem();

    expect(
      await call(service, "inventory.deleteInventoryItem", { id: item.id, cascade: true, clientMutationId: crypto.randomUUID() }),
    ).toEqual({ success: true });

    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toBeNull();
    expect((await call(service, "productComponents.listProductComponents", { productId: assembled.id })).components).toEqual([]);
    expect(await call(service, "catalog.getCatalogItem", { id: sold.id })).toMatchObject({ managedFromInventory: false });
    expect(db.all("SELECT linked_inventory_item_id, deleted_at FROM products_services WHERE public_id = ?", sold.id)).toEqual([
      { linked_inventory_item_id: null, deleted_at: null },
    ]);
  });

  it("is refused while a sale stock-impact record refers to it, even with cascade", async () => {
    const { service, item, sold } = await usedItem();
    await call(service, "customerSales.upsertCustomerSale", {
      date: "2026-02-01",
      paymentMethod: "cash",
      items: [{ catalogItemId: sold.id, quantity: 2, unitPrice: 3 }],
      clientMutationId: crypto.randomUUID(),
    });
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 3 });

    expect(await call(service, "entities.deleteAnalyze", { entityType: "inventory_item", id: item.id })).toMatchObject({
      manual: [{ key: "stock_impacts", label: "sale stock-impact record", kind: "manual", count: 1 }],
      canCascade: false,
    });
    await expect(
      call(service, "inventory.deleteInventoryItem", { id: item.id, cascade: true, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "DELETE_BLOCKED", message: "Resolve these first: 1 sale stock-impact record" });
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ currentStock: 3 });
  });
});

describe("deleting an inventory category", () => {
  it("reports its items, and with cascade leaves them without a category", async () => {
    const { service, path } = await freshBusinessFile();
    const mutate = (name: string, args: Record<string, unknown>) =>
      call(service, name, { clientMutationId: crypto.randomUUID(), ...args });
    await mutate("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
    const category = await mutate("inventory.upsertInventoryCategory", { name: "Engine" });
    const item = await mutate("inventory.upsertInventoryItem", { sku: "SKU1", name: "Bolt", categoryId: category.id });

    await expect(mutate("inventory.deleteInventoryCategory", { id: category.id })).rejects.toMatchObject({
      code: "DELETE_BLOCKED",
      details: { cascadeable: [{ key: "items", label: "inventory item", kind: "cascade", count: 1 }], manual: [] },
    });
    expect(await mutate("inventory.deleteInventoryCategory", { id: category.id, cascade: true })).toEqual({ success: true });

    expect(await call(service, "inventory.listInventoryCategories")).toEqual([]);
    expect(await call(service, "inventory.getInventoryItem", { id: item.id })).toMatchObject({ categoryId: undefined });
    const db = await inspect(path);
    expect(db.all("SELECT category_id FROM inventory_items")).toEqual([{ category_id: null }]);
  });
});
