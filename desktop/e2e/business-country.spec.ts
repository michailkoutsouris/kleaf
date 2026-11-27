// Setup's business country in the desktop window (spec stories 7-9): first
// run with a country preset and with Other both reach the app, and Settings
// then show the chosen business country, currency and whether catalog prices
// include tax. With KORVIN_APP set this
// runs on the packaged test build (Seam 3).
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { clickMenu, createBusinessFile, goTo, launch, rpc, unlock, workspace } from "./app";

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

async function settingsShow(country: string, currency: string, pricesIncludeTax: boolean) {
  await goTo(page, "/settings/organization");
  await expect(page.getByRole("textbox", { name: "Business country" })).toHaveValue(country);
  await expect(page.locator("#organizationCurrency")).toContainText(currency);
  const prices = page.getByRole("switch", { name: "Catalog prices include tax" });
  await (pricesIncludeTax ? expect(prices).toBeChecked() : expect(prices).not.toBeChecked());
}

test("first run in Greece completes in the computer's time zone, and Settings show Greece and the euro in any language", async () => {
  // The computer's zone, not Greece's: the preset only fills settings.
  ({ app, page } = await launch(space.userData, { TZ: "America/Toronto" }));
  await createBusinessFile(app, page, join(space.dir, "Greek Shop.korvin"));
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);

  await settingsShow("Greece", "EUR", true);
  expect(await rpc(page, "settings.getSettings")).toMatchObject({
    country: "GR",
    currency: "EUR",
    pricesIncludeTax: true,
    defaultTaxGroup: "vat-24",
    timeZone: "America/Toronto",
    documentValidity: { requiresCertifiedChannel: true },
  });

  // The interface language is this computer's choice, apart from the business country.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitemradio", { name: /^Deutsch/ }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("textbox", { name: "Land des Unternehmens" })).toHaveValue("Griechenland");
  expect(await rpc(page, "settings.getSettings")).toMatchObject({ country: "GR", currency: "EUR" });
});

test("first run with Other completes with the currency the owner picked, kept across a lock", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Elsewhere.korvin"), undefined, { country: "Other", currency: "CHF" });
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);

  await settingsShow("Other", "CHF", false);
  expect(await rpc(page, "settings.getSettings")).toMatchObject({
    country: "OTHER",
    currency: "CHF",
    taxCodes: [],
    taxId: null,
    documentValidity: { requiresCertifiedChannel: null, notice: { canTurnOff: true, on: true } },
  });

  // The owner changes the prices-include-tax default the preset filled in.
  await page.getByRole("switch", { name: "Catalog prices include tax" }).click();
  await expect(page.getByRole("switch", { name: "Catalog prices include tax" })).toBeChecked();

  await clickMenu(app, "lock");
  await unlock(page);
  await settingsShow("Other", "CHF", true);
  expect(await rpc(page, "settings.getSettings")).toMatchObject({ pricesIncludeTax: true });
});
