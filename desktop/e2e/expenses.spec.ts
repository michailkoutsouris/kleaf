// Expenses and recurring expenses in the desktop window, on the business file
// (ticket "Expenses and recurring expenses on SQLite").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, mutate, workspace } from "./app";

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

/** One RPC from the window, as the app makes it. */
const rpc = (name: string, args: Record<string, unknown> = {}) => mutate(page, name, args);

type Recurring = { id: string; name: string; nextDueDate: string };
type Expense = { id: string; name: string; amount: number; date: string };

test("the owner lists, creates and edits expenses, sees the due recurring expense and posts it with one click", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Expenses Test.kleaf"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await rpc("locations.upsertLocation", { name: "Shop", type: "store" });
  await rpc("inventory.upsertInventorySupplier", { name: "Utility Co" });
  const { timeZone } = (await rpc("settings.getSettings")) as { timeZone: string };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  await rpc("recurringExpenses.upsertRecurringExpense", { name: "Office rent", amount: 800, cadence: "monthly", nextDueDate: today });
  await rpc("recurringExpenses.upsertRecurringExpense", { name: "Insurance", amount: 300, cadence: "yearly", nextDueDate: "2099-01-01" });

  await goTo(page, "/operations/suppliers-orders?tab=expenses");
  const tab = page.getByRole("tabpanel", { name: "Expenses" });
  // The recurring expenses' table, then the expense ledger.
  const recurringTable = tab.getByRole("table").first();
  const ledger = tab.getByRole("table").last();

  // Create an expense.
  await page.getByRole("button", { name: "Add Bill" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add Bill" });
  // A form that fits does not scroll, even with its primary button focused: the
  // scroll body leaves room for focus rings and hit areas at its edges.
  await dialog.getByRole("button", { name: "Add Bill" }).focus();
  const body = dialog.locator(".overflow-y-auto").first();
  expect(await body.evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth, el.scrollTop])).toEqual([0, 0, 0]);
  await dialog.getByLabel("Name").fill("Electricity, October");
  await dialog.getByRole("combobox", { name: /Supplier/ }).click();
  await page.getByRole("option", { name: "Utility Co", exact: true }).click();
  await dialog.getByLabel(/Amount/).fill("120.40");
  await dialog.getByRole("button", { name: "Add Bill" }).click();
  await expect(dialog).toBeHidden();
  const electricity = ledger.getByRole("row").filter({ hasText: "Electricity, October" });
  await expect(electricity).toContainText("Utility Co");
  await expect(electricity).toContainText(/120[.,]40/);

  // Edit its title and amount.
  await electricity.getByRole("button", { name: "Edit Bill" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Bill" });
  await edit.getByLabel("Name").fill("Electricity, October (corrected)");
  await edit.getByLabel(/Amount/).fill("131.75");
  await edit.getByRole("button", { name: "Update Bill" }).click();
  await expect(edit).toBeHidden();
  await expect(ledger.getByRole("row").filter({ hasText: "Electricity, October (corrected)" })).toContainText(/131[.,]75/);

  // The recurring expenses open on the due one, which says so; the other is not due.
  const rent = recurringTable.getByRole("row").filter({ hasText: "Office rent" });
  await expect(rent).toContainText("Due now");
  await expect(recurringTable.getByRole("row").filter({ hasText: "Insurance" })).not.toContainText("Due now");

  // One click posts it: its expense is in the ledger and the next due date moved on.
  await rent.getByRole("button", { name: "Create bill" }).click();
  await expect(page.getByText("An expense bill was created and the next due date advanced.").first()).toBeVisible();
  await expect(rent).not.toContainText("Due now");
  await expect(ledger.getByRole("row").filter({ hasText: "Office rent" })).toContainText(/800[.,]00/);

  const recurring = (await rpc("recurringExpenses.listRecurringExpenses")) as Recurring[];
  expect(recurring.find((r) => r.name === "Office rent")!.nextDueDate > today).toBe(true);
  const { bills } = (await rpc("pageData.getExpensesPageData")) as { bills: Expense[] };
  expect(bills.map(({ name, amount, date }) => ({ name, amount, date })).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: "Electricity, October (corrected)", amount: 131.75, date: today },
    { name: "Office rent", amount: 800, date: today },
  ]);
  expect(failures).toEqual([]);
});
