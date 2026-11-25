// One business currency (ticket "Business currency everywhere; reports never
// mix currencies"): with pounds sterling as the business currency, no screen in
// the desktop window shows a euro sign. With KORVIN_APP set this runs on the
// packaged test build (Seam 3). Saved PDFs join with the modules that make them
// (quotes, invoices, the report builder) as they move to the business file.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { addCustomer, clickMenu, createBusinessFile, goTo, launch, setBusinessCurrency, unlock, workspace } from "./app";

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

// Every page of the app, ported to the business file or not.
const SCREENS = [
  "/dashboard",
  "/operations",
  "/operations/customers",
  "/operations/suppliers-orders",
  "/operations/products-services",
  "/operations/inventory",
  "/operations/personnel",
  "/operations/locations",
  "/operations/sales",
  "/operations/quotes",
  "/operations/invoicing",
  "/operations/register-closure",
  "/operations/vehicles",
  "/operations/appointments",
  "/operations/calendar",
  "/operations/accommodation",
  "/operations/crm",
  "/operations/reports",
  "/operations/history",
  "/settings/organization",
];

test("with pounds as the business currency, no screen shows a euro sign", async () => {
  ({ app, page } = await launch(space.userData));
  // A UK business file starts in pounds, so no euro was ever its currency (History shows changes).
  await createBusinessFile(app, page, join(space.dir, "Pounds.korvin"), undefined, { country: "United Kingdom" });
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Anna Pound");

  await setBusinessCurrency(page, "GBP");
  await expect(page.locator("#organizationCurrency")).toContainText("GBP");

  // The business currency is kept in the business file, across a lock.
  await clickMenu(app, "lock");
  await unlock(page);
  await goTo(page, "/operations/customers");
  await expect(page.getByText("£0.00").first()).toBeVisible();

  for (const screen of SCREENS) {
    await goTo(page, screen);
    await expect(page.getByRole("heading", { level: 1 }).first(), screen).toBeVisible();
    // A page that polls (Accommodation) never goes idle: check it once its first reads are in.
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
    await expect(page.locator("body"), screen).not.toContainText(/€|\bEUR\b|\beuros?\b/i);
  }
});
