// Lots, serials and stock counts in the desktop window, on the business file
// (ticket "Lots, expiry and stock counts on SQLite").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { holdToConfirm, choose, createBusinessFile, goTo, launch, mutate, pickDate, rowAction, workspace } from "./app";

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

/** The row of the table that shows `text`. */
const row = (text: string) => page.getByRole("row").filter({ hasText: text });

/** One RPC from the window, as the app makes it. */
const rpc = (name: string, args: Record<string, unknown> = {}) => mutate(page, name, args);

test("the owner records stock into a lot with an expiry date, looks up a serial and reconciles a due stock count", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Tracking Test.kleaf"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await rpc("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  await rpc("inventory.upsertInventoryItem", { sku: "WASH-1", name: "Washer", currentStock: 50 });
  const camera = await rpc("inventory.upsertInventoryItem", { sku: "CAM-1", name: "Camera", currentStock: 0, trackingMode: "serial", warrantyMonths: 12 });
  await rpc("inventory.createStockMovement", { itemId: camera.id, movementType: "in", quantity: 2, serials: ["SN-1001", "SN-1002"] });
  await goTo(page, "/operations/inventory");
  await expect(row("Washer")).toBeVisible();

  // A lot-tracked item, made in the item dialog.
  await page.getByRole("button", { name: "Add item" }).first().click();
  const add = page.getByRole("dialog", { name: "Add Inventory Item" });
  await add.getByRole("textbox", { name: /SKU/ }).fill("OIL-5W30");
  await add.getByRole("textbox", { name: /Item Name/ }).fill("Engine oil");
  await choose(add.getByRole("combobox", { name: "Unit tracking" }), "Lots / batches (expiry)");
  await add.getByRole("button", { name: "Add item" }).click();
  await expect(add).toBeHidden();

  // 12 litres into lot L-2401, expiring 15 September 2027.
  await row("Engine oil").getByRole("button", { name: "Adjust Stock" }).click();
  const adjust = page.getByRole("dialog", { name: "Adjust Stock" });
  // Field ids carry a per-dialog prefix (useId); the adjustment's own quantity is the first.
  await adjust.locator('input[id$="-quantity"]').first().fill("12");
  await adjust.getByRole("button", { name: "Add lot" }).click();
  await adjust.getByRole("textbox", { name: "Lot number", exact: true }).fill("L-2401");
  await adjust.getByRole("spinbutton", { name: "Quantity", exact: true }).fill("12");
  await pickDate(adjust.getByRole("button", { name: "Expiry date" }), "2027-09-15");
  await adjust.getByRole("button", { name: /Adjust Stock|Save/ }).last().click();
  await expect(adjust).toBeHidden();
  await expect(row("Engine oil").getByRole("cell").filter({ hasText: /^12/ })).not.toHaveCount(0);

  // The lot register keeps the lot with its expiry date.
  await rowAction(page, row("Engine oil"), "Lot register");
  const lots = page.getByRole("dialog", { name: "Lot register" });
  const lot = lots.getByRole("row").filter({ hasText: "L-2401" });
  await expect(lot.getByRole("cell", { name: "12", exact: true })).toHaveCount(2); // remaining and received
  await expect(lot).toContainText("2027-09-15");
  await lots.getByRole("button", { name: "Close", exact: true }).click();
  await expect(lots).toBeHidden();

  // Look up a serial: which item it is and whether it is in stock.
  await rowAction(page, row("Camera"), "Serial register");
  const serials = page.getByRole("dialog", { name: "Serial register" });
  await serials.getByPlaceholder("Look up any serial number (warranty check)").fill("SN-1002");
  await serials.getByRole("button", { name: "Look up" }).click();
  await expect(serials.getByText(/SN-1002 · Camera · In stock/)).toBeVisible();
  await serials.getByRole("button", { name: "Close", exact: true }).click();
  await expect(serials).toBeHidden();

  // The count-due list holds the never-counted untracked items, never the tracked ones.
  await page.getByRole("tab", { name: "Counts due" }).click();
  await expect(row("Washer")).toContainText("Never counted");
  await expect(row("Camera")).toHaveCount(0);
  await expect(row("Engine oil")).toHaveCount(0);

  // Count the washers: 47 on the shelf.
  await row("Washer").getByRole("button", { name: "Count Stock" }).click();
  const count = page.getByRole("dialog", { name: "Stock count" });
  await count.getByLabel(/Counted Quantity/).fill("47");
  await count.getByRole("button", { name: "Reconcile Count" }).click();
  await expect(count).toBeHidden();
  await expect(page.getByText("No counts due")).toBeVisible();

  const [washer] = (await rpc("inventory.listInventoryItems", { q: "Washer" })) as Array<{ currentStock: number }>;
  expect(washer.currentStock).toBe(47);
  const [stockCount] = (await rpc("inventory.listStockCounts", {})) as Array<{ items: Array<{ varianceQuantity: number }> }>;
  expect(stockCount.items.map((i) => i.varianceQuantity)).toEqual([-3]);
  expect(failures).toEqual([]);
});

