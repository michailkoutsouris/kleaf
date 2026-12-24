// A shop that buys, sells and takes back, for the tests of what it made.
import { addLocation, call, freshBusinessFile, mutate, saveCustomer, versionOf } from "./helpers";

export async function shop() {
  const file = await freshBusinessFile();
  const { service } = file;
  await addLocation(service);
  const [aegean, ionian] = [await mutate(service, "suppliers.upsertSupplier", { name: "Aegean" }), await mutate(service, "suppliers.upsertSupplier", { name: "Ionian" })];
  const eleni = await saveCustomer(service, "Eleni");
  const item = (sku: string, more: Record<string, unknown> = {}) => mutate(service, "inventory.upsertInventoryItem", { sku, name: sku, unit: "pcs", currentStock: 0, ...more } as never) as Promise<any>;
  const product = (customName: string, more: Record<string, unknown> = {}) =>
    mutate(service, "catalog.upsertCatalogItem", { customName, defaultPrice: 10, itemType: "product", manualTemplate: { templateName: customName }, ...more } as never) as Promise<any>;
  const filter = await item("FILTER");
  const oilFilter = await product("Oil filter", { inventoryItemId: filter.id });
  const orderOf = async (id: string) => (await call(service, "purchaseOrders.getPurchaseOrder", { id })) as any;
  const receive = async (id: string, quantity: number, units: Record<string, unknown> = {}) => {
    const order = await orderOf(id);
    await mutate(service, "purchaseOrders.receivePurchaseOrder", { id, expectedVersion: order.version, items: [{ orderItemId: order.items[0].id, quantityReceived: quantity, ...units }] });
  };
  const order = (supplier: any, itemId: string, quantityOrdered: number, unitPrice: number, more: Record<string, unknown> = {}) =>
    mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: supplier.id, status: "ordered", items: [{ itemId, quantityOrdered, unitPrice }], ...more } as never) as Promise<any>;
  /** Orders and receives `quantity` of an item at `unitPrice`; `units` are its lots or serials. */
  const buy = async (supplier: any, itemId: string, quantity: number, unitPrice: number, units: Record<string, unknown> = {}) => receive((await order(supplier, itemId, quantity, unitPrice)).id, quantity, units);
  const sell = (items: Array<Record<string, unknown>>, more: Record<string, unknown> = {}) =>
    mutate(service, "customerSales.upsertCustomerSale", { customerId: eleni.publicId, date: "2026-06-01", paymentMethod: "cash", items, ...more } as never) as Promise<any>;
  const saleNow = async (id: string) => ((await call(service, "customerSales.listCustomerSales")) as any[]).find((sale) => sale.id === id);
  /** The sale with its first line at another quantity. */
  const resell = async (id: string, quantity: number, line: Record<string, unknown> = {}) => {
    const sale = await saleNow(id);
    return sell([{ id: sale.items[0].id, catalogItemId: sale.items[0].catalogItemId, quantity, ...line }], { id, expectedVersion: sale.version, date: sale.date, customerId: sale.customerId, paymentStatus: "paid" });
  };
  const cancel = async (id: string) => mutate(service, "customerSales.deleteCustomerSale", { id, expectedVersion: (await saleNow(id)).version });
  /** Takes back some of a sale's line, the first unless `at` says another. */
  const giveBack = async (id: string, quantity: number, { at = 0, date = "2026-07-01", ...more }: { at?: number; date?: string } & Record<string, unknown> = {}) => {
    const sale = await saleNow(id);
    return mutate(service, "customerSales.recordReturn", { id, expectedVersion: sale.version, date, lines: [{ id: sale.items[at].id, quantity, ...more }] } as never) as Promise<any>;
  };
  const undoReturn = async (id: string, returnId: string) => mutate(service, "customerSales.deleteReturn", { id, expectedVersion: (await saleNow(id)).version, returnId });
  /** A stock movement by hand. */
  const moveStock = async (itemId: string, movementType: string, quantity: number, more: Record<string, unknown> = {}) =>
    mutate(service, "inventory.createStockMovement", { itemId, movementType, quantity, expectedVersion: await versionOf(service, "inventory.getInventoryItem", itemId), ...more });
  /** The latest History entry of a kind of record that still stands. */
  const latest = async (entityType: string) =>
    ((await call(service, "activity.list", { limit: 200 })) as any).entries.find((entry: any) => entry.entityType === entityType && entry.action !== "reverse" && !entry.reversedAt).id as string;
  /** Undoes a History entry, or the latest of a kind of record. */
  const undo = async (entry: string) => mutate(service, "activity.reverse", { id: entry.includes("-") ? entry : await latest(entry) }) as Promise<any>;
  const profit = async (from = "2026-01-01", to = "2026-12-31") => (await call(service, "reports.getProfit", { from, to })) as any;
  return { ...file, aegean, ionian, eleni, filter, oilFilter, item, product, order, orderOf, receive, buy, sell, saleNow, resell, cancel, giveBack, undoReturn, moveStock, latest, undo, profit };
}
