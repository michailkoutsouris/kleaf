// Vehicles, repair orders and the vehicle check-in log in the desktop window,
// on the business file: the owner adds a vehicle, opens a repair order for
// it, prints its estimate and approves it, completes it, prints its job card
// and invoices it, keeps the check-in log, and History has each change from
// the desktop app.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, holdToConfirm, ISSUER_PROFILE, launch, mutate, pickOption, rpc, watchApiFailures, workspace } from "./app";

/** A business profile complete enough to issue business documents under the Greek preset (a fabricated, checksum-valid tax ID). */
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

test("the owner adds a vehicle, completes and invoices its repair order, and keeps the check-in log", async () => {
  test.setTimeout(180_000);
  let page: Page;
  ({ app, page } = await launch(space.userData));
  // Greece: a new repair order opens its check-in entry on its own.
  await createBusinessFile(app, page, join(space.dir, "Workshop Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "businessProfile.saveBusinessProfile", ISSUER_PROFILE);
  await mutate(page, "locations.upsertLocation", { name: "Garage", type: "garage" });
  const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Nikos Papadopoulos", country: "GRC" });
  const part = await mutate(page, "inventory.upsertInventoryItem", { sku: "BRK", name: "Brake Pad", currentStock: 20, costPrice: 5, sellingPrice: 10 });
  await mutate(page, "catalog.upsertCatalogItem", { customName: "Brake service", defaultPrice: 50, itemType: "service", manualTemplate: { templateName: "Brake service" } });
  const stock = async () => (await rpc(page, "inventory.getInventoryItem", { id: part.id }))?.currentStock;

  // A customer's vehicle, through its dialog.
  await goTo(page, "/operations/vehicles");
  await page.getByRole("button", { name: "Add vehicle" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add vehicle" });
  await pickOption(page, dialog, "Pick a make", "Toyota");
  await pickOption(page, dialog, "Pick a model", "Corolla");
  await dialog.getByPlaceholder("ABC-1234").fill("ABX-1234");
  await pickOption(page, dialog, "Pick a customer", /Nikos Papadopoulos/);
  await dialog.getByRole("button", { name: "Add vehicle" }).click();
  await expect(dialog).toBeHidden();
  const [vehicle] = await rpc(page, "vehicles.listVehicles");
  expect(vehicle).toMatchObject({ make: "Toyota", model: "Corolla", licensePlate: "ABX-1234", customerId: customer.publicId });

  // Its repair order: the brake service and one pad.
  await page.getByRole("tab", { name: /^Repair orders/ }).click();
  await page.getByRole("button", { name: "Add repair order" }).first().click();
  dialog = page.getByRole("dialog", { name: "Add repair order" });
  await pickOption(page, dialog, "Pick a vehicle", /Toyota Corolla/);
  await pickOption(page, dialog, "Pick a service", /Brake service/);
  await dialog.getByRole("button", { name: "Add line" }).first().click();
  await dialog.getByRole("combobox").filter({ hasText: /^Labor$/ }).nth(1).click();
  await page.getByRole("option", { name: "Part", exact: true }).click();
  await pickOption(page, dialog, "Pick a part", /Brake Pad/);
  await dialog.getByRole("button", { name: "Add repair order" }).click();
  await expect(dialog).toBeHidden();
  let [order] = await rpc(page, "repairOrders.listRepairOrders");
  // The Greek preset's catalog prices include its 24% VAT: 50 + 10 is the total, and the subtotal is its net.
  expect(order).toMatchObject({ vehicleId: vehicle.id, customerId: customer.publicId, subtotalAmount: 48.38, vatAmount: 11.62, totalAmount: 60 });
  expect(order.items.map((item: { lineType: string }) => item.lineType)).toEqual(["labor", "part"]);
  expect(await rpc(page, "checkInLog.listEntries")).toMatchObject([{ vehiclePlate: "ABX-1234", relatedId: order.id, checkedOutAt: null }]);

  // Its estimate on paper, in the business's language; approving the order keeps the day and the total the customer accepted.
  const orderRow = page.getByRole("row").filter({ hasText: "ABX-1234" });
  await orderRow.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /^Print repair order/ }).click();
  dialog = page.getByRole("dialog", { name: "Print repair order" });
  await expect(dialog.getByRole("article", { name: `Εκτίμηση επισκευής ${order.id}` })).toContainText("Toyota Corolla");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await orderRow.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Approved" }).click();
  await expect.poll(async () => (await rpc(page, "repairOrders.listRepairOrders"))[0]).toMatchObject({ status: "approved", acceptedAt: order.openedAt, acceptedTotal: 60 });
  await orderRow.getByRole("button", { name: "Edit repair order" }).click();
  dialog = page.getByRole("dialog", { name: "Edit repair order" });
  await expect(dialog.getByText(/^Accepted on .* for €60\.00\.$/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  // Completing it takes the pad out of stock and checks the car out; invoicing takes nothing again.
  await orderRow.getByRole("button", { name: "Complete repair order" }).click();
  await expect.poll(stock).toBe(19);
  expect((await rpc(page, "checkInLog.listEntries"))[0].checkedOutAt).toEqual(expect.any(Number));
  // A finished order prints as the workshop's job card, with no price on it.
  await orderRow.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /^Print repair order/ }).click();
  const card = page.getByRole("dialog", { name: "Print repair order" }).getByRole("article", { name: `Κάρτα εργασίας ${order.id}` });
  await expect(card).toContainText("Brake Pad");
  await expect(card).not.toContainText("€");
  await page.getByRole("dialog", { name: "Print repair order" }).getByRole("button", { name: "Close", exact: true }).click();
  await orderRow.getByRole("button", { name: "Send for invoicing" }).click();
  dialog = page.getByRole("dialog", { name: "Send for invoicing" });
  await holdToConfirm(dialog.getByRole("button", { name: "Hold to issue" }));
  await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();
  await page.getByRole("dialog", { name: "Invoice created" }).getByRole("button", { name: "Close", exact: true }).click();
  [order] = await rpc(page, "repairOrders.listRepairOrders");
  expect(order.status).toBe("invoiced");
  expect(await rpc(page, "invoices.listInvoices")).toMatchObject([{ sourceType: "vehicle_repair_order", sourceId: order.id }]);
  expect(await stock()).toBe(19);

  // The check-in log: the repair order's visit, then a walk-in checked in, out and deleted by hand.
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
  await holdToConfirm(page.getByRole("alertdialog").getByRole("button", { name: "Hold to delete" }));
  await expect(walkIn).toHaveCount(0);

  // History has every change from the desktop app; undoing the deletion brings the walk-in back.
  const history = (await rpc(page, "activity.list")).entries as Array<{ entityType: string; action: string; changeSource: string }>;
  const changes = (type: string) => history.filter((entry) => entry.entityType === type).map((entry) => `${entry.action} ${entry.changeSource}`);
  expect(changes("vehicle")).toEqual(["create desktop"]);
  expect(changes("repair_order")).toEqual(["update desktop", "update desktop", "update desktop", "create desktop"]);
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
  const reverse = page.getByRole("alertdialog", { name: "Reverse action?" });
  await holdToConfirm(reverse.getByRole("button", { name: "Hold to reverse" }));
  await expect(reverse).toBeHidden();
  expect((await rpc(page, "checkInLog.listEntries")).map((entry: { vehiclePlate: string }) => entry.vehiclePlate)).toEqual(["WLK-0001", "ABX-1234"]);
  expect(failures).toEqual([]);
});
