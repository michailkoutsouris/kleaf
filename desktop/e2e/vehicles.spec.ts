// Vehicles, repair orders and the vehicle check-in log in the desktop window,
// on the business file (ticket "Vehicles, repair orders and the vehicle
// check-in log on SQLite"): the owner adds a vehicle, opens a repair order for
// it, completes and invoices it, keeps the check-in log, and History has each
// change from the desktop app.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, mutate, rpc, workspace } from "./app";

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

/** Moves the record in `row` to `status` through the row's status select. */
async function moveTo(page: Page, row: ReturnType<Page["getByRole"]>, status: string) {
  await row.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: status, exact: true }).click();
}

/** Picks `option` in the dialog's picker that shows `combobox` (its placeholder or current value). */
async function pick(page: Page, scope: ReturnType<Page["getByRole"]>, combobox: string, option: RegExp | string) {
  await scope.getByRole("combobox").filter({ hasText: combobox }).first().click();
  await page.getByRole("option", { name: option }).first().click();
}

test("the owner adds a vehicle, completes and invoices its repair order, and keeps the check-in log", async () => {
  test.setTimeout(180_000);
  let page: Page;
  ({ app, page } = await launch(space.userData));
  // Greece: a new repair order opens its check-in entry on its own.
  await createBusinessFile(app, page, join(space.dir, "Workshop Test.korvin"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await mutate(page, "businessProfile.saveBusinessProfile", PROFILE);
  await mutate(page, "locations.upsertLocation", { name: "Garage", type: "garage" });
  const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Nikos Papadopoulos", country: "GRC" });
  const part = await mutate(page, "inventory.upsertInventoryItem", { sku: "BRK", name: "Brake Pad", currentStock: 20, costPrice: 5, sellingPrice: 10 });
  await mutate(page, "catalog.upsertCatalogItem", { customName: "Brake service", defaultPrice: 50, itemType: "service", manualTemplate: { templateName: "Brake service" } });
  const stock = async () => (await rpc(page, "inventory.getInventoryItem", { id: part.id })).currentStock;

  // A customer's vehicle, through its dialog.
  await goTo(page, "/operations/vehicles");
  await page.getByRole("button", { name: "Add Vehicle" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add Vehicle" });
  await pick(page, dialog, "Pick a make", "Toyota");
  await pick(page, dialog, "Pick a model", "Corolla");
  await dialog.getByPlaceholder("ABC-1234").fill("ABX-1234");
  await pick(page, dialog, "Pick a customer", /Nikos Papadopoulos/);
  await dialog.getByRole("button", { name: "Add Vehicle" }).click();
  await expect(dialog).toBeHidden();
  const [vehicle] = await rpc(page, "vehicles.listVehicles");
  expect(vehicle).toMatchObject({ make: "Toyota", model: "Corolla", licensePlate: "ABX-1234", customerPublicId: customer.publicId });

  // Its repair order: the brake service and one pad.
  await page.getByRole("tab", { name: /^Repair Orders/ }).click();
  await page.getByRole("button", { name: "Add Repair Order" }).first().click();
  dialog = page.getByRole("dialog", { name: "Add Repair Order" });
  await pick(page, dialog, "Pick a vehicle", /Toyota Corolla/);
  await pick(page, dialog, "Pick a service", /Brake service/);
  await dialog.getByRole("button", { name: "Add Line" }).first().click();
  await dialog.getByRole("combobox").filter({ hasText: /^Labor$/ }).nth(1).click();
  await page.getByRole("option", { name: "Part", exact: true }).click();
  await pick(page, dialog, "Pick a part", /Brake Pad/);
  await dialog.getByRole("button", { name: "Add Repair Order" }).click();
  await expect(dialog).toBeHidden();
  let [order] = await rpc(page, "repairOrders.listRepairOrders");
  // The Greek preset's catalog prices include its 24% VAT: 50 + 10 is the total, and the subtotal is its net.
  expect(order).toMatchObject({ vehicleId: vehicle.id, customerPublicId: customer.publicId, subtotalAmount: 48.38, vatAmount: 11.62, totalAmount: 60 });
  expect(order.items.map((item: { lineType: string }) => item.lineType)).toEqual(["labor", "part"]);
  expect(await rpc(page, "checkInLog.listEntries")).toMatchObject([{ vehiclePlate: "ABX-1234", relatedPublicId: order.id, checkedOutAt: null }]);

  // Completing it takes the pad out of stock and checks the car out; invoicing takes nothing again.
  const orderRow = page.getByRole("row").filter({ hasText: "ABX-1234" });
  await moveTo(page, orderRow, "Completed");
  await expect.poll(stock).toBe(19);
  expect((await rpc(page, "checkInLog.listEntries"))[0].checkedOutAt).toEqual(expect.any(Number));
  await moveTo(page, orderRow, "Invoiced");
  dialog = page.getByRole("dialog", { name: "Send for invoicing" });
  await dialog.getByRole("button", { name: "Create Invoice" }).click();
  await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();
  await page.getByRole("dialog", { name: "Invoice created" }).getByRole("button", { name: "Close" }).first().click();
  [order] = await rpc(page, "repairOrders.listRepairOrders");
  expect(order.status).toBe("invoiced");
  expect(await rpc(page, "invoices.listInvoices")).toMatchObject([{ sourceType: "vehicle_repair_order", sourcePublicId: order.id }]);
  expect(await stock()).toBe(19);

  // The check-in log: the repair order's visit, then a walk-in checked in, out and deleted by hand.
  // The toasts so far stay until dismissed and sit over the tab bar's right end.
  await page.getByRole("button", { name: /^Dismiss all/ }).click();
  await page.getByRole("tab", { name: "Check-in log" }).click();
  await expect(page.getByRole("cell", { name: "ABX-1234" })).toBeVisible();
  const autoEntries = page.getByRole("switch", { name: "Open an entry for each new repair order" });
  await expect(autoEntries).toBeChecked();
  await autoEntries.click();
  await expect(autoEntries).not.toBeChecked();
  expect((await rpc(page, "settings.getSettings")).vehicleCheckInLog).toEqual({ autoEntries: false });

  await page.getByRole("button", { name: "Check in a vehicle" }).first().click();
  dialog = page.getByRole("dialog", { name: "Check in a vehicle" });
  await dialog.getByLabel(/Vehicle plate/).fill("wlk-0001");
  await dialog.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Wash", exact: true }).click();
  await dialog.getByRole("button", { name: "Check in a vehicle" }).click();
  await expect(dialog).toBeHidden();
  const walkIn = page.getByRole("row").filter({ hasText: "WLK-0001" });
  await expect(walkIn.getByText("On premises")).toBeVisible();
  await walkIn.getByRole("button", { name: "Check out" }).click();
  await expect(walkIn.getByText("On premises")).toHaveCount(0);
  await walkIn.getByRole("button", { name: "Delete entry" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(walkIn).toHaveCount(0);

  // History has every change from the desktop app; undoing the deletion brings the walk-in back.
  const history = (await rpc(page, "activity.list")).entries as Array<{ entityType: string; action: string; changeSource: string }>;
  const changes = (type: string) => history.filter((entry) => entry.entityType === type).map((entry) => `${entry.action} ${entry.changeSource}`);
  expect(changes("vehicle")).toEqual(["create desktop"]);
  expect(changes("repair_order")).toEqual(["update desktop", "update desktop", "create desktop"]);
  expect(changes("vehicle_check_in")).toEqual(["delete desktop", "update desktop", "create desktop"]);
  await goTo(page, "/operations/history");
  await expect(page.getByText("Created · Repair order", { exact: true })).toBeVisible();
  await expect(page.getByText("Created · Vehicle", { exact: true })).toBeVisible();
  await page
    .locator("div")
    .filter({ has: page.getByText("Deleted · Check-in entry", { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Reverse" }) })
    .last()
    .getByRole("button", { name: "Reverse" })
    .click();
  const reverse = page.getByRole("dialog", { name: "Reverse action?" });
  await reverse.getByRole("button", { name: "Reverse" }).click();
  await expect(reverse).toBeHidden();
  expect((await rpc(page, "checkInLog.listEntries")).map((entry: { vehiclePlate: string }) => entry.vehiclePlate)).toEqual(["WLK-0001", "ABX-1234"]);
  expect(failures).toEqual([]);
});
