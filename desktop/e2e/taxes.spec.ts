// Tax codes and groups in the desktop window (ticket "Tax codes and tax groups,
// first used by customer sales"): the Greek preset's codes in Settings, edited
// there, and a sale line taxed by its group.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { choose, createBusinessFile, goTo, launch, mutate, rpc, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;
let page: Page;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  if (test.info().status !== test.info().expectedStatus) await page?.screenshot({ path: test.info().outputPath("failure.png") }).catch(() => undefined);
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

test("the owner renames a seeded tax code in Settings, and a sale line shows its group's tax", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Taxes Test.kleaf"));
  await mutate(page, "locations.upsertLocation", { name: "Shop", type: "store" });
  await mutate(page, "catalog.upsertCatalogItem", {
    customName: "Book",
    defaultPrice: 10.6,
    itemType: "product",
    taxGroupId: "vat-6",
    manualTemplate: { templateName: "Book" },
  });

  // The Greek preset's codes, renamed in Settings.
  await goTo(page, "/settings/organization?tab=settings-documents");
  const codes = page.getByRole("region", { name: "Tax codes" });
  await expect(codes.getByText("VAT 24%", { exact: true })).toBeVisible();
  await codes.getByRole("button", { name: "Edit VAT 6%" }).click();
  const editor = page.getByRole("dialog", { name: "Edit tax code" });
  await editor.getByLabel(/^Name/).fill("VAT 6% (books)");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toBeHidden();
  await expect(codes.getByText("VAT 6% (books)", { exact: true })).toBeVisible();

  // 10.60 with 6% VAT included carries 0.60 of tax.
  await goTo(page, "/operations/sales");
  await page.getByRole("button", { name: "Record Sale" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Record Customer Sale" });
  // A new sale opens on an empty line.
  await choose(dialog.getByRole("combobox", { name: "Catalog item *" }), /^Book/);
  await dialog.getByRole("button", { name: "Tax group and note" }).click();
  await expect(dialog.getByRole("combobox", { name: "Tax group" })).toHaveText("Automatic: VAT 6%");
  await expect(dialog.getByText("Tax", { exact: true }).locator("xpath=following-sibling::*[1]")).toHaveText(/0\.60/);
  await dialog.getByRole("button", { name: "Add Sale" }).click();
  await expect(dialog).toBeHidden();

  const [sale] = await rpc(page, "customerSales.listCustomerSales");
  expect(sale).toMatchObject({ amount: 10.6, netAmount: 10, taxAmount: 0.6 });
  expect(sale.items[0].taxes).toEqual([expect.objectContaining({ code: "vat-6", rate: 6, amount: 0.6 })]);
});
