// Locations, settings and the business profile in the desktop window, on the
// business file (ticket "Locations and business profile on SQLite").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { holdToConfirm, clickMenu, createBusinessFile, goTo, launch, unlock, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

/** The locations table's row for `name`. */
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

async function addLocation(page: Page, name: string, type?: string) {
  await page.getByRole("button", { name: "New location" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New location" });
  await dialog.getByRole("textbox", { name: /name/i }).fill(name);
  if (type) {
    await dialog.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: type }).click();
  }
  await dialog.getByRole("button", { name: "Create location" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, name)).toBeVisible();
}

test("the owner adds, edits and deletes locations and changes the default", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Locations Test.korvin"));
  await goTo(page, "/operations/locations");
  await expect(page.getByText("No locations yet").first()).toBeVisible();

  await addLocation(page, "Central Warehouse");
  await expect(row(page, "Central Warehouse").getByText("Default")).toBeVisible();
  await addLocation(page, "Downtown Store", "Store");
  await expect(row(page, "Downtown Store").getByText("Default")).toHaveCount(0);

  // Choosing another location as the default moves the mark.
  await row(page, "Downtown Store").getByRole("button", { name: "Edit location" }).click();
  let dialog = page.getByRole("dialog", { name: "Edit location" });
  await dialog.getByRole("switch", { name: "Default location" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, "Downtown Store").getByText("Default")).toBeVisible();
  await expect(row(page, "Central Warehouse").getByText("Default")).toHaveCount(0);

  await row(page, "Central Warehouse").getByRole("button", { name: "Edit location" }).click();
  dialog = page.getByRole("dialog", { name: "Edit location" });
  await dialog.getByRole("textbox", { name: /name/i }).fill("Harbour Warehouse");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, "Harbour Warehouse")).toBeVisible();

  await row(page, "Harbour Warehouse").getByRole("button", { name: "Delete location" }).click();
  await holdToConfirm(page.getByRole("alertdialog").getByRole("button", { name: "Hold to delete" }));
  await expect(row(page, "Harbour Warehouse")).toHaveCount(0);
  await expect(row(page, "Downtown Store").getByText("Default")).toBeVisible();
});

test("the location picker pre-selects the default and quick-adds a new location", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Picker Test.korvin"));
  await goTo(page, "/operations/locations");
  await addLocation(page, "Central Warehouse");
  await addLocation(page, "Downtown Store", "Store");
  await row(page, "Downtown Store").getByRole("button", { name: "Edit location" }).click();
  const edit = page.getByRole("dialog", { name: "Edit location" });
  await edit.getByRole("switch", { name: "Default location" }).click();
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();

  // The vehicle dialog carries the shared picker; vehicles are not on the business file yet.
  await goTo(page, "/operations/vehicles");
  await page.getByRole("button", { name: "Add Vehicle" }).first().click();
  const picker = page.getByRole("combobox", { name: /^Location/ });
  await expect(picker).toHaveText(/Downtown Store/);

  // The new location's form opens as a pane beside the vehicle form, in the same dialog.
  await page.getByRole("button", { name: "New location" }).click();
  await page.getByRole("textbox", { name: /^Name/ }).fill("North Depot");
  await page.getByRole("button", { name: "Create location" }).click();
  await expect(page.getByRole("button", { name: "Create location" })).toBeHidden();
  await expect(picker).toHaveText(/North Depot/);
});

test("with the business profile left empty, every page on the business file works", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Empty Profile.korvin"));
  // A page whose module is not on the business file yet gets 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });

  for (const [path, heading] of [
    ["/operations/customers", "Customers"],
    ["/operations/locations", "Locations"],
    ["/operations/products-services", "Products & Services"],
    ["/operations/history", "History"],
    ["/settings/organization", "Settings"],
  ]) {
    await goTo(page, path);
    await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  await expect(page.getByRole("textbox", { name: "Company Name" })).toHaveValue("");
  expect(failures).toEqual([]);
});

test("settings and the business profile survive lock and restart", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Settings Test.korvin"));
  await goTo(page, "/settings/organization");

  await page.getByRole("textbox", { name: "Company Name" }).fill("Example Workshop Ltd");
  await page.getByRole("textbox", { name: "City", exact: true }).fill("Patras");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Business profile saved").first()).toBeVisible();

  await page.getByRole("spinbutton", { name: "Base Register Amount" }).fill("250");
  await page.getByRole("button", { name: "Save Settings" }).click();
  await expect(page.getByText("Financial settings updated").first()).toBeVisible();

  await page.getByRole("tab", { name: "Documents and taxes" }).click();
  await page.getByRole("textbox", { name: "IBAN" }).fill("GR1601101250000000012300695");
  await page.getByRole("textbox", { name: "Beneficiary name" }).fill("Example Workshop Ltd");
  await page.getByRole("button", { name: "Save account" }).click();
  await expect(page.getByText("Payment settings saved").first()).toBeVisible();

  await page.getByRole("spinbutton", { name: "Approval threshold" }).fill("500");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Orders at or over the threshold now require approval.").first()).toBeVisible();

  const expectSaved = async () => {
    await goTo(page, "/settings/organization");
    await expect(page.getByRole("textbox", { name: "Company Name" })).toHaveValue("Example Workshop Ltd");
    await expect(page.getByRole("textbox", { name: "City", exact: true })).toHaveValue("Patras");
    await expect(page.getByRole("spinbutton", { name: "Base Register Amount" })).toHaveValue("250");
    await page.getByRole("tab", { name: "Documents and taxes" }).click();
    await expect(page.getByRole("textbox", { name: "IBAN" })).toHaveValue("GR1601101250000000012300695");
    await expect(page.getByRole("spinbutton", { name: "Approval threshold" })).toHaveValue("500");
  };

  await clickMenu(app, "lock");
  await unlock(page);
  await expectSaved();

  await app.close();
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await expectSaved();
});
