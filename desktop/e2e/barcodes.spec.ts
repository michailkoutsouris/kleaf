// Barcodes in the desktop window, on the business file: a scanner types the
// code and ends with Enter, as the keyboard does here.
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, mutate, rowAction, rpc, tableRow, watchApiFailures, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;
let page: Page;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

const scanField = (scope: Page | Locator) => scope.getByRole("textbox", { name: "Scan or type a barcode" });
/** What the scanner does: wherever the cursor is, the code and Enter. */
const scan = async (...codes: string[]) => {
  for (const code of codes) {
    await page.keyboard.type(code);
    await page.keyboard.press("Enter");
  }
};

test("the owner receives, sells and counts by scan", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Barcodes Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "locations.upsertLocation", { name: "Shop", type: "store" });
  const supplier = await mutate(page, "suppliers.upsertSupplier", { name: "Acme Parts" });
  const bolt = await mutate(page, "inventory.upsertInventoryItem", { sku: "BOLT-8", name: "Bolt M8", barcode: "5201234567890", currentStock: 0 });
  const nut = await mutate(page, "inventory.upsertInventoryItem", { sku: "NUT-8", name: "Nut M8", barcode: "4006381333931", currentStock: 0 });
  await mutate(page, "catalog.upsertCatalogItem", { customName: "Bolt M8", defaultPrice: 2, itemType: "product", inventoryItemId: bolt.id, manualTemplate: { templateName: "Bolt M8" } });
  await mutate(page, "purchaseOrders.upsertPurchaseOrder", {
    supplierId: supplier.id, status: "ordered", items: [{ itemId: bolt.id, quantityOrdered: 5, unitPrice: 1 }, { itemId: nut.id, quantityOrdered: 5, unitPrice: 1 }],
  });
  const stockOf = async (id: string) => (await rpc(page, "inventory.getInventoryItem", { id }))?.currentStock;

  // Three bolts of the five arrived, and no nuts.
  await goTo(page, "/operations/suppliers-orders?tab=orders");
  await rowAction(page, tableRow(page, "Acme Parts"), "Receive items");
  const receive = page.getByRole("dialog", { name: "Receive items" });
  await scanField(receive).click();
  await scan("5201234567890", "5201234567890", "5201234567890");
  await expect(receive.getByRole("spinbutton", { name: "To receive: Bolt M8" })).toHaveValue("3");
  await expect(receive.getByRole("spinbutton", { name: "To receive: Nut M8" })).toHaveValue("0");
  await receive.getByRole("button", { name: "Receive items" }).click();
  await expect(receive).toBeHidden();
  expect([await stockOf(bolt.id), await stockOf(nut.id)]).toEqual([3, 0]);

  // Two of them sold, on one line; the scans' Enter never saved the sale.
  await goTo(page, "/operations/sales");
  await page.getByRole("button", { name: "Record a sale" }).first().click();
  const sale = page.getByRole("dialog", { name: "Record a sale" });
  await scanField(sale).click();
  await scan("5201234567890", "5201234567890");
  await expect(sale.getByRole("spinbutton", { name: /Quantity/ })).toHaveValue("2");
  await sale.getByRole("button", { name: "Record a sale" }).click();
  await expect(sale).toBeHidden();
  expect(await stockOf(bolt.id)).toBe(1);

  // The shelf holds four: one scan opens the count, another is left out of it, and the number is typed over the recorded one.
  await goTo(page, "/operations/inventory?tab=counts-due");
  await scanField(page).click();
  await scan("5201234567890");
  const count = page.getByRole("dialog", { name: "Stock count" });
  await expect(count.getByRole("spinbutton", { name: /Counted quantity/ })).toBeFocused();
  await scan("5201234567890");
  await expect(count.getByText(/A barcode is not a quantity/)).toBeVisible();
  // By hand: the field tells a scan by its speed.
  await page.keyboard.press("4", { delay: 60 });
  await page.keyboard.press("Enter");
  await expect(count).toBeHidden();
  expect(await stockOf(bolt.id)).toBe(4);
  // Ready for the next one.
  await expect(scanField(page)).toBeFocused();
  expect(failures).toEqual([]);
});
