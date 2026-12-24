// Rental agreements and vehicle sales listings in the desktop window, on the
// business file: the owner rents out a fleet car and invoices its return, lists, edits, sells and
// invoices a dealer-stock car, deletes a listing, and History has each change
// from the desktop app and undoes the deletion.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, holdToConfirm, ISSUER_PROFILE, launch, moveStatus, mutate, pickOption, rpc, watchApiFailures, workspace } from "./app";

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

/** The number input in the dialog's field labelled `label`. */
const numberField = (dialog: ReturnType<Page["getByRole"]>, label: string) =>
  dialog.getByRole("group").filter({ hasText: label }).getByRole("spinbutton").first();

test("the owner rents out and sells vehicles, invoices both, and undoes a listing's deletion from History", async () => {
  test.setTimeout(180_000);
  let page: Page;
  ({ app, page } = await launch(space.userData));
  // Greece: a new rental opens its check-in entry on its own.
  await createBusinessFile(app, page, join(space.dir, "Rentals Test.kleaf"));
  const failures = watchApiFailures(page);
  await mutate(page, "businessProfile.saveBusinessProfile", ISSUER_PROFILE);
  await mutate(page, "locations.upsertLocation", { name: "Lot", type: "site" });
  const customer = await mutate(page, "customers.upsertCustomer", { customerType: "business", fullName: "Acme Ltd", companyName: "Acme Ltd", country: "GRC" });
  const fleet = await mutate(page, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", licensePlate: "KHO-5678" });
  const stock = await mutate(page, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4", year: 2021 });
  await mutate(page, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Skoda", model: "Octavia" });

  // A three-day rental of the Fiat, through its dialog.
  await goTo(page, "/operations/vehicles?tab=rentals");
  await page.getByRole("button", { name: "Add rental" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add rental" });
  await pickOption(page, dialog, "Pick a vehicle", /Fiat 500/);
  await pickOption(page, dialog, "Pick a customer", /Acme Ltd/);
  await numberField(dialog, "Daily rate").fill("40");
  await dialog.getByRole("button", { name: "Add rental" }).click();
  await expect(dialog).toBeHidden();
  const [rental] = await rpc(page, "rentalAgreements.listRentalAgreements");
  expect(rental).toMatchObject({ vehicleId: fleet.id, customerId: customer.publicId, dailyRate: 40, totalAmount: 120, agreementStatus: "reserved" });
  // Check-in opens only once the rental becomes active, not while reserved.
  expect(await rpc(page, "checkInLog.listEntries")).toEqual([]);

  // A second rental of it on the same days: the dialog says who has it, before anything is saved.
  await page.getByRole("button", { name: "Add rental" }).first().click();
  dialog = page.getByRole("dialog", { name: "Add rental" });
  await pickOption(page, dialog, "Pick a vehicle", /Fiat 500/);
  await expect(dialog.getByText(/^This vehicle is rented out at that time: Acme Ltd \(/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // Picked up, then returned and invoiced: the rental opens check-in when active, closes and checks out on return.
  const rentalRow = page.getByRole("row").filter({ hasText: "KHO-5678" });
  await moveStatus(page, rentalRow, "Active");
  await expect.poll(async () => (await rpc(page, "rentalAgreements.getRentalAgreement", { id: rental.id }))?.agreementStatus).toBe("active");
  expect(await rpc(page, "checkInLog.listEntries")).toMatchObject([{ vehiclePlate: "KHO-5678", relatedId: rental.id, checkedOutAt: null }]);
  await rentalRow.getByRole("button", { name: "Close rental" }).click();
  dialog = page.getByRole("dialog", { name: "Close rental" });
  await numberField(dialog, "Return mileage").fill("12345");
  // Back on the day it left: one day is charged, not the three it was booked for.
  await expect(dialog.getByText(/^Leave empty to charge the days until the return at the daily rate: €40/)).toBeVisible();
  await holdToConfirm(dialog.getByRole("button", { name: "Hold to issue" }));
  await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();
  await page.getByRole("dialog", { name: "Invoice created" }).getByRole("button", { name: "Close", exact: true }).click();
  expect(await rpc(page, "rentalAgreements.getRentalAgreement", { id: rental.id })).toMatchObject({ agreementStatus: "completed", paymentStatus: "paid", totalAmount: 40 });
  expect((await rpc(page, "vehicles.getVehicle", { id: fleet.id }))?.mileage).toBe(12345);
  expect((await rpc(page, "checkInLog.listEntries"))[0].checkedOutAt).toEqual(expect.any(Number));

  // The Audi listed, its asking price edited, then sold and invoiced.
  await page.getByRole("tab", { name: "Sales listings" }).click();
  await page.getByRole("button", { name: "Add listing" }).first().click();
  dialog = page.getByRole("dialog", { name: "Add listing" });
  await pickOption(page, dialog, "Pick a vehicle", /Audi A4/);
  await numberField(dialog, "Asking price").fill("15000");
  await dialog.getByRole("button", { name: "Add listing" }).click();
  await expect(dialog).toBeHidden();
  const listingRow = page.getByRole("row").filter({ hasText: "Audi A4" });
  await listingRow.getByRole("button", { name: "Edit listing" }).click();
  dialog = page.getByRole("dialog", { name: "Edit listing" });
  await numberField(dialog, "Asking price").fill("14500");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  const [listing] = await rpc(page, "vehicleSalesListings.listVehicleSalesListings");
  expect(listing).toMatchObject({ vehicleId: stock.id, askingPrice: 14500, listingStatus: "draft" });

  await listingRow.getByRole("button", { name: "Mark as sold" }).click();
  dialog = page.getByRole("dialog", { name: "Mark as sold" });
  await pickOption(page, dialog, "Pick a customer", /Acme Ltd/);
  await numberField(dialog, "Sold price").fill("14000");
  await holdToConfirm(dialog.getByRole("button", { name: "Hold to issue" }));
  await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();
  await page.getByRole("dialog", { name: "Invoice created" }).getByRole("button", { name: "Close", exact: true }).click();
  expect(await rpc(page, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id })).toMatchObject({ listingStatus: "sold", soldPrice: 14000, soldToCustomerId: customer.publicId });
  expect(await rpc(page, "vehicles.getVehicle", { id: stock.id })).toMatchObject({ ownership: "customer", customerId: customer.publicId });
  const invoices = await rpc(page, "invoices.listInvoices");
  expect(invoices.map((invoice: { sourceType: string; sourceId: string; documentKind: string }) => [invoice.sourceType, invoice.sourceId, invoice.documentKind]).sort()).toEqual([
    ["vehicle_rental", rental.id, "invoice"],
    ["vehicle_sale_listing", listing.id, "invoice"],
  ]);
  expect((await rpc(page, "customerSales.listCustomerSales")).map((sale: { amount: number }) => sale.amount).sort((a: number, b: number) => a - b)).toEqual([40, 14000]);

  // A listing for the Skoda, deleted from its row.
  await page.getByRole("button", { name: "Add listing" }).first().click();
  dialog = page.getByRole("dialog", { name: "Add listing" });
  await pickOption(page, dialog, "Pick a vehicle", /Skoda Octavia/);
  await dialog.getByRole("button", { name: "Add listing" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("row").filter({ hasText: "Skoda Octavia" }).getByRole("button", { name: "Delete listing" }).click();
  await holdToConfirm(page.getByRole("alertdialog").getByRole("button", { name: "Hold to delete" }));
  await expect(page.getByRole("row").filter({ hasText: "Skoda Octavia" })).toHaveCount(0);

  // History has every change from the desktop app; undoing the deletion brings the listing back.
  const history = (await rpc(page, "activity.list")).entries as Array<{ entityType: string; entityId: string; action: string; changeSource: string }>;
  const changes = (publicId: string) => history.filter((entry) => entry.entityId === publicId).map((entry) => `${entry.action} ${entry.changeSource}`);
  expect(changes(rental.id)).toEqual(["update desktop", "update desktop", "create desktop"]);
  expect(changes(listing.id)).toEqual(["update desktop", "update desktop", "create desktop"]);
  await goTo(page, "/operations/history");
  await expect(page.getByText("Created · Rental", { exact: true })).toBeVisible();
  await page
    .locator("div")
    .filter({ has: page.getByText("Deleted · Vehicle listing", { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Reverse" }) })
    .last()
    .getByRole("button", { name: "Reverse" })
    .click();
  const reverse = page.getByRole("alertdialog", { name: "Reverse action?" });
  await holdToConfirm(reverse.getByRole("button", { name: "Hold to reverse" }));
  await expect(reverse).toBeHidden();
  expect((await rpc(page, "vehicleSalesListings.listVehicleSalesListings")).map((row: { listingStatus: string }) => row.listingStatus).sort()).toEqual(["draft", "sold"]);
  expect(failures).toEqual([]);
});
