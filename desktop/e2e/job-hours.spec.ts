// The hours staff worked on repair orders: recorded from an order's own menu and on their tab,
// against what the order bills, on an invoiced order too, and gone and back with their order.
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { createBusinessFile, goTo, holdToConfirm, ISSUER_PROFILE, launch, mutate, pickOption, rowAction, rpc, tableRow, watchApiFailures, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication;
let page: Page;
test.beforeEach(async () => void (space = await workspace()));
test.afterEach(async () => {
  await app?.close();
  await space.cleanup();
});

test("the owner records who worked on a job and for how long, compares it with what is billed, and undoes a deleted order with its hours", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Job Hours Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "businessProfile.saveBusinessProfile", ISSUER_PROFILE);
  await mutate(page, "locations.upsertLocation", { name: "Garage", type: "garage" });
  const staff = (firstName: string, lastName: string) => mutate(page, "personnel.upsertPersonnel", { firstName, lastName, employmentType: "full_time", employmentStatus: "active" });
  const nikos = await staff("Nikos", "Mastoras");
  await staff("Maria", "Papadaki");
  const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Eleni Vlachou", country: "GRC" });
  const job = async (model: string, licensePlate: string) => {
    const vehicle = await mutate(page, "vehicles.upsertVehicle", { ownership: "customer", customerId: customer.publicId, make: "Toyota", model, licensePlate });
    return mutate(page, "repairOrders.upsertRepairOrder", {
      vehicleId: vehicle.publicId, technicianId: nikos.publicId, status: "in_progress", items: [{ lineType: "labor", description: "Brakes", quantity: 2, unitPrice: 50 }],
    });
  };
  const brakes = await job("Corolla", "ABX-1234");
  const clutch = await job("Yaris", "KLM-5678");
  await mutate(page, "invoices.createRepairOrderInvoice", { id: clutch.publicId, expectedVersion: clutch.version, paymentMethod: "cash" });

  // From the order's row: its technician and today are filled in.
  await goTo(page, "/operations/vehicles?tab=repair-orders");
  await rowAction(page, tableRow(page, "ABX-1234"), "Job hours");
  const hours = page.getByRole("dialog", { name: "Job hours" });
  await expect(hours.getByText("No hours recorded on this order yet")).toBeVisible();
  await hours.getByRole("spinbutton", { name: /^Hours/ }).fill("1.5");
  await hours.getByRole("button", { name: "Record hours" }).click();
  await expect(tableRow(hours, "Nikos Mastoras")).toContainText("1.5h");
  await expect(hours.getByRole("spinbutton", { name: /^Hours/ })).toHaveValue("");
  await pickOption(page, hours, "Nikos Mastoras", "Maria Papadaki");
  await hours.getByRole("spinbutton", { name: /^Hours/ }).fill("1");
  await hours.getByLabel("Notes").fill("Front axle");
  await hours.getByRole("button", { name: "Record hours" }).click();
  await expect(tableRow(hours, "Maria Papadaki")).toContainText("Front axle");
  await expect(hours.locator("dl")).toHaveText(/Worked hours2\.5hBilled hours2h/);
  await hours.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(hours).toBeHidden();

  // On their own tab: the other order, though it is invoiced, picked by its vehicle.
  await page.getByRole("tab", { name: /^Job hours/ }).click();
  const panel = page.getByRole("tabpanel", { name: "Job hours" });
  await expect(panel.getByText(/^Total/)).toHaveText(/2\.5h/);
  await page.getByRole("button", { name: "Record hours" }).first().click();
  const record = page.getByRole("dialog", { name: "Record hours" });
  await pickOption(page, record, "Pick a repair order", /Toyota Yaris/);
  await expect(record.getByRole("combobox", { name: /^Person/ })).toHaveText(/Nikos Mastoras/);
  await record.getByLabel(/^Hours/).fill("3");
  await record.getByRole("button", { name: "Record hours" }).click();
  await expect(record).toBeHidden();
  await expect(tableRow(panel, "KLM-5678")).toContainText("3h");
  await expect(panel.getByText(/^Total/)).toHaveText(/5\.5h/);
  // One person's, summed by themselves.
  await panel.getByRole("toolbar").getByRole("button", { name: /Person/ }).click();
  await page.getByRole("option", { name: "Maria Papadaki" }).click();
  await page.keyboard.press("Escape");
  await expect(panel.getByText(/^Total/)).toHaveText(/: ?1h/);

  // The open order is deleted from its menu with its hours, and History brings both back.
  await page.getByRole("tab", { name: /^Repair orders/ }).click();
  await rowAction(page, tableRow(page, "ABX-1234"), "Delete repair order");
  await holdToConfirm(page.getByRole("alertdialog", { name: "Delete repair order" }).getByRole("button", { name: /Hold/ }));
  await expect(tableRow(page, "ABX-1234")).toHaveCount(0);
  expect((await rpc(page, "repairOrders.listJobHours")).map((entry) => entry.repairOrderId)).toEqual([clutch.publicId]);
  const { entries } = await rpc(page, "activity.list");
  expect(entries[0]).toMatchObject({ entityType: "repair_order", action: "delete" });
  await mutate(page, "activity.reverse", { id: entries[0]!.id });
  expect(await rpc(page, "repairOrders.listJobHours", { repairOrderId: brakes.publicId })).toHaveLength(2);
  expect(failures).toEqual([]);
});
