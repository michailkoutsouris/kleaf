// Accommodation bookings in the desktop window, on the business file (ticket
// "Accommodation bookings with a per-stay tourist tax on SQLite"): the owner
// books a stay with the business country's tourist tax (Greece's climate
// resilience fee), edits and deletes it, and History has each, undoable.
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

/** Picks a day of the month the date picker opens on. */
async function pickDay(page: Page, trigger: string, day: string) {
  await page.getByRole("dialog").getByRole("button", { name: trigger }).first().click();
  await page.getByRole("grid").getByText(day, { exact: true }).click();
  await expect(page.getByRole("grid")).toBeHidden();
}

test("the owner books a stay with its climate resilience fee, edits it, deletes it and undoes the deletion from History", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Stays Test.korvin"));
  // A call to a module not on the business file yet answers 501; anything else failing is a fault.
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });

  await goTo(page, "/operations/accommodation");
  await expect(page.getByText("No bookings available")).toBeVisible();
  await page.getByRole("button", { name: "Add Booking" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add Booking" });
  await dialog.getByLabel(/^Guest Name/).fill("Ann Guest");
  await dialog.getByRole("tab", { name: "Reservation" }).click();
  await pickDay(page, "Pick a date", "10");
  await pickDay(page, "Pick a date", "14");
  await expect(dialog.getByLabel("Nights")).toHaveValue("4");
  await dialog.getByLabel("Total Paid by Guest").fill("400");
  // A Greek business file names the per-stay tax after its country's preset.
  await dialog.getByLabel("Climate resilience fee").fill("8");
  await dialog.getByRole("tab", { name: "Listing" }).click();
  await dialog.getByLabel("Listing Name").fill("Sea View");
  await dialog.getByRole("button", { name: "Add Booking" }).click();
  await expect(dialog).toBeHidden();

  const row = page.getByRole("row").filter({ hasText: "Ann Guest" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Sea View");
  await expect(row).toContainText("8.00");
  await expect(page.getByRole("columnheader", { name: /Climate resilience fee/ })).toBeVisible();
  let [booking] = await rpc(page, "bookings.listBookings");
  expect(booking).toMatchObject({ guestName: "Ann Guest", propertyName: "Sea View", numNights: 4, totalPrice: 400, touristTax: 8, currency: "EUR" });

  await row.getByRole("button", { name: "Edit Booking" }).click();
  dialog = page.getByRole("dialog", { name: "Edit Booking" });
  await dialog.getByRole("tab", { name: "Reservation" }).click();
  await expect(dialog.getByLabel("Climate resilience fee")).toHaveValue("8");
  await dialog.getByLabel("Climate resilience fee").fill("10");
  await dialog.getByRole("button", { name: "Update Booking" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText("10.00");
  [booking] = await rpc(page, "bookings.listBookings");
  expect(booking).toMatchObject({ id: booking.id, touristTax: 10, totalPrice: 400 });

  await row.getByRole("button", { name: "Delete Booking" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByText("No bookings available")).toBeVisible();
  expect(await rpc(page, "bookings.listBookings")).toEqual([]);

  const history = (await rpc(page, "activity.list")).entries.filter((e: { entityType: string }) => e.entityType === "booking");
  expect(history.map((e: { action: string; changeSource: string; reversible: boolean }) => [e.action, e.changeSource, e.reversible])).toEqual([
    ["delete", "desktop", true],
    ["update", "desktop", true],
    ["create", "desktop", true],
  ]);

  // History shows each change from the desktop app; undoing the deletion brings the booking back as edited.
  await goTo(page, "/operations/history");
  await expect(page.getByText("Created · Booking", { exact: true })).toBeVisible();
  await expect(page.getByText("Updated · Booking", { exact: true })).toBeVisible();
  await expect(page.getByText("Desktop app").first()).toBeVisible();
  await page
    .locator("div")
    .filter({ has: page.getByText("Deleted · Booking", { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Reverse" }) })
    .last()
    .getByRole("button", { name: "Reverse" })
    .click();
  const reverse = page.getByRole("dialog", { name: "Reverse action?" });
  await reverse.getByRole("button", { name: "Reverse" }).click();
  await expect(reverse).toBeHidden();
  expect(await rpc(page, "bookings.listBookings")).toEqual([expect.objectContaining({ id: booking.id, touristTax: 10 })]);
  await goTo(page, "/operations/accommodation");
  await expect(page.getByRole("row").filter({ hasText: "Ann Guest" })).toContainText("10.00");
  expect(failures).toEqual([]);
});

test("a business file from another country words its tourist tax in the interface language", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  // Germany's preset words the tax in German and English; the English interface takes the English.
  await createBusinessFile(app, page, join(space.dir, "Ortstaxe Test.korvin"), undefined, { country: "Germany" });
  await goTo(page, "/operations/accommodation");
  await page.getByRole("button", { name: "Add Booking" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add Booking" });
  await dialog.getByRole("tab", { name: "Reservation" }).click();
  await expect(dialog.getByLabel("Tourist tax", { exact: true })).toBeVisible();
});
