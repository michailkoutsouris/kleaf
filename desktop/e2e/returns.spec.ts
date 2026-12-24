// Goods a customer brings back: recorded on their sale, back in stock, paid back, credited, and undone.
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { createBusinessFile, goTo, holdToConfirm, launch, mutate, rowAction, rpc, tableRow, watchApiFailures, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication;
let page: Page;
test.beforeEach(async () => void (space = await workspace()));
test.afterEach(async () => {
  await app?.close();
  await space.cleanup();
});

test("the owner takes back part of an invoiced sale, then the rest damaged, and deletes the last return", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Returns Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "locations.upsertLocation", { name: "Shop", type: "store" });
  await mutate(page, "businessProfile.saveBusinessProfile", { companyName: "Kleaf Shop", taxId: "GB999999973", address: "1 High Street", city: "London", postalCode: "N1 1AA" });
  const camera = await mutate(page, "inventory.upsertInventoryItem", { sku: "CAM-1", name: "Camera", currentStock: 0, trackingMode: "serial" });
  await mutate(page, "inventory.createStockMovement", { itemId: camera.id, movementType: "in", quantity: 3, serials: ["A1", "A2", "A3"] });
  const product = await mutate(page, "catalog.upsertCatalogItem", { customName: "Trail camera", defaultPrice: 100, itemType: "product", manualTemplate: { templateName: "Trail camera" }, inventoryItemId: camera.id });
  const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Acme Ltd", country: "GBR" });
  const sale = await mutate(page, "customerSales.upsertCustomerSale", { customerId: customer.publicId, date: "2026-11-02", paymentMethod: "cash", items: [{ catalogItemId: product.id, quantity: 3, unitPrice: 100 }] });
  const invoice = await mutate(page, "invoices.createCustomerSaleInvoice", { id: sale.id });
  const stock = async () => (await rpc(page, "inventory.getInventoryItem", { id: camera.id }))!.currentStock;
  const saved = async () => (await rpc(page, "customerSales.listCustomerSales"))[0]!;

  await goTo(page, "/operations/sales");
  await rowAction(page, tableRow(page, "Acme Ltd"), "Returns");
  const returns = page.getByRole("dialog", { name: "Returns" });
  await returns.getByRole("spinbutton", { name: /Trail camera/ }).fill("1");
  await expect(returns.getByText("To pay back")).toBeVisible();
  await returns.getByRole("checkbox", { name: "A2" }).click();
  await returns.getByLabel("Paid back by").click();
  await page.getByRole("option", { name: "Card" }).click();
  await returns.getByLabel("Notes").fill("Wrong size");
  await returns.getByRole("button", { name: "Record return" }).click();

  // Back in stock, paid back, and credited on the sale's invoice.
  const row = returns.getByRole("row").filter({ hasText: "Trail camera" });
  await expect(row).toContainText(/100[.,]00/);
  await expect(row).toContainText("CRN-");
  expect(await stock()).toBe(1);
  expect(await saved()).toMatchObject({ amount: 300, returnedAmount: 100, refundedAmount: 100, paidAmount: 200, returns: [{ refundMethod: "card", notes: "Wrong size" }] });
  const credit = (await rpc(page, "invoices.listInvoices")).find((one) => one.documentKind === "credit_note")!;
  expect(credit).toMatchObject({ relatedInvoiceId: invoice.id, totals: { grossAmount: 100 }, lineItems: [{ quantity: 1 }] });

  // The rest comes back damaged: no serials to choose, and nothing goes on the shelf.
  await returns.getByRole("button", { name: "Everything came back" }).click();
  await returns.getByRole("checkbox", { name: /Damaged/ }).click();
  await returns.getByRole("checkbox", { name: /Issue a credit note/ }).click();
  await returns.getByRole("button", { name: "Record return" }).click();
  await expect(returns.getByText("All of this sale came back.")).toBeVisible();
  expect(await stock()).toBe(1);
  await holdDelete(returns.getByRole("row").filter({ hasText: "Damaged" }));
  await expect(returns.getByRole("row").filter({ hasText: "Damaged" })).toHaveCount(0);
  expect(await saved()).toMatchObject({ returnedAmount: 100, paidAmount: 200 });
  await returns.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(tableRow(page, "Acme Ltd")).toContainText(/-.?100[.,]00/);

  // The sale keeps its items while something of it is back.
  await tableRow(page, "Acme Ltd").getByRole("button", { name: "Edit sale" }).click();
  const edit = page.getByRole("dialog", { name: "Edit sale" });
  await expect(edit.getByText(/its items cannot change/)).toBeVisible();
  await expect(edit.getByLabel(/^Quantity/)).toBeDisabled();
  await edit.getByRole("textbox", { name: "Notes" }).fill("Called about it");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  expect(await saved()).toMatchObject({ notes: "Called about it", returnedAmount: 100, amount: 300 });
  expect(failures).toEqual([]);
});

async function holdDelete(row: ReturnType<Page["getByRole"]>) {
  await row.getByRole("button", { name: "Delete return" }).click();
  await holdToConfirm(page.getByRole("alertdialog", { name: "Delete return" }).getByRole("button", { name: /Hold/ }));
}
