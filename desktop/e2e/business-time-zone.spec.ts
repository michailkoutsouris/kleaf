// The business time zone in the desktop window: a new business file takes the
// computer's zone, and choosing another in Settings changes what the app
// treats as today, for as long as the business file keeps it.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, goTo, launch, unlock, workspace } from "./app";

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

/** Today in `timeZone`, as the app writes it for US English. */
const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone }).format(new Date());

/** Opens Settings with the formats set to US English, so the dates read the same on every computer. */
async function openSettings() {
  await page.evaluate(() => localStorage.setItem("formatLocale", "en-US"));
  await goTo(page, "/settings/organization");
  return page.getByRole("combobox", { name: "Time zone" });
}

test("a new business file takes the computer's time zone, and choosing another changes today", async () => {
  ({ app, page } = await launch(space.userData, { TZ: "Asia/Tokyo" }));
  await createBusinessFile(app, page, join(space.dir, "Zones.korvin"));

  const zone = await openSettings();
  await expect(zone).toHaveText("Asia/Tokyo");
  await expect(page.getByText(todayIn("Asia/Tokyo"), { exact: true })).toBeVisible();

  // UTC+14 and UTC−11: 25 hours apart, so their todays always differ.
  for (const timeZone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    await zone.click();
    await page.getByRole("option", { name: timeZone, exact: true }).click();
    await expect(zone).toHaveText(timeZone);
    await expect(page.getByText(todayIn(timeZone), { exact: true })).toBeVisible();
  }
  expect(todayIn("Pacific/Kiritimati")).not.toBe(todayIn("Pacific/Pago_Pago"));

  // The zone belongs to the business file, not the computer: a restart elsewhere keeps it.
  await app.close();
  ({ app, page } = await launch(space.userData, { TZ: "Europe/Lisbon" }));
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
  await expect(await openSettings()).toHaveText("Pacific/Pago_Pago");
  await expect(page.getByText(todayIn("Pacific/Pago_Pago"), { exact: true })).toBeVisible();
});
