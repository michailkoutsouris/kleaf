// Lots, serials and stock counts in the desktop window, on the business file
// (ticket "Lots, expiry and stock counts on SQLite").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, workspace } from "./app";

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
const rpc = (name: string, args: Record<string, unknown>) =>
  page.evaluate(
    ([name, args]) =>
      fetch(`/api/rpc/${name}`, {
        method: "POST",
        body: JSON.stringify({ ...args, clientMutationId: crypto.randomUUID() }),
      }).then((response) => response.json()),
    [name, args] as const,
  );

async function choose(combobox: ReturnType<Page["getByRole"]>, option: string | RegExp) {
  await combobox.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("the owner records stock into a lot with an expiry date, looks up a serial and reconciles a due stock count", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Tracking Test.korvin"));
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
  await page.getByRole("button", { name: "Add Item" }).first().click();
  const add = page.getByRole("dialog", { name: "Add Inventory Item" });
  await add.getByRole("textbox", { name: /SKU/ }).fill("OIL-5W30");
  await add.getByRole("textbox", { name: /Item Name/ }).fill("Engine oil");
  await add.getByRole("tab", { name: "Stock Settings" }).click();
  await choose(add.getByRole("combobox", { name: "Unit tracking" }), "Lots / batches (expiry)");
  await add.getByRole("button", { name: "Add Item" }).click();
  await expect(add).toBeHidden();

  // 12 litres into lot L-2401, expiring 15 September 2027.
  await row("Engine oil").getByRole("button", { name: "Adjust Stock" }).click();
  const adjust = page.getByRole("dialog", { name: "Adjust Stock" });
  await adjust.locator("#quantity").fill("12");
  await adjust.getByRole("button", { name: "Add lot" }).click();
  await adjust.getByRole("textbox", { name: "Lot number", exact: true }).fill("L-2401");
  await adjust.getByRole("spinbutton", { name: "Quantity", exact: true }).fill("12");
  await adjust.getByLabel("Expiry date").fill("2027-09-15");
  await adjust.getByRole("button", { name: /Adjust Stock|Save/ }).last().click();
  await expect(adjust).toBeHidden();
  await expect(row("Engine oil").getByRole("cell").filter({ hasText: /^12/ })).not.toHaveCount(0);

  // The lot register keeps the lot with its expiry date.
  await row("Engine oil").getByRole("button", { name: "Lot register" }).click();
  const lots = page.getByRole("dialog", { name: "Lot register" });
  await expect(lots.getByText("L-2401")).toBeVisible();
  await expect(lots).toContainText("12 / 12");
  await expect(lots).toContainText("Expires 2027-09-15");
  await lots.getByRole("button", { name: "Close" }).last().click();
  await expect(lots).toBeHidden();

  // Look up a serial: which item it is and whether it is in stock.
  await row("Camera").getByRole("button", { name: "Serial register" }).click();
  const serials = page.getByRole("dialog", { name: "Serial register" });
  await serials.getByPlaceholder("Look up any serial number (warranty check)").fill("SN-1002");
  await serials.getByRole("button", { name: "Look up" }).click();
  await expect(serials.getByText(/SN-1002 · Camera · In stock/)).toBeVisible();
  await serials.getByRole("button", { name: "Close" }).last().click();
  await expect(serials).toBeHidden();

  // The count-due list holds the never-counted untracked items, never the tracked ones.
  await page.getByRole("tab", { name: "Counts due" }).click();
  await expect(row("Washer")).toContainText("Never counted");
  await expect(row("Camera")).toHaveCount(0);
  await expect(row("Engine oil")).toHaveCount(0);

  // Count the washers: 47 on the shelf.
  await row("Washer").getByRole("button", { name: "Count Stock" }).click();
  const count = page.getByRole("dialog", { name: "Stock Count" });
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
