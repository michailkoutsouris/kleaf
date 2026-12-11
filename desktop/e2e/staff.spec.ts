// Staff members and shifts in the desktop window, on the business file
// (ticket "Staff, shifts and optional job titles on SQLite").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, workspace } from "./app";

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

/** The staff table's row for `name`. */
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

test("the owner records a staff member without a job title, adds one later and logs a shift", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Staff Test.kleaf"));
  // A staff member needs a location; the dialog pre-selects the default one.
  await goTo(page, "/operations/locations");
  await page.getByRole("button", { name: "New location" }).first().click();
  const locationDialog = page.getByRole("dialog", { name: "New location" });
  await locationDialog.getByRole("textbox", { name: /name/i }).fill("Central Workshop");
  await locationDialog.getByRole("button", { name: "Create location" }).click();
  await expect(locationDialog).toBeHidden();

  await goTo(page, "/operations/personnel");
  await expect(page.getByText("No personnel yet").first()).toBeVisible();
  await page.getByRole("button", { name: "Add Personnel" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add Personnel" });
  // The job title is optional: its label carries no required mark, unlike the name's.
  await expect(dialog.getByText("Official Title", { exact: true })).toBeVisible();
  await expect(dialog.locator("label", { hasText: "Official Title" }).locator(".kleaf-dialog-required")).toHaveCount(0);
  await expect(dialog.locator("label", { hasText: "First Name" }).locator(".kleaf-dialog-required")).toHaveCount(1);
  await dialog.getByRole("textbox", { name: /First Name/ }).fill("Nikos");
  await dialog.getByRole("textbox", { name: /Last Name/ }).fill("Mastoras");
  await dialog.getByRole("button", { name: "Add Personnel" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, "Nikos Mastoras")).toBeVisible();
  await expect(row(page, "Nikos Mastoras").getByText("ESCO")).toHaveCount(0);

  // The job-title picker is still there to fill one in.
  await row(page, "Nikos Mastoras").getByRole("button", { name: /Edit/ }).first().click();
  dialog = page.getByRole("dialog", { name: "Edit Personnel" });
  await dialog.getByRole("combobox").filter({ hasText: "Select official ESCO title" }).click();
  await page.getByPlaceholder("Search ESCO title, code, or ISCO group").fill("vehicle technician");
  // A row is named by its title; its codes describe it.
  const technician = page.getByRole("option", { name: "vehicle technician", exact: true }).filter({ hasText: "7231.10" });
  await expect(technician).toHaveAccessibleDescription(/^ESCO 7231\.10 · ISCO-08 7231/);
  await technician.click();
  await dialog.getByRole("button", { name: "Update Personnel" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, "Nikos Mastoras").getByText("vehicle technician", { exact: true })).toBeVisible();
  await expect(row(page, "Nikos Mastoras").getByText("ESCO 7231.10 · ISCO-08 7231")).toBeVisible();

  // A shift for this week, with its hours computed on the business file.
  await page.getByRole("tab", { name: "Shifts" }).click();
  await page.getByRole("button", { name: "Add shift" }).click();
  const shift = page.getByRole("dialog", { name: "Add shift" });
  // The end time comes from the shared time picker's hour column.
  await shift.getByRole("button", { name: "End" }).click();
  await page.getByRole("listbox", { name: "Hour" }).getByRole("option", { name: "18", exact: true }).click();
  await expect(shift.getByRole("button", { name: "End" })).toHaveText(/18:00|6:00\sPM/);
  await page.keyboard.press("Escape");
  await shift.getByRole("button", { name: "Add shift" }).click();
  await expect(shift).toBeHidden();
  const logged = page.getByRole("listitem").filter({ hasText: "Nikos Mastoras" });
  await expect(logged).toContainText("09:00–18:00 (−30′)");
  await expect(logged.getByText("8.5h", { exact: true })).toBeVisible();
});
