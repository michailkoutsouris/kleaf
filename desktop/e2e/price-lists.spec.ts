// Price lists in the desktop window, on the business file (ticket "Price lists on SQLite").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { addCustomer, choose, createBusinessFile, goTo, holdToConfirm, launch, workspace } from "./app";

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

/** Calls an RPC from the window, as the RPC client does. */
const rpc = (name: string, args: Record<string, unknown>) =>
  page.evaluate(
    ([rpcName, rpcArgs]) =>
      fetch(`/api/rpc/${rpcName}`, {
        method: "POST",
        body: JSON.stringify({ ...rpcArgs, clientMutationId: crypto.randomUUID() }),
      }).then(async (response) => ({ status: response.status, body: await response.json() })),
    [name, args] as const,
  );

/** Opens the one customer's edit dialog from its table row, picks `priceList` (one scrolling page, no tabs) and saves. */
async function assignPriceList(priceList: string) {
  await page.getByRole("button", { name: "Edit customer", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Customer" });
  await choose(dialog.getByRole("combobox", { name: "Price list" }), priceList);
  await dialog.getByRole("button", { name: "Update Customer" }).click();
  await expect(dialog).toBeHidden();
}

test("the owner creates, edits and deletes a price list with tiers and assigns it to a customer", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Price Lists Test.kleaf"));
  expect((await rpc("locations.upsertLocation", { name: "HQ", type: "warehouse" })).status).toBe(200);
  for (const [customName, defaultPrice] of [["Widget", 100], ["Gadget", 50]] as const) {
    const saved = await rpc("catalog.upsertCatalogItem", {
      customName,
      defaultPrice,
      itemType: "product",
      manualTemplate: { templateName: customName },
    });
    expect(saved.status).toBe(200);
  }
  // Every call these pages make runs on the business file.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Buyer SA");

  // Create a list with a tier.
  await page.getByRole("button", { name: "Price lists" }).click();
  const dialog = page.getByRole("dialog", { name: "Price lists" });
  await expect(dialog.getByText("No price lists yet.")).toBeVisible();
  await dialog.getByRole("button", { name: "New price list" }).click();
  const editor = page.getByRole("dialog", { name: "New price list" });
  await editor.getByLabel("Name").fill("Wholesale");
  await editor.getByLabel("Adjustment %").fill("-5");
  await editor.getByRole("button", { name: "Add tier" }).click();
  await choose(editor.getByRole("combobox", { name: "Catalog item" }), /^Widget/);
  await editor.getByLabel("From quantity").fill("10");
  await editor.getByLabel("Unit price").fill("80");
  await editor.getByRole("button", { name: "Create price list" }).click();
  await expect(page.getByRole("dialog", { name: "Price lists" }).getByText("Wholesale")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Price lists" }).getByText("-5% · Tax included · 1 tiers (Widget)")).toBeVisible();

  // Edit it: a new name, adjustment and a second tier.
  await page.getByRole("button", { name: "Edit price list" }).click();
  const edit = page.getByRole("dialog", { name: "Edit price list" });
  await expect(edit.getByLabel("Name")).toHaveValue("Wholesale");
  await edit.getByLabel("Name").fill("Trade");
  await edit.getByLabel("Adjustment %").fill("-10");
  await edit.getByRole("button", { name: "Add tier" }).click();
  await choose(edit.getByRole("combobox", { name: "Catalog item" }).nth(1), /^Gadget/);
  await edit.getByLabel("Unit price").nth(1).fill("40");
  await edit.getByRole("button", { name: "Update price list" }).click();
  const lists = page.getByRole("dialog", { name: "Price lists" });
  await expect(lists.getByText(/^-10% · Tax included · 2 tiers \((Widget, Gadget|Gadget, Widget)\)$/)).toBeVisible();
  await lists.getByRole("button", { name: "Close", exact: true }).click();

  // Assign it to the customer: their prices now come from the list.
  await assignPriceList("Trade");
  const customer = (await rpc("customers.listCustomers", {})).body[0];
  expect(customer.priceListId).toBeTruthy();
  const widget = (await rpc("catalog.listCatalogItems", {})).body.find((item: { customName: string }) => item.customName === "Widget");
  const resolved = await rpc("priceLists.getResolvedPrices", {
    customerId: customer.publicId,
    lines: [
      { catalogItemId: widget.id, quantity: 12 },
      { catalogItemId: widget.id, quantity: 1 },
    ],
  });
  expect(resolved.body).toMatchObject({
    priceListName: "Trade",
    prices: [{ unitPrice: 80, source: "tier" }, { unitPrice: 90, source: "adjustment" }],
  });

  // A list a customer uses is not deleted; once unassigned it is.
  await page.getByRole("button", { name: "Price lists" }).click();
  await page.getByRole("dialog", { name: "Price lists" }).getByRole("button", { name: "Delete price list" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete price list" });
  await holdToConfirm(confirm.getByRole("button", { name: "Hold to delete" }));
  await expect(page.getByText("Price list is assigned to 1 customer(s) — unassign them first")).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Price lists" }).getByText("Trade")).toBeVisible();
  await page.getByRole("dialog", { name: "Price lists" }).getByRole("button", { name: "Close", exact: true }).click();
  failures.length = 0; // the refused delete answered 409 on purpose

  await assignPriceList("Default prices");
  await page.getByRole("button", { name: "Price lists" }).click();
  await page.getByRole("dialog", { name: "Price lists" }).getByRole("button", { name: "Delete price list" }).click();
  await holdToConfirm(page.getByRole("alertdialog", { name: "Delete price list" }).getByRole("button", { name: "Hold to delete" }));
  await expect(page.getByRole("dialog", { name: "Price lists" }).getByText("No price lists yet.")).toBeVisible();
  expect(failures).toEqual([]);
});

test("a sale from a tax-included list and one from a tax-excluded list show their totals", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Price List Taxes Test.kleaf"));
  expect((await rpc("locations.upsertLocation", { name: "Shop", type: "store" })).status).toBe(200);
  for (const [customName, defaultPrice] of [["Gadget", 5], ["Widget", 12.4]] as const) {
    expect((await rpc("catalog.upsertCatalogItem", { customName, defaultPrice, itemType: "product", manualTemplate: { templateName: customName } })).status).toBe(200);
  }

  // Two lists with a 10.00 Widget tier: Retail includes the Greek preset's 24% VAT, Wholesale does not.
  await goTo(page, "/operations/customers");
  await page.getByRole("button", { name: "Price lists" }).click();
  for (const [name, includesTax] of [["Retail", true], ["Wholesale", false]] as const) {
    await page.getByRole("dialog", { name: "Price lists" }).getByRole("button", { name: "New price list" }).click();
    const editor = page.getByRole("dialog", { name: "New price list" });
    await editor.getByLabel("Name").fill(name);
    const switchControl = editor.getByRole("switch", { name: "Prices include tax" });
    await expect(switchControl).toBeChecked(); // the business default, from the Greek preset
    if (!includesTax) await switchControl.click();
    await editor.getByRole("button", { name: "Add tier" }).click();
    await choose(editor.getByRole("combobox", { name: "Catalog item" }), /^Widget/);
    await editor.getByLabel("Unit price").fill("10");
    await editor.getByRole("button", { name: "Create price list" }).click();
    await expect(page.getByRole("dialog", { name: "Price lists" }).getByText(name, { exact: true })).toBeVisible();
  }
  const lists = page.getByRole("dialog", { name: "Price lists" });
  await expect(lists.getByText("No adjustment · Tax excluded · 1 tiers (Widget)")).toBeVisible();
  await lists.getByRole("button", { name: "Close", exact: true }).click();
  for (const list of (await rpc("priceLists.listPriceLists", {})).body as Array<{ id: string; name: string }>) {
    expect((await rpc("customers.upsertCustomer", { fullName: `${list.name} buyer`, country: "GRC", priceListId: list.id })).status).toBe(200);
  }

  // Each buyer's Widget is priced 10.00 from their list.
  await goTo(page, "/operations/sales");
  const amountBeside = (dialog: ReturnType<Page["getByRole"]>, label: string) =>
    dialog.getByText(label, { exact: true }).locator("xpath=following-sibling::*[1]");
  for (const [buyer, net, tax, total] of [
    ["Retail buyer", /8[.,]06/, /1[.,]94/, /10[.,]00/],
    ["Wholesale buyer", /10[.,]00/, /2[.,]40/, /12[.,]40/],
  ] as const) {
    await page.getByRole("button", { name: "Record Sale" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Record Customer Sale" });
    await choose(dialog.getByRole("combobox", { name: "Customer" }), buyer);
    await choose(dialog.getByRole("combobox", { name: "Catalog item *" }), /^Gadget/);
    await choose(dialog.getByRole("combobox", { name: "Catalog item *" }), /^Widget/);
    await expect(amountBeside(dialog, "Net")).toHaveText(net);
    await expect(amountBeside(dialog, "Total tax")).toHaveText(tax);
    await expect(amountBeside(dialog, "Line total")).toHaveText(total);
    await dialog.getByRole("button", { name: "Add Sale" }).click();
    await expect(dialog).toBeHidden();
  }

  const sales = (await rpc("customerSales.listCustomerSales", {})).body as Array<Record<string, unknown>>;
  expect(sales.map(({ customerName, amount, netAmount, taxAmount }) => ({ customerName, amount, netAmount, taxAmount }))).toEqual(
    expect.arrayContaining([
      { customerName: "Retail buyer", amount: 10, netAmount: 8.06, taxAmount: 1.94 },
      { customerName: "Wholesale buyer", amount: 12.4, netAmount: 10, taxAmount: 2.4 },
    ]),
  );
});
