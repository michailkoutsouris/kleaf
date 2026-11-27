// Recorded fiscal documents in the desktop window (ticket "Recorded fiscal
// documents; tax-authority transmission removed"): the owner records a tax
// document issued elsewhere from the sale it covers and from the business
// document it covers, sees each listed there as entered by them and not
// verified, and History has the change from the desktop app.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, rpc, workspace } from "./app";

/** A business profile complete enough to issue business documents under the Greek preset (a fabricated, checksum-valid tax ID). */
const PROFILE = { companyName: "Korvin Workshop", taxId: "094014201", street: "Ermou", streetNumber: "1", city: "Athens", postalCode: "10563" };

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

/** Records one in the open dialog: channel, number and authority mark. */
async function record(page: Page, channel: string, documentNumber: string, authorityMark: string) {
  const dialog = page.getByRole("dialog", { name: "Recorded fiscal documents" });
  await dialog.getByRole("combobox", { name: "Channel" }).click();
  await page.getByRole("option", { name: channel }).click();
  await dialog.getByLabel("Document number").fill(documentNumber);
  await dialog.getByLabel("Authority mark").fill(authorityMark);
  await dialog.getByRole("button", { name: "Record fiscal document" }).click();
  const row = dialog.getByRole("row").filter({ hasText: documentNumber });
  await expect(row).toContainText(authorityMark);
  await expect(row.getByText("Entered by you, not verified")).toBeVisible();
  return dialog;
}

test("the owner records a fiscal document from the sale and from the business document it covers, and sees each listed there", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Fiscal Test.korvin"));
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  const mutate = (name: string, args: Record<string, unknown>) => rpc(page, name, { clientMutationId: crypto.randomUUID(), ...args });
  await mutate("businessProfile.saveBusinessProfile", PROFILE);
  await mutate("locations.upsertLocation", { name: "Cafe", type: "store" });
  const customer = await mutate("customers.upsertCustomer", { customerType: "individual", fullName: "Eleni Fiscal", country: "GRC" });
  const coffee = await mutate("catalog.upsertCatalogItem", { customName: "Coffee", defaultPrice: 3, itemType: "service", manualTemplate: { templateName: "Coffee" } });
  const sale = { id: "SAL-FISC0001" };
  await mutate("customerSales.upsertCustomerSale", {
    id: sale.id,
    customerId: customer.publicId,
    date: "2026-11-20",
    paymentMethod: "cash",
    items: [{ catalogItemId: coffee.id, quantity: 2, unitPrice: 3 }],
  });
  const invoice = await mutate("invoices.createCustomerSaleInvoice", { id: sale.id });

  // From the sale it covers, on the Sales page.
  await goTo(page, "/operations/sales");
  await page.getByRole("row").filter({ hasText: "Eleni Fiscal" }).getByRole("button", { name: "Recorded fiscal documents" }).click();
  let dialog = page.getByRole("dialog", { name: "Recorded fiscal documents" });
  await expect(dialog.getByText("No fiscal documents recorded yet.")).toBeVisible();
  dialog = await record(page, "Tax authority app", "ΑΛΠ-1042", "400001234567890");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  // Opening it again lists it.
  await page.getByRole("row").filter({ hasText: "Eleni Fiscal" }).getByRole("button", { name: "Recorded fiscal documents" }).click();
  await expect(dialog.getByRole("row").filter({ hasText: "ΑΛΠ-1042" })).toContainText("400001234567890");
  await dialog.getByRole("button", { name: "Close" }).click();

  // From the business document it covers, on the Invoicing page.
  await goTo(page, "/operations/invoicing");
  await page.getByRole("row").filter({ hasText: "Eleni Fiscal" }).getByRole("button", { name: "Recorded fiscal documents" }).click();
  dialog = page.getByRole("dialog", { name: "Recorded fiscal documents" });
  await expect(dialog.getByText(invoice.documentNumber)).toBeVisible();
  await expect(dialog.getByText("No fiscal documents recorded yet.")).toBeVisible();
  dialog = await record(page, "Fiscal device", "Z-0007/118", "400001234567891");

  expect(await rpc(page, "fiscalDocuments.listFiscalDocuments", { saleId: sale.id })).toEqual([
    expect.objectContaining({ channel: "authority_app", documentNumber: "ΑΛΠ-1042", authorityMark: "400001234567890", saleId: sale.id }),
  ]);
  expect(await rpc(page, "fiscalDocuments.listFiscalDocuments", { invoiceId: invoice.id })).toEqual([
    expect.objectContaining({ channel: "fiscal_device", documentNumber: "Z-0007/118", authorityMark: "400001234567891", invoiceId: invoice.id }),
  ]);
  const history = (await rpc(page, "activity.list")).entries.filter((e: { entityType: string }) => e.entityType === "fiscal_document");
  expect(history.map((e: { action: string; changeSource: string; reversible: boolean }) => [e.action, e.changeSource, e.reversible])).toEqual([
    ["create", "desktop", true],
    ["create", "desktop", true],
  ]);
  // The window offers no way to send anything to a tax authority.
  await expect(page.getByRole("button", { name: /transmit|myDATA/i })).toHaveCount(0);
  expect(failures).toEqual([]);
});
