// Rental agreements and vehicle sales listings in the desktop window, on the
// business file (ticket "Rentals and vehicle sales listings on SQLite"): the
// owner rents out a fleet car and invoices its return, lists, edits, sells and
// invoices a dealer-stock car, deletes a listing, and History has each change
// from the desktop app and undoes the deletion.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, mutate, rpc, workspace } from "./app";

/** A business profile complete enough to issue business documents under the Greek preset (a fabricated, checksum-valid tax ID). */
const PROFILE = { companyName: "Korvin Motors", taxId: "094014201", street: "Ermou", streetNumber: "1", city: "Athens", postalCode: "10563" };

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

/** The number input in the dialog's field labelled `label`. */
const numberField = (dialog: ReturnType<Page["getByRole"]>, label: string) =>
  dialog.getByRole("group").filter({ hasText: label }).getByRole("spinbutton").first();

test("the owner rents out and sells vehicles, invoices both, and undoes a listing's deletion from History", async () => {
  test.setTimeout(180_000);
  let page: Page;
  ({ app, page } = await launch(space.userData));
  // Greece: a new rental opens its check-in entry on its own.
  await createBusinessFile(app, page, join(space.dir, "Rentals Test.korvin"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  await mutate(page, "businessProfile.saveBusinessProfile", PROFILE);
  await mutate(page, "locations.upsertLocation", { name: "Lot", type: "site" });
  const customer = await mutate(page, "customers.upsertCustomer", { customerType: "business", fullName: "Acme Ltd", companyName: "Acme Ltd", country: "GRC" });
  const fleet = await mutate(page, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", licensePlate: "KHO-5678" });
  const stock = await mutate(page, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4", year: 2021 });
  await mutate(page, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Skoda", model: "Octavia" });

  // A three-day rental of the Fiat, through its dialog.
  await goTo(page, "/operations/vehicles?tab=rentals");
  await page.getByRole("button", { name: "Add Rental" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add Rental" });
  await pick(page, dialog, "Pick a vehicle", /Fiat 500/);
  await pick(page, dialog, "Pick a customer", /Acme Ltd/);
  await numberField(dialog, "Daily Rate").fill("40");
  await dialog.getByRole("button", { name: "Add Rental" }).click();
  await expect(dialog).toBeHidden();
  let [rental] = await rpc(page, "rentalAgreements.listRentalAgreements");
  expect(rental).toMatchObject({ vehicleId: fleet.id, customerPublicId: customer.publicId, dailyRate: 40, totalAmount: 120, agreementStatus: "reserved" });
  expect(await rpc(page, "checkInLog.listEntries")).toMatchObject([{ vehiclePlate: "KHO-5678", relatedPublicId: rental.id, checkedOutAt: null }]);

  // Picked up, then returned and invoiced: the rental closes and the car is checked out.
  const rentalRow = page.getByRole("row").filter({ hasText: "KHO-5678" });
  await moveTo(page, rentalRow, "Active");
  await expect.poll(async () => (await rpc(page, "rentalAgreements.getRentalAgreement", { id: rental.id })).agreementStatus).toBe("active");
  await rentalRow.getByRole("button", { name: "Send for invoicing" }).click();
  dialog = page.getByRole("dialog", { name: "Send for invoicing" });
  await numberField(dialog, "Return Mileage").fill("12345");
  await dialog.getByRole("button", { name: "Create Invoice" }).click();
  await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();
  await page.getByRole("dialog", { name: "Invoice created" }).getByRole("button", { name: "Close" }).first().click();
  rental = await rpc(page, "rentalAgreements.getRentalAgreement", { id: rental.id });
  expect(rental).toMatchObject({ agreementStatus: "completed", paymentStatus: "paid", totalAmount: 120 });
  expect((await rpc(page, "vehicles.getVehicle", { id: fleet.id })).mileage).toBe(12345);
  expect((await rpc(page, "checkInLog.listEntries"))[0].checkedOutAt).toEqual(expect.any(Number));

  // The Audi listed, its asking price edited, then sold and invoiced.
  // The toasts so far stay until dismissed and sit over the tab bar's right end.
  await page.getByRole("button", { name: /^Dismiss all/ }).click();
  await page.getByRole("tab", { name: "Sales Listings" }).click();
  await page.getByRole("button", { name: "Add Listing" }).first().click();
  dialog = page.getByRole("dialog", { name: "Add Listing" });
  await pick(page, dialog, "Pick a vehicle", /Audi A4/);
  await numberField(dialog, "Asking Price").fill("15000");
  await dialog.getByRole("button", { name: "Add Listing" }).click();
  await expect(dialog).toBeHidden();
  const listingRow = page.getByRole("row").filter({ hasText: "Audi A4" });
  await listingRow.getByRole("button", { name: "Edit" }).click();
  dialog = page.getByRole("dialog", { name: "Edit Listing" });
  await numberField(dialog, "Asking Price").fill("14500");
  await dialog.getByRole("button", { name: "Update Listing" }).click();
  await expect(dialog).toBeHidden();
  let [listing] = await rpc(page, "vehicleSalesListings.listVehicleSalesListings");
  expect(listing).toMatchObject({ vehicleId: stock.id, askingPrice: 14500, listingStatus: "draft" });

  await listingRow.getByRole("button", { name: "Send for invoicing" }).click();
  dialog = page.getByRole("dialog", { name: "Send for invoicing" });
  await pick(page, dialog, "Pick a customer", /Acme Ltd/);
  await numberField(dialog, "Sold Price").fill("14000");
  await dialog.getByRole("button", { name: "Create Invoice" }).click();
  await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();
  await page.getByRole("dialog", { name: "Invoice created" }).getByRole("button", { name: "Close" }).first().click();
  listing = await rpc(page, "vehicleSalesListings.getVehicleSalesListing", { id: listing.id });
  expect(listing).toMatchObject({ listingStatus: "sold", soldPrice: 14000, soldToCustomerPublicId: customer.publicId });
  expect(await rpc(page, "vehicles.getVehicle", { id: stock.id })).toMatchObject({ ownership: "customer", customerPublicId: customer.publicId });
  const invoices = await rpc(page, "invoices.listInvoices");
  expect(invoices.map((invoice: { sourceType: string; sourcePublicId: string; documentKind: string }) => [invoice.sourceType, invoice.sourcePublicId, invoice.documentKind]).sort()).toEqual([
    ["vehicle_rental", rental.id, "invoice"],
    ["vehicle_sale_listing", listing.id, "invoice"],
  ]);
  expect((await rpc(page, "customerSales.listCustomerSales")).map((sale: { amount: number }) => sale.amount).sort()).toEqual([120, 14000]);

  // A listing for the Skoda, deleted from its row.
  await page.getByRole("button", { name: "Add Listing" }).first().click();
  dialog = page.getByRole("dialog", { name: "Add Listing" });
  await pick(page, dialog, "Pick a vehicle", /Skoda Octavia/);
  await dialog.getByRole("button", { name: "Add Listing" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("row").filter({ hasText: "Skoda Octavia" }).getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Skoda Octavia" })).toHaveCount(0);

  // History has every change from the desktop app; undoing the deletion brings the listing back.
  const history = (await rpc(page, "activity.list")).entries as Array<{ entityType: string; entityPublicId: string; action: string; changeSource: string }>;
  const changes = (publicId: string) => history.filter((entry) => entry.entityPublicId === publicId).map((entry) => `${entry.action} ${entry.changeSource}`);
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
  const reverse = page.getByRole("dialog", { name: "Reverse action?" });
  await reverse.getByRole("button", { name: "Reverse" }).click();
  await expect(reverse).toBeHidden();
  expect((await rpc(page, "vehicleSalesListings.listVehicleSalesListings")).map((row: { listingStatus: string }) => row.listingStatus).sort()).toEqual(["draft", "sold"]);
  expect(failures).toEqual([]);
});
