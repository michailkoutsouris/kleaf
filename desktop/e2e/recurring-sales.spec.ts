// Recurring sales in the desktop window, on the business file: one is set up in the sale's own form,
// says when it is due, and one click makes its next sale, unpaid.
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { choose, createBusinessFile, goTo, launch, mutate, rpc, watchApiFailures, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;
let page: Page;
test.beforeEach(async () => void (space = await workspace()));
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

test("the owner sets up a monthly contract, and creates its sale, which is owed, with one click", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Contracts Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "locations.upsertLocation", { name: "Shop", type: "store" });
  await mutate(page, "catalog.upsertCatalogItem", { customName: "Hosting", defaultPrice: 100, itemType: "service", manualTemplate: { templateName: "Hosting" } });
  await mutate(page, "customers.upsertCustomer", { fullName: "Acme Ltd", country: "GBR" });

  // The form opens on today as the next due date and once a month as the repeat.
  await goTo(page, "/operations/sales");
  const ledgerTab = page.getByRole("tabpanel", { name: "Sales ledger" });
  await ledgerTab.getByRole("button", { name: "Add recurring sale" }).click();
  const dialog = page.getByRole("dialog", { name: "Add recurring sale" });
  await expect(dialog.getByRole("combobox", { name: "Payment status" })).toHaveCount(0);
  await choose(dialog.getByRole("combobox", { name: /^Customer/ }), /^Acme Ltd\b/);
  await choose(dialog.getByRole("combobox", { name: /^Catalog item/ }), /^Hosting/);
  await dialog.getByLabel(/^Unit price/).fill("80");
  await dialog.getByRole("button", { name: "Add recurring sale" }).click();
  await expect(dialog).toBeHidden();
  expect(await rpc(page, "customerSales.listCustomerSales")).toEqual([]);

  // It is due, on the dashboard too, and the line over the ledger says so.
  await goTo(page, "/dashboard");
  await page.getByRole("region", { name: /^Needs attention/ }).getByRole("button", { name: /Acme Ltd/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
  const contract = ledgerTab.getByRole("row").filter({ hasText: "Hosting" }).first();
  await expect(contract).toContainText("Due now");
  await contract.getByRole("button", { name: "Create sale" }).click();
  await expect(page.getByText("An unpaid sale was created and the next due date advanced.").first()).toBeVisible();
  await expect(contract).not.toContainText("Due now");

  // At the price typed, owed in full, on the day it was due.
  const [sale] = await rpc(page, "customerSales.listCustomerSales");
  const [recurring] = await rpc(page, "recurringSales.listRecurringSales");
  expect(sale).toMatchObject({ customerName: "Acme Ltd", date: recurring!.firstDueDate, paymentStatus: "unpaid", paidAmount: 0, items: [{ name: "Hosting", unitPrice: 80 }] });
  expect(recurring).toMatchObject({ postedCount: 1, isActive: true });
  expect(recurring!.nextDueDate > recurring!.firstDueDate).toBe(true);
  await expect(ledgerTab.getByRole("table").last().getByRole("row").filter({ hasText: "Acme Ltd" })).toContainText(/80[.,]00/);
  expect(failures).toEqual([]);
});
