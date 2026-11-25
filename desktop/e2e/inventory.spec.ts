// Inventory in the desktop window, on the business file (ticket "Inventory
// items and stock movements on SQLite").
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

test("the owner keeps items, categories and item suppliers, moves and transfers stock and sees the low-stock list", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Inventory Test.korvin"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await rpc("locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  await rpc("locations.upsertLocation", { name: "Downtown Store", type: "store" });
  await rpc("inventory.upsertInventorySupplier", { name: "Acme Parts" });
  await rpc("inventory.upsertInventoryItem", { sku: "WASH-1", name: "Washer", currentStock: 50, minimumStock: 5 });
  await goTo(page, "/operations/inventory");
  await expect(row("Washer")).toBeVisible();

  // A category.
  await page.getByRole("tab", { name: /Categories/ }).click();
  await page.getByRole("button", { name: "Add Category" }).first().click();
  const newCategory = page.getByRole("dialog", { name: "New Category" });
  await newCategory.getByRole("textbox", { name: /Category name/ }).fill("Engine");
  await newCategory.getByRole("button", { name: "Add Category" }).click();
  await expect(newCategory).toBeHidden();
  await row("Engine").getByRole("button", { name: "Edit category" }).click();
  const editCategory = page.getByRole("dialog", { name: "Edit Category" });
  await editCategory.getByRole("textbox", { name: /Category name/ }).fill("Engine parts");
  await editCategory.getByRole("button", { name: "Update Category" }).click();
  await expect(editCategory).toBeHidden();
  await expect(row("Engine parts")).toBeVisible();

  // An item in that category, supplied by Acme Parts, with 10 in stock.
  await page.getByRole("tab", { name: /Inventory Items/ }).click();
  await page.getByRole("button", { name: "Add Item" }).first().click();
  const add = page.getByRole("dialog", { name: "Add Inventory Item" });
  await add.getByRole("textbox", { name: /SKU/ }).fill("BOLT-8");
  await add.getByRole("textbox", { name: /Item Name/ }).fill("Bolt M8");
  await choose(add.getByRole("combobox", { name: "Category" }), "Engine parts");
  await add.getByRole("tab", { name: "Pricing" }).click();
  await add.getByLabel(/Cost Price/).fill("1.25");
  await add.getByRole("tab", { name: "Stock Settings" }).click();
  await add.getByLabel("Initial Stock").fill("10");
  await add.getByLabel("Minimum Stock").fill("2");
  await add.getByRole("tab", { name: /Suppliers/ }).click();
  await add.getByRole("button", { name: "Add Supplier" }).click();
  await choose(add.getByRole("combobox", { name: "Supplier" }), "Acme Parts");
  await add.getByRole("button", { name: "Add Item" }).click();
  await expect(add).toBeHidden();
  await expect(row("Bolt M8")).toContainText("Engine parts");
  await expect(row("Bolt M8")).toContainText("10");

  // Edit it: the item supplier comes back into the form.
  await row("Bolt M8").getByRole("button", { name: "Edit item" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Inventory Item" });
  await edit.getByRole("textbox", { name: /Item Name/ }).fill("Bolt M8 zinc");
  await edit.getByRole("tab", { name: /Suppliers \(1\)/ }).click();
  await expect(edit.getByRole("combobox", { name: "Supplier" })).toHaveText("Acme Parts");
  await edit.getByRole("button", { name: "Update Item" }).click();
  await expect(edit).toBeHidden();
  await expect(row("Bolt M8 zinc")).toBeVisible();

  // A stock movement: 7 out leaves 3.
  await row("Bolt M8 zinc").getByRole("button", { name: "Adjust Stock" }).click();
  const adjust = page.getByRole("dialog", { name: "Adjust Stock" });
  await adjust.getByRole("button", { name: "Remove" }).click();
  await adjust.getByLabel(/Quantity/).fill("7");
  await adjust.getByRole("button", { name: /Adjust Stock|Save/ }).last().click();
  await expect(adjust).toBeHidden();
  await expect(row("Bolt M8 zinc").getByRole("cell").filter({ hasText: /^3/ })).not.toHaveCount(0);

  // A transfer of 2 to the store: a second row for the same SKU there.
  await row("Bolt M8 zinc").getByRole("button", { name: "Transfer stock" }).click();
  const transfer = page.getByRole("dialog", { name: "Transfer stock" });
  await choose(transfer.getByRole("combobox", { name: /Destination location/ }), /^Downtown Store/);
  await transfer.getByLabel(/Quantity/).fill("2");
  await transfer.getByRole("button", { name: "Transfer stock" }).click();
  await expect(transfer).toBeHidden();
  await expect(row("BOLT-8")).toHaveCount(2);
  const items: Array<{ sku: string; currentStock: number }> = await rpc("inventory.listInventoryItems", {});
  expect(items.filter((i) => i.sku === "BOLT-8").map((i) => i.currentStock).sort()).toEqual([1, 2]);

  // The low-stock list: both bolts sit at or below their reorder point of 2, the washers do not.
  await page.getByRole("toolbar").getByRole("button", { name: "Stock", exact: true }).click();
  await page.getByRole("option", { name: "Low Stock" }).click();
  await page.keyboard.press("Escape");
  await expect(row("BOLT-8")).toHaveCount(2);
  await expect(row("Washer")).toHaveCount(0);
  const low: Array<{ sku: string }> = await rpc("inventory.listLowStockItems", {});
  expect(low.map((i) => i.sku)).toEqual(["BOLT-8", "BOLT-8"]);

  // The movements: the initial stock, the 7 taken out and the transfer's two sides.
  await page.getByRole("tab", { name: "Stock Movements" }).click();
  for (const [type, quantity] of [["Initial", "+10"], ["Adjustment", "-7"], ["transfer_out", "-2"], ["transfer_in", "+2"]]) {
    const cell = page.getByRole("cell", { name: quantity, exact: true });
    await expect(page.getByRole("row").filter({ hasText: type }).filter({ has: cell })).toHaveCount(1);
  }
  expect(failures).toEqual([]);
});
