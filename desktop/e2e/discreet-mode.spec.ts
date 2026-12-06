// Discreet mode in the desktop app (docs/discreet-mode.md): the top bar's switch hides every amount
// at one click, keeps dialogs with prices closed behind a notice, stays on across a restart, and
// turns off only with the business file's passphrase.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, mutate, PASSPHRASE, unlock, workspace } from "./app";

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

// The format follows the computer's locale: "€10.00" here, "10,00 €" there.
const PRICE = /10[.,]00/;
const BLOCKED = "Documents, exports and anything that shows prices stay closed while it is on.";

test("discreet mode hides amounts, keeps a dialog with prices closed, survives a restart and turns off only with the passphrase", async () => {
  const file = join(space.dir, "Discreet.korvin");
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, file);
  const shop = await mutate(page, "locations.upsertLocation", { name: "Shop", type: "store" });
  await mutate(page, "inventory.upsertInventoryItem", { sku: "BRK", name: "Brake Pad", currentStock: 20, costPrice: 5, sellingPrice: 10, locationId: shop.publicId });
  await goTo(page, "/operations/inventory");
  // By element, not by role: both are still read while the turn-off dialog covers the page.
  const row = () => page.locator("tbody tr", { hasText: "Brake Pad" });
  const toggle = () => page.locator("[data-discreet-toggle]");
  const turnOff = () => page.getByRole("dialog", { name: "Turn off discreet mode" });
  await expect(row()).toContainText(PRICE);
  await expect(toggle()).toHaveAccessibleName("Discreet mode");
  await expect(toggle()).toHaveAttribute("aria-pressed", "false");

  // On at one click: the amounts are gone from the page, and what stands in their place is blurred.
  await toggle().click();
  await expect(toggle()).toHaveAttribute("aria-pressed", "true");
  await expect(row()).toContainText("•••••");
  await expect(row()).not.toContainText(PRICE);
  await expect(page.locator("main")).not.toContainText(/100[.,]00/); // the stock's value, on its tile
  await expect(row().locator("[data-amount]").first()).toHaveCSS("filter", /blur/);

  // A dialog with prices stays closed, and the notice offers the way out.
  await row().getByRole("button", { name: "Edit item" }).click();
  await expect(page.getByText(BLOCKED)).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Turn off discreet mode" }).click();
  await expect(turnOff()).toBeVisible();
  await turnOff().getByRole("button", { name: "Cancel" }).click();
  await expect(turnOff()).toBeHidden();
  await expect(toggle()).toHaveAttribute("aria-pressed", "true");

  // A dialog with no price in it opens as ever.
  await goTo(page, "/operations/locations");
  await page.getByRole("button", { name: "New location" }).first().click();
  const location = page.getByRole("dialog", { name: "New location" });
  await expect(location).toBeVisible();
  await location.getByRole("button", { name: "Cancel" }).click();

  // Still on after the app restarts.
  await app.close();
  ({ app, page } = await launch(space.userData, {}, [file]));
  await unlock(page);
  await goTo(page, "/operations/inventory");
  await expect(toggle()).toHaveAttribute("aria-pressed", "true");
  await expect(row()).toContainText("•••••");
  await expect(row()).not.toContainText(PRICE);

  // Off only with the passphrase.
  await toggle().click();
  await turnOff().getByLabel("Passphrase", { exact: true }).fill("not the passphrase");
  await turnOff().getByRole("button", { name: "Show amounts" }).click();
  await expect(page.getByText("Discreet mode stays on")).toBeVisible();
  await expect(toggle()).toHaveAttribute("aria-pressed", "true");
  await expect(row()).not.toContainText(PRICE);
  await turnOff().getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await turnOff().getByRole("button", { name: "Show amounts" }).click();
  await expect(turnOff()).toBeHidden();
  await expect(toggle()).toHaveAttribute("aria-pressed", "false");
  await expect(row()).toContainText(PRICE);
  await row().getByRole("button", { name: "Edit item" }).click();
  await expect(page.getByRole("dialog", { name: /Edit/ })).toBeVisible();
});
