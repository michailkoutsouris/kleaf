// The catalog of products and services in the desktop window, on the business
// file (ticket "Catalog on SQLite; item type chosen by the business owner").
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
const row = (page: Page, text: string) => page.getByRole("row").filter({ hasText: text });

/** A new business file with a default location (every catalog item has one), on the products and services page. */
async function openCatalog(name: string) {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, `${name}.korvin`));
  const saved = await page.evaluate(() =>
    fetch("/api/rpc/locations.upsertLocation", {
      method: "POST",
      body: JSON.stringify({ name: "Central Warehouse", type: "warehouse", clientMutationId: crypto.randomUUID() }),
    }).then((response) => response.status),
  );
  expect(saved).toBe(200);
  await goTo(page, "/operations/products-services");
  await expect(page.getByRole("heading", { name: "Products & Services" }).first()).toBeVisible();
}

async function choose(page: Page, combobox: ReturnType<Page["getByRole"]>, option: string) {
  await combobox.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function addManualItem(name: string, itemType: string, unit?: string) {
  await page.getByRole("button", { name: "Add manual item" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add to catalog" });
  await dialog.getByRole("textbox", { name: /Display name/ }).fill(name);
  await choose(page, dialog.getByRole("combobox", { name: "Item type" }), itemType);
  if (unit) await choose(page, dialog.getByRole("combobox", { name: "Unit label" }), unit);
  await dialog.getByRole("button", { name: "Add Catalog Item" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, name)).toBeVisible();
}

const setLanguage = async (language: string) => {
  await page.evaluate((value) => localStorage.setItem("language", value), language);
  await page.reload();
};

test("the owner creates, edits, searches and deletes products and services, seeing units in the UI language", async () => {
  await openCatalog("Catalog Test");
  await addManualItem("Window cleaning", "Service", "Hours");
  await addManualItem("Wiper blade", "Product");
  await expect(row(page, "Window cleaning")).toContainText("Hours");
  await expect(row(page, "Wiper blade")).toContainText("Pieces");

  await row(page, "Wiper blade").getByRole("button", { name: "Edit catalog item" }).click();
  const edit = page.getByRole("dialog", { name: "Edit catalog item" });
  await expect(edit.getByRole("combobox", { name: "Item type" })).toHaveText("Product");
  await edit.getByLabel("Default price").fill("12.50");
  await edit.getByRole("button", { name: "Update Catalog Item" }).click();
  await expect(edit).toBeHidden();
  await expect(row(page, "Wiper blade")).toContainText(/12[.,]50/);

  await page.getByRole("button", { name: "Search", exact: true }).last().click();
  await page.getByPlaceholder("Search catalog (name, code, category)...").fill("wiper");
  await expect(row(page, "Window cleaning")).toHaveCount(0);
  await expect(row(page, "Wiper blade")).toBeVisible();
  await page.getByPlaceholder("Search catalog (name, code, category)...").fill("");

  // Switching the interface language switches the unit names shown.
  await setLanguage("el");
  await expect(row(page, "Window cleaning")).toContainText("Ώρες");
  await expect(row(page, "Wiper blade")).toContainText("Τεμάχια");
  await setLanguage("en");
  await expect(row(page, "Window cleaning")).toContainText("Hours");

  await row(page, "Wiper blade").getByRole("button", { name: "Delete item" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(row(page, "Wiper blade")).toHaveCount(0);
  await expect(row(page, "Window cleaning")).toBeVisible();
});

test("the Greek starter templates are searched, filtered by sector and added to the catalog with no network", async () => {
  await openCatalog("Template Test");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  await page.getByRole("button", { name: "Expand template library" }).click();
  // The template library's card: the nearest box around its description that holds a table.
  const library = page
    .getByText("Search Greek government templates and add them to your catalog.")
    .locator("xpath=ancestor::*[.//table][1]");
  const templateRow = (text: string) => library.getByRole("row").filter({ hasText: text });

  await library.getByRole("button", { name: /^Sector/ }).click();
  await page.getByRole("option", { name: /ΔΙΑΜΟΝΗ ΚΑΙ ΥΠΗΡΕΣΙΕΣ ΕΣΤΙΑΣΗΣ/ }).click();
  await page.keyboard.press("Escape");
  await expect(templateRow("Ξενοδοχεία και παρόμοια καταλύματα")).toContainText("Nights");
  await expect(templateRow("κομμωτηρίων")).toHaveCount(0);
  await library.getByRole("button", { name: "Clear Sector", exact: true }).click();

  await library.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByPlaceholder("Search by name, category or code").fill("κομμωτ");
  const hairdressing = templateRow("Δραστηριότητες κομμωτηρίων και κουρείων");
  await expect(hairdressing).toHaveCount(1);
  await expect(hairdressing).toContainText("Services");
  await expect(templateRow("Ξενοδοχεία")).toHaveCount(0);
  await hairdressing.getByRole("button", { name: "Add" }).click();
  const dialog = page.getByRole("dialog", { name: "Add to catalog" });
  await expect(dialog.getByRole("combobox", { name: "Item type" })).toHaveText("Service");
  await dialog.getByRole("textbox", { name: /Display name/ }).fill("Haircut");
  await dialog.getByLabel("Default price").fill("15");
  await dialog.getByRole("button", { name: "Add Catalog Item" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, "Haircut")).toContainText("Services");

  expect(requests.filter((url) => !url.startsWith("app://"))).toEqual([]);
});

test("the owner builds a bundle from catalog items", async () => {
  await openCatalog("Bundle Test");
  await addManualItem("Shampoo", "Product");
  await addManualItem("Wash and cut", "Bundle", "Sessions");

  await row(page, "Wash and cut").getByRole("button", { name: "Edit catalog item" }).click();
  const edit = page.getByRole("dialog", { name: "Edit catalog item" });
  await edit.getByRole("tab", { name: "Bundle items" }).click();
  await choose(page, edit.getByRole("combobox", { name: "Child catalog item" }), "Shampoo");
  await edit.getByRole("button", { name: "Add bundle item" }).click();
  await expect(edit.getByRole("row").filter({ hasText: "Shampoo" })).toBeVisible();
  await edit.getByRole("button", { name: "Cancel" }).click();
  await expect(edit).toBeHidden();

  await expect(row(page, "Wash and cut")).toContainText("1 bundle items");
});