test("the owner sells chosen serials and lots through the sale dialog, and undoing the sale in History puts them back", async () => {
  test.setTimeout(120_000);
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Tracked Sales Test.kleaf"));
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  await rpc("locations.upsertLocation", { name: "Shop", type: "store" });
  const camera = await rpc("inventory.upsertInventoryItem", { sku: "CAM-1", name: "Camera", currentStock: 0, trackingMode: "serial", warrantyMonths: 12 });
  await rpc("inventory.createStockMovement", { itemId: camera.id, movementType: "in", quantity: 3, serials: ["SN-1", "SN-2", "SN-3"] });
  const oil = await rpc("inventory.upsertInventoryItem", { sku: "OIL-1", name: "Oil", currentStock: 0, trackingMode: "lot" });
  await rpc("inventory.createStockMovement", {
    itemId: oil.id,
    movementType: "in",
    quantity: 10,
    lots: [
      { lotNumber: "L-A", quantity: 5, expiryDate: "2027-01-31" },
      { lotNumber: "L-B", quantity: 5, expiryDate: "2027-06-30" },
    ],
  });
  // Each sold through a catalog product that takes one unit per unit sold.
  for (const [name, item] of [["Camera (retail)", camera], ["Oil (retail)", oil]] as const) {
    const product = await rpc("catalog.upsertCatalogItem", { customName: name, defaultPrice: 50, itemType: "product", isMadeInHouse: true, manualTemplate: { templateName: name } });
    await rpc("productComponents.upsertProductComponent", { productId: product.id, inventoryItemId: item.id, quantityRequired: 1 });
  }
  const serialStatus = async () =>
    Object.fromEntries(((await rpc("tracking.listSerials", { itemId: camera.id })) as Array<{ serialNumber: string; status: string }>).map((s) => [s.serialNumber, s.status]));
  const lotsLeft = async () =>
    Object.fromEntries(((await rpc("tracking.listLots", { itemId: oil.id, includeEmpty: true })) as Array<{ lotNumber: string; quantityRemaining: number }>).map((l) => [l.lotNumber, l.quantityRemaining]));

  // Two cameras by serial number and three litres from the later-expiring lot.
  await goTo(page, "/operations/sales");
  await page.getByRole("button", { name: "Record Sale" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Record Customer Sale" });
  // A new sale opens on an empty line.
  await choose(dialog.getByRole("combobox", { name: "Catalog item *" }), /^Camera \(retail\)/);
  await expect(dialog.getByRole("combobox", { name: "Catalog item *" })).toHaveText("Camera (retail)");
  await dialog.getByRole("spinbutton").first().fill("2");
  await dialog.getByRole("textbox", { name: "Serial numbers" }).fill("SN-3\nSN-1");
  await dialog.getByRole("button", { name: "Add item" }).click();
  await choose(dialog.getByRole("combobox", { name: "Catalog item *" }).nth(1), /^Oil \(retail\)/);
  await dialog.getByRole("spinbutton").nth(3).fill("3");
  await dialog.getByRole("button", { name: "Add lot" }).click();
  await dialog.getByRole("textbox", { name: "Lot number", exact: true }).fill("L-B");
  await dialog.getByRole("spinbutton", { name: "Quantity", exact: true }).fill("3");
  await dialog.getByRole("button", { name: "Add Sale" }).click();
  await expect(dialog).toBeHidden();

  expect(await serialStatus()).toEqual({ "SN-1": "sold", "SN-2": "in_stock", "SN-3": "sold" });
  expect(await lotsLeft()).toEqual({ "L-A": 5, "L-B": 2 });
  const [sale] = await rpc("customerSales.listCustomerSales", {});
  expect(sale.items.map((line: { serials?: string[]; lots?: Array<{ lotNumber: string }> }) => line.serials ?? line.lots?.map((l) => l.lotNumber))).toEqual([
    ["SN-3", "SN-1"],
    ["L-B"],
  ]);

  // Undoing the sale in History puts exactly those units back.
  await goTo(page, "/operations/history");
  await page
    .locator("div")
    .filter({ has: page.getByText("Created · Sale", { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Reverse" }) })
    .last()
    .getByRole("button", { name: "Reverse" })
    .click();
  await holdToConfirm(page.getByRole("alertdialog", { name: "Reverse action?" }).getByRole("button", { name: "Hold to reverse" }));
  await expect.poll(serialStatus).toEqual({ "SN-1": "in_stock", "SN-2": "in_stock", "SN-3": "in_stock" });
  expect(await lotsLeft()).toEqual({ "L-A": 5, "L-B": 5 });
  expect(await rpc("customerSales.listCustomerSales", {})).toEqual([]);
  expect(failures).toEqual([]);
});
