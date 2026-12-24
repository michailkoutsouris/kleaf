// What customers paid and what the business paid: each payment with its day and method, recorded,
// corrected and undone in the window, and the register closure of the day it came in.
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

test("the owner takes a sale's payments in parts, corrects one, pays a bill, and the day's register closure expects what came in", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Payments Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "locations.upsertLocation", { name: "Shop", type: "store" });
  const wash = await mutate(page, "catalog.upsertCatalogItem", { customName: "Wash", defaultPrice: 100, itemType: "service", manualTemplate: { templateName: "Wash" } });
  const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Acme Ltd", country: "GBR" });
  const sale = await mutate(page, "customerSales.upsertCustomerSale", {
    customerId: customer.publicId, date: "2026-11-02", paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: wash.id, quantity: 1, unitPrice: 100 }],
  });
  const supplier = await mutate(page, "suppliers.upsertSupplier", { name: "Utility Co" });
  await mutate(page, "purchaseOrders.upsertPurchaseOrder", { kind: "expense", supplierId: supplier.id, subtotal: 80, orderDate: "2026-11-02", notes: "Electricity" });

  // A part of the sale in cash today, from its row.
  await goTo(page, "/operations/sales");
  await rowAction(page, tableRow(page, "Acme Ltd"), "Payments");
  const payments = page.getByRole("dialog", { name: "Payments" });
  await expect(payments.getByLabel(/^Amount/)).toHaveValue(/^100/);
  await payments.getByLabel(/^Amount/).fill("40");
  await payments.getByRole("button", { name: "Record payment" }).click();
  await expect(payments.getByRole("row").filter({ hasText: "Cash" })).toContainText(/40[.,]00/);
  // Nothing is offered right after a payment, so a second press records nothing; more than the rest is refused.
  await expect(payments.getByLabel(/^Amount/)).toHaveValue("");
  await payments.getByLabel(/^Amount/).fill("70");
  await payments.getByRole("button", { name: "Record payment" }).click();
  await expect(payments.getByText(/The payment is more than the .*60[.,]00.* still owed/)).toBeVisible();
  await payments.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(payments).toBeHidden();
  await expect(tableRow(page, "Acme Ltd")).toContainText(/Outstanding: .*60[.,]00/);

  // Corrected inside the sale's own dialog, which then saves the rest at the version that left.
  await tableRow(page, "Acme Ltd").getByRole("button", { name: "Edit sale" }).click();
  const edit = page.getByRole("dialog", { name: "Edit sale" });
  await page.getByRole("button", { name: "Payments", exact: true }).click();
  // The payments open as a pane beside the sale, in its dialog.
  await edit.getByRole("button", { name: "Edit payment" }).click();
  await edit.getByLabel(/^Amount/).fill("55");
  await edit.getByRole("button", { name: "Save changes" }).last().click();
  await expect(edit.getByRole("row").filter({ hasText: "Cash" }).first()).toContainText(/55[.,]00/);
  await edit.getByRole("button", { name: "Close", exact: true }).click();
  await edit.getByRole("textbox", { name: "Notes" }).fill("Pays on Fridays");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  const [saved] = await rpc(page, "customerSales.listCustomerSales");
  expect(saved).toMatchObject({ id: sale.id, notes: "Pays on Fridays", paidAmount: 55, paymentStatus: "partial", payments: [{ amount: 55, paymentMethod: "cash" }] });

  // The bill, in full by bank transfer, from its row.
  await goTo(page, "/operations/suppliers-orders?tab=expenses");
  const bill = tableRow(page.getByRole("tabpanel", { name: "Expenses" }), "Electricity");
  await bill.getByRole("button", { name: "Payments" }).click();
  await payments.getByLabel("Reference").fill("TR-1207");
  await payments.getByRole("button", { name: "Record payment" }).click();
  await expect(payments.getByRole("row").filter({ hasText: "TR-1207" })).toContainText(/80[.,]00/);
  await expect(payments.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  // Deleted by mistake, and brought back in History.
  await payments.getByRole("button", { name: "Delete payment" }).click();
  await holdToConfirm(page.getByRole("alertdialog", { name: "Delete payment" }).getByRole("button", { name: /Hold/ }));
  await expect(payments.getByText("No payments recorded yet.")).toBeVisible();
  const { entries } = await rpc(page, "activity.list");
  const [removed] = entries;
  expect(removed).toMatchObject({ entityType: "payment", action: "delete" });
  await mutate(page, "activity.reverse", { id: removed!.id });
  await payments.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(bill).toContainText("Paid");
  // Its details list what was paid.
  await bill.getByText("Electricity").click();
  const details = page.getByRole("dialog", { name: /^Electricity/ });
  await expect(details.getByRole("row").filter({ hasText: "TR-1207" })).toContainText(/80[.,]00/);
  await details.getByRole("button", { name: "Close", exact: true }).click();

  // The sale was made in November; its cash came in today, and today's closure expects it.
  const { suggestions } = await rpc(page, "registerClosures.listRegisterClosures");
  expect(suggestions).toEqual([{ date: saved!.payments[0]!.date, cashSales: 55, cardSales: 0, totalSales: 55 }]);
  expect(failures).toEqual([]);
});
