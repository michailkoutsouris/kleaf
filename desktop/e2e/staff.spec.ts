// Staff members, their optional job titles and shifts in the desktop window,
// on the business file.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, tableRow, workspace } from "./app";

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
test("the owner records a staff member without a job title, adds one later and logs a shift", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Staff Test.kleaf"));
  // A staff member needs a location; the dialog pre-selects the default one.
  await goTo(page, "/operations/locations");
  await page.getByRole("button", { name: "Add location" }).first().click();
  const locationDialog = page.getByRole("dialog", { name: "Add location" });
  await locationDialog.getByRole("textbox", { name: /name/i }).fill("Central Workshop");
  await locationDialog.getByRole("button", { name: "Add location" }).click();
  await expect(locationDialog).toBeHidden();

  await goTo(page, "/operations/personnel");
  await expect(page.getByText("No personnel yet").first()).toBeVisible();
  await page.getByRole("button", { name: "Add staff member" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add staff member" });
  // The job title is optional: its label carries no required mark, unlike the name's.
  await expect(dialog.getByLabel(/^Official title$/)).toBeVisible();
  await expect(dialog.getByLabel(/^First name\s*\*$/)).toBeVisible();
  await dialog.getByRole("textbox", { name: /First name/ }).fill("Nikos");
  await dialog.getByRole("textbox", { name: /Last name/ }).fill("Mastoras");
  // Beside a related dialog wider than the window, a sideways wheel moves between the two.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1300, 800));
  await dialog.getByRole("button", { name: "Add location" }).click();
  await expect(page.getByRole("heading", { name: "Add location" })).toBeVisible();
  const overlay = page.locator(".kleaf-overlay").filter({ has: dialog });
  await expect.poll(() => overlay.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await dialog.hover();
  await page.mouse.wheel(400, 0);
  await expect.poll(() => overlay.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Add location" })).toBeHidden();
  await dialog.getByRole("button", { name: "Add staff member" }).click();
  await expect(dialog).toBeHidden();
  await expect(tableRow(page, "Nikos Mastoras")).toBeVisible();
  await expect(tableRow(page, "Nikos Mastoras").getByText("ESCO")).toHaveCount(0);

  // The job-title picker is still there to fill one in.
  await tableRow(page, "Nikos Mastoras").getByRole("button", { name: /Edit/ }).first().click();
  dialog = page.getByRole("dialog", { name: "Edit staff member" });
  await dialog.getByRole("combobox").filter({ hasText: "Select official ESCO title" }).click();
  // The wheel scrolls a picker's list that opens over a dialog.
  const titles = page.getByRole("listbox", { name: "Official title" });
  await titles.hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => titles.evaluate((list) => list.scrollTop)).toBeGreaterThan(0);
  await page.getByPlaceholder("Search ESCO title, code, or ISCO group").fill("vehicle technician");
  // A row is named by its title; its codes describe it.
  const technician = page.getByRole("option", { name: "vehicle technician", exact: true }).filter({ hasText: "7231.10" });
  await expect(technician).toHaveAccessibleDescription(/^ESCO 7231\.10 · ISCO-08 7231/);
  await technician.click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(tableRow(page, "Nikos Mastoras").getByText("vehicle technician", { exact: true })).toBeVisible();
  await expect(tableRow(page, "Nikos Mastoras").getByText("ESCO 7231.10 · ISCO-08 7231")).toBeVisible();

  // A shift for this week, with its hours computed on the business file.
  await page.getByRole("tab", { name: "Shifts" }).click();
  await page.getByRole("button", { name: "Add shift" }).click();
  const shift = page.getByRole("dialog", { name: "Add shift" });
  // The end time comes from the shared time picker's hour column.
  await shift.getByRole("button", { name: "End" }).click();
  // The wheel turns the hour column too.
  const hours = page.getByRole("listbox", { name: "Hour" });
  await expect.poll(() => hours.evaluate((column) => column.scrollTop)).toBeGreaterThan(0);
  const before = await hours.evaluate((column) => column.scrollTop);
  await hours.hover();
  await page.mouse.wheel(0, 96);
  await expect.poll(() => hours.evaluate((column) => column.scrollTop)).not.toBe(before);
  await page.getByRole("listbox", { name: "Hour" }).getByRole("option", { name: "18", exact: true }).click();
  // The open picker is modal: the dialog behind it shows the time once it closes.
  await page.keyboard.press("Escape");
  await expect(shift.getByRole("button", { name: "End" })).toHaveText(/18:00|6:00\sPM/);
  await shift.getByRole("button", { name: "Add shift" }).click();
  await expect(shift).toBeHidden();
  const logged = page.getByRole("listitem").filter({ hasText: "Nikos Mastoras" });
  await expect(logged).toContainText("09:00–18:00 (−30 min)");
  await expect(logged.getByText("8.5h", { exact: true })).toBeVisible();
});
