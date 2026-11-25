// Register closures in the desktop window, on the business file (ticket
// "Register closures on SQLite"): the owner closes the register against the
// day's recorded sales, edits and deletes the closure, and History has each.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, rpc, workspace } from "./app";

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

/** An amount as the window shows it, in whatever currency format: `-10.00` matches "-€10.00". */
const shown = (amount: string) => new RegExp(`^${amount.startsWith("-") ? "-" : ""}\\D*${amount.replace(/^-/, "").replace(".", "\\.")}$`);

test("the owner closes the register against the day's sales, edits the closure, deletes it and undoes the deletion from History", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Closures Test.korvin"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  const mutate = (name: string, args: Record<string, unknown>) => rpc(page, name, { clientMutationId: crypto.randomUUID(), ...args });

  // Today's sales, in the business time zone: 30 in cash and 50 by card.
  const { timeZone } = await rpc(page, "settings.getSettings");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  const store = await mutate("locations.upsertLocation", { name: "Main Store", type: "store" });
  const consulting = await mutate("catalog.upsertCatalogItem", {
    customName: "Consulting",
    defaultPrice: 1,
    itemType: "service",
    manualTemplate: { templateName: "Consulting" },
  });
  for (const [unitPrice, paymentMethod] of [
    [30, "cash"],
    [50, "card"],
  ]) {
    await mutate("customerSales.upsertCustomerSale", { date: today, paymentMethod, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice }] });
  }

  // The dialog reconciles live against the day's sales while the owner types.
  await goTo(page, "/operations/register-closure");
  await page.getByRole("button", { name: "Add Closure" }).click();
  let dialog = page.getByRole("dialog", { name: "New Register Closure" });
  await expect(dialog.getByRole("combobox", { name: /Location/ })).toHaveText(/^Main Store/);
  await dialog.getByLabel(/^Cash Sales/).fill("30");
  await dialog.getByLabel(/^Card\/Bank Sales/).fill("40");
  await dialog.getByLabel(/^Closing Cash/).fill("130");
  // Card and total are 10 short of the day's 50 card and 80 total; the drawer (100 opening + 30) balances.
  await expect(dialog.getByText(shown("-10.00"))).toHaveCount(2);
  await expect(dialog.getByText("Saving will record 2 reconciliation warning(s)")).toBeVisible();
  await dialog.getByLabel(/^Card\/Bank Sales/).fill("50");
  await expect(dialog.getByText(/reconciliation warning/)).toHaveCount(0);
  await expect(dialog.getByText("Balanced")).toBeVisible();
  await dialog.getByRole("button", { name: "Add Register Closure" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Edit Closure" }) });
  await expect(row).toHaveCount(1);
  await expect(row.getByText("Reconciled")).toBeVisible();
  let [closure] = (await rpc(page, "registerClosures.listRegisterClosures")).items;
  expect(closure).toMatchObject({ date: today, locationId: store.publicId, openingCash: 100, cashSales: 30, cardSales: 50, totalSales: 80, closingCash: 130 });

  // A recount: 5 short in the drawer, with the note the difference needs.
  await row.getByRole("button", { name: "Edit Closure" }).click();
  dialog = page.getByRole("dialog", { name: "Edit Register Closure" });
  await dialog.getByLabel(/^Closing Cash/).fill("125");
  await expect(dialog.getByText("Short")).toBeVisible();
  await dialog.getByLabel("Notes").fill("Five short at the recount");
  await dialog.getByRole("button", { name: "Update Register Closure" }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByText("Reconciled")).toHaveCount(0);
  [closure] = (await rpc(page, "registerClosures.listRegisterClosures")).items;
  expect(closure).toMatchObject({ closingCash: 125, notes: "Five short at the recount", warnings: [expect.objectContaining({ type: "cash_total_mismatch", variance: -5 })] });

  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
  // The day's sales are back on the list as a day to close.
  expect(await rpc(page, "registerClosures.listRegisterClosures")).toEqual({
    items: [],
    suggestions: [{ date: today, cashSales: 30, cardSales: 50, totalSales: 80 }],
  });

  const history = (await rpc(page, "activity.list")).entries.filter((e: { entityType: string }) => e.entityType === "register_closure");
  expect(history.map((e: { action: string; changeSource: string; reversible: boolean }) => [e.action, e.changeSource, e.reversible])).toEqual([
    ["delete", "desktop", true],
    ["update", "desktop", true],
    ["create", "desktop", true],
  ]);

  // History shows each change from the desktop app; undoing the deletion brings the closure back as edited.
  await goTo(page, "/operations/history");
  await expect(page.getByText("Created · Register closure", { exact: true })).toBeVisible();
  await expect(page.getByText("Updated · Register closure", { exact: true })).toBeVisible();
  await expect(page.getByText("Desktop app").first()).toBeVisible();
  await page
    .locator("div")
    .filter({ has: page.getByText("Deleted · Register closure", { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Reverse" }) })
    .last()
    .getByRole("button", { name: "Reverse" })
    .click();
  const reverse = page.getByRole("dialog", { name: "Reverse action?" });
  await reverse.getByRole("button", { name: "Reverse" }).click();
  await expect(reverse).toBeHidden();
  expect((await rpc(page, "registerClosures.listRegisterClosures")).items).toEqual([
    expect.objectContaining({ id: closure.id, closingCash: 125, notes: "Five short at the recount" }),
  ]);
  expect(failures).toEqual([]);
});
