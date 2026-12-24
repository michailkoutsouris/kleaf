// Many inventory or catalog items changed at once in the desktop window, on the
// business file: what a filter hides is left alone, and History undoes it as one.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { choose, createBusinessFile, goTo, holdToConfirm, launch, mutate, rpc, tableRow, watchApiFailures, workspace } from "./app";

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

/** How many items cost what: "100 at 11, 200 at 10". */
const costs = async () => {
  const items = await rpc(page, "inventory.listInventoryItems", {});
  const counts = new Map<number, number>();
  for (const { costPrice } of items) counts.set(costPrice, (counts.get(costPrice) ?? 0) + 1);
  return Object.fromEntries(counts);
};

test("the owner raises the price of the items a search leaves, sees it before saving, and undoes it in one go", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Bulk Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
  await mutate(page, "inventory.importOpeningStock", {
    rows: Array.from({ length: 300 }, (_, index) => [`SKU-${index}`, `${index < 100 ? "Brake pad" : "Oil filter"} ${index}`, "5", "10"]),
    mapping: { sku: 0, name: 1, quantity: 2, costPrice: 3 },
  });

  // Every one of the 300 is ticked, on every page; then a search leaves 100 of them.
  await goTo(page, "/operations/inventory");
  await page.getByRole("checkbox", { name: "Select all" }).click();
  await expect(page.getByRole("button", { name: "Change 300 selected" })).toBeVisible();
  await page.getByRole("toolbar").getByRole("button", { name: "Search", exact: true }).click();
  await page.getByPlaceholder("Search items").fill("brake");
  await page.getByRole("button", { name: "Change 100 selected" }).click();

  const change = page.getByRole("dialog", { name: "Change selected items" });
  await expect(change.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await choose(change.getByRole("combobox", { name: "Price" }), "Unit cost");
  await change.getByRole("spinbutton", { name: "Percent" }).fill("10");
  await expect(change.getByRole("status")).toHaveText("Items that change: 100 of 100");
  await expect(change.getByRole("list", { name: "New prices" }).getByRole("listitem").first()).toHaveText(/^Brake pad 0.*10[.,]00.*11[.,]00/);
  await change.getByRole("button", { name: "Save changes" }).click();
  await expect(change).toBeHidden();
  await expect(tableRow(page, "SKU-0").first()).toContainText(/11[.,]00/);
  expect(await costs()).toEqual({ 10: 200, 11: 100 });

  // One line in History, and one undo.
  await goTo(page, "/operations/history");
  const line = page.getByRole("listitem").filter({ hasText: "Updated · Inventory bulk change" });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("100 items");
  await line.getByRole("button", { name: "Reverse" }).click();
  await holdToConfirm(page.getByRole("alertdialog", { name: "Reverse action?" }).getByRole("button", { name: "Hold to reverse" }));
  await expect(line.getByText("Reversed", { exact: true })).toBeVisible();
  expect(await costs()).toEqual({ 10: 300 });
  expect(failures).toEqual([]);
});

test("the owner sets one price on several catalog items and takes them off sale", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Bulk Catalog Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "locations.upsertLocation", { name: "Shop", type: "store" });
  for (const name of ["Haircut", "Beard trim", "Shampoo"]) {
    await mutate(page, "catalog.upsertCatalogItem", { customName: name, defaultPrice: 12, manualTemplate: { templateName: name, itemType: "service" } });
  }

  await goTo(page, "/operations/products-services");
  await page.getByRole("checkbox", { name: "Select Haircut" }).click();
  await page.getByRole("checkbox", { name: "Select Beard trim" }).click();
  await page.getByRole("button", { name: "Change 2 selected" }).click();
  const change = page.getByRole("dialog", { name: "Change selected items" });
  await choose(change.getByRole("combobox", { name: "Price" }), "Selling price");
  await choose(change.getByRole("combobox", { name: "How it changes" }), "To an amount");
  await change.getByRole("spinbutton", { name: "New price" }).fill("15");
  await choose(change.getByRole("combobox", { name: "Status" }), "Inactive");
  await change.getByRole("button", { name: "Save changes" }).click();
  await expect(change).toBeHidden();
  await expect(tableRow(page, "Haircut")).toContainText(/15[.,]00/);
  await expect(tableRow(page, "Haircut")).toContainText("Inactive");
  await expect(tableRow(page, "Shampoo")).toContainText(/12[.,]00/);
  await expect(tableRow(page, "Shampoo")).not.toContainText("Inactive");
  // Nothing stays ticked.
  await expect(page.getByRole("button", { name: /selected$/ })).toHaveCount(0);
  expect(failures).toEqual([]);
});
