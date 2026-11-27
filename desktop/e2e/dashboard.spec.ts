// The dashboard on the business file (ticket "Dashboard and Needs attention on
// SQLite; email digests removed"): its page data and Needs attention load from
// the business file, each item opens its record, and the desktop shell shows
// one OS notification per app start, after the first unlock, when something
// needs attention. With KORVIN_APP set this runs on the packaged test build.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { clickMenu, createBusinessFile, goTo, launch, unlock, workspace } from "./app";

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
const rpc = (name: string, args: Record<string, unknown> = {}) =>
  page.evaluate(
    async ([name, args]) => {
      const response = await fetch(`/api/rpc/${name}`, {
        method: "POST",
        body: JSON.stringify({ ...args, clientMutationId: crypto.randomUUID() }),
      });
      if (!response.ok) throw new Error(`${name}: ${response.status} ${await response.text()}`);
      return response.json();
    },
    [name, args] as const,
  );

/** The business date `days` from today, in the business file's time zone. */
async function businessDay(days: number) {
  const { timeZone } = (await rpc("settings.getSettings")) as { timeZone: string };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Seeds one record per Needs attention category, and a register closure today. */
async function seedAttention() {
  const [today, tomorrow, overdue, soon] = await Promise.all([businessDay(0), businessDay(1), businessDay(-45), businessDay(10)]);
  await rpc("locations.upsertLocation", { name: "Shop", type: "store" });
  await rpc("inventory.upsertInventoryItem", { sku: "BP", name: "Brake pads", currentStock: 2, minimumStock: 5 });
  const oil = await rpc("inventory.upsertInventoryItem", { sku: "OIL", name: "Engine oil", currentStock: 0, trackingMode: "lot" });
  await rpc("inventory.createStockMovement", {
    itemId: oil.id,
    movementType: "in",
    quantity: 4,
    lots: [{ lotNumber: "L-SOON", quantity: 4, expiryDate: soon }],
  });
  const customer = await rpc("customers.upsertCustomer", { customerType: "individual", fullName: "Jane Owing", country: "GRC" });
  const work = await rpc("catalog.upsertCatalogItem", { customName: "Work", defaultPrice: 100, itemType: "service", manualTemplate: { templateName: "Work" } });
  await rpc("customerSales.upsertCustomerSale", {
    customerId: customer.publicId,
    date: overdue,
    paymentMethod: "transfer",
    paymentStatus: "unpaid",
    items: [{ catalogItemId: work.id, quantity: 1, unitPrice: 100 }],
  });
  const supplier = await rpc("inventory.upsertInventorySupplier", { name: "Power Co" });
  const bill = await rpc("purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, items: [], subtotal: 120, notes: "Electricity" });
  await rpc("recurringExpenses.upsertRecurringExpense", { name: "Office rent", amount: 800, cadence: "monthly", nextDueDate: today });
  await rpc("serviceAppointments.upsertServiceAppointment", {
    customerName: "Maria Visit",
    scheduledStart: `${tomorrow}T10:00`,
    scheduledEnd: `${tomorrow}T11:00`,
    status: "scheduled",
    appointmentType: "service",
  });
  await rpc("crm.upsertLead", { title: "Fleet contract", nextFollowUpAt: today });
  await rpc("registerClosures.upsertRegisterClosure", { date: today, openingCash: 100, cashSales: 20, cardSales: 0, totalSales: 20, closingCash: 120 });
  return { bill };
}

/** Records the OS notifications the main process shows from now on, instead of showing them. */
async function recordNotifications(electronApp: ElectronApplication) {
  await electronApp.evaluate(({ Notification }) => {
    const shown: Array<{ title: string; body: string }> = [];
    (globalThis as { notices?: typeof shown }).notices = shown;
    Notification.prototype.show = function (this: Electron.Notification) {
      shown.push({ title: this.title, body: this.body });
    };
  });
  return () => electronApp.evaluate(() => (globalThis as { notices?: unknown[] }).notices);
}

test("the dashboard loads from the business file, and Needs attention lists the seeded records and opens each lot and lead", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Dashboard Test.korvin"));
  const failures: string[] = [];
  page.on("response", (response) => {
    if (/\/api\/rpc\/(pageData\.getDashboardPageData|reminders\.listReminders)$/.test(response.url()) && !response.ok()) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  const { bill } = await seedAttention();

  await goTo(page, "/dashboard");
  // The heading carries the count badge once the reminders load: match its start.
  await expect(page.getByRole("heading", { name: /^Needs attention/ })).toBeVisible();
  const card = page.getByRole("list").filter({ has: page.getByRole("button", { name: /Brake pads/ }) });
  for (const title of ["Brake pads", "Engine oil", "Jane Owing", bill.id, "Office rent", "Maria Visit", "Fleet contract"]) {
    await expect(card.getByRole("button", { name: new RegExp(title) })).toBeVisible();
  }
  await expect(card.getByRole("button", { name: /Engine oil/ })).toContainText("Expiring lot · L-SOON (4)");
  await expect(card.getByRole("button", { name: /Fleet contract/ })).toContainText("Follow-up due");
  // Today's register closure is today's sales.
  await expect(page.getByText("Today's Sales").locator("xpath=../..")).toContainText(/20[.,]00/);

  await card.getByRole("button", { name: /Engine oil/ }).click();
  await expect(page).toHaveURL(/\/operations\/inventory/);
  await expect(page.getByRole("dialog", { name: "Lot register" })).toContainText("L-SOON");
  await page.keyboard.press("Escape");

  await goTo(page, "/dashboard");
  await card.getByRole("button", { name: /Fleet contract/ }).click();
  await expect(page).toHaveURL(/\/operations\/crm/);
  await expect(page.getByRole("dialog", { name: "Edit lead" })).toBeVisible();
  expect(failures).toEqual([]);
});

test("one OS notification per app start, after the first unlock, and only when something needs attention", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Notice Test.korvin"));
  // Creating the business file is not an unlock: nothing is shown yet.
  await rpc("locations.upsertLocation", { name: "Shop", type: "store" });
  await rpc("inventory.upsertInventoryItem", { sku: "BP", name: "Brake pads", currentStock: 2, minimumStock: 5 });
  await rpc("inventory.upsertInventoryItem", { sku: "FL", name: "Oil filter", currentStock: 0, minimumStock: 1 });
  await app.close();

  ({ app, page } = await launch(space.userData));
  const notices = await recordNotifications(app);
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
  await expect.poll(notices).toEqual([{ title: "LM Korvin", body: "2 items need attention" }]);

  // Locking and unlocking in the same run shows nothing more.
  await clickMenu(app, "lock");
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
  await page.waitForLoadState("networkidle");
  expect(await notices()).toHaveLength(1);
});

test("no OS notification when nothing needs attention", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Quiet Test.korvin"));
  await app.close();

  ({ app, page } = await launch(space.userData));
  const notices = await recordNotifications(app);
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
  await expect(page.getByText("No sales or bills have been recorded yet.", { exact: false })).toBeVisible();
  // The notice is read after the unlock answers; give it the time the case above needs.
  await page.waitForTimeout(2_000);
  expect(await notices()).toEqual([]);
});
