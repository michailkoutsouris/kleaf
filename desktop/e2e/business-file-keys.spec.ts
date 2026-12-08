// Settings > Business file security in the unpackaged desktop app: the key
// lifecycle operations through the preload API, the main process and the
// local service, checked afterwards on the unlock screen.
import { expect, test, type ElectronApplication } from "@playwright/test";
import { join } from "node:path";

import { clickMenu, createBusinessFile, goTo, holdToConfirm, launch, PASSPHRASE, unlock, workspace } from "./app";

const NEW_PASSPHRASE = "a brand new passphrase";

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

test("settings change the passphrase, issue a new recovery key and reveal the database key", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const oldRecoveryKey = await createBusinessFile(app, page, join(space.dir, "Keys Test.kleaf"));
  await goTo(page, "/settings/organization?tab=settings-security");
  const dialog = page.getByRole("dialog");

  // Change the passphrase: a wrong current one is refused clearly first.
  await page.getByRole("button", { name: "Change passphrase" }).click();
  await dialog.getByLabel("Current passphrase").fill("not the passphrase");
  await dialog.getByLabel("New passphrase", { exact: true }).fill(NEW_PASSPHRASE);
  await dialog.getByLabel("Repeat the new passphrase").fill(NEW_PASSPHRASE);
  await dialog.getByRole("button", { name: "Change passphrase" }).click();
  await expect(page.getByText("The passphrase is not correct. Check it and try again.")).toBeVisible();
  await dialog.getByLabel("Current passphrase").fill(PASSPHRASE);
  await dialog.getByRole("button", { name: "Change passphrase" }).click();
  await expect(page.getByText(/still open with the old passphrase or the recovery key/)).toBeVisible();
  await expect(dialog).toBeHidden();

  // Issue a new recovery key and confirm it was stored.
  await page.getByRole("button", { name: "Issue new recovery key" }).click();
  await dialog.getByLabel("Passphrase", { exact: true }).fill(NEW_PASSPHRASE);
  await dialog.getByRole("button", { name: "Issue new recovery key" }).click();
  const keyDialog = page.getByRole("alertdialog", { name: "Your new recovery key" });
  const shown = keyDialog.getByLabel("Recovery key", { exact: true });
  await expect(shown).toHaveText(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){13}$/);
  const newRecoveryKey = (await shown.textContent())!;
  await expect(keyDialog.getByText(/keep it somewhere safe/)).toBeVisible();
  await keyDialog.getByLabel("I have stored my recovery key somewhere safe").check();
  await holdToConfirm(keyDialog.getByRole("button", { name: "Hold to confirm" }));
  await expect(page.getByText(/The next backup uses the new recovery key/)).toBeVisible();

  // Reveal the database key with the passphrase.
  await page.getByRole("button", { name: "Reveal database key" }).click();
  await dialog.getByLabel("Passphrase", { exact: true }).fill(NEW_PASSPHRASE);
  await dialog.getByRole("button", { name: "Reveal key" }).click();
  await expect(dialog.getByLabel("Database key")).toHaveText(/^x'[0-9a-f]{64}'$/);
  await expect(dialog.getByText(/Changing the passphrase does not change this key/)).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  // The old secrets no longer open the business file; the new ones do.
  await clickMenu(app, "lock");
  await unlock(page, PASSPHRASE);
  await expect(page.getByRole("alert")).toHaveText("The passphrase is not correct. Check it and try again.");
  await page.getByRole("button", { name: "Use the recovery key instead" }).click();
  await page.getByLabel("Recovery key", { exact: true }).fill(oldRecoveryKey);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toHaveText("This recovery key does not open this business file.");
  await page.getByLabel("Recovery key", { exact: true }).fill(newRecoveryKey);
  await page.getByRole("button", { name: "Unlock" }).click();
  // The locked window keeps its route, so the URL alone does not say it unlocked.
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/organization\?tab=settings-security$/);

  await clickMenu(app, "lock");
  await unlock(page, NEW_PASSPHRASE);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/organization\?tab=settings-security$/);
});
