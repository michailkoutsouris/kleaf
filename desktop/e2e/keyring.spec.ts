// "Remember on this computer" (Linux keyring) in the unpackaged desktop app.
// CI runs this file on Linux twice: with no keyring (the option is hidden), and
// with GNOME Keyring running and KORVIN_E2E_KEYRING set (offered, and it
// unlocks after a restart). Anywhere else, macOS and Windows included, the
// option is hidden.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { clickMenu, createBusinessFile, goTo, launch, PASSPHRASE, unlock, workspace } from "./app";

const KEYRING_RUNNING = Boolean(process.env.KORVIN_E2E_KEYRING);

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

const rememberSwitch = (page: Page) => page.getByRole("switch", { name: "Remember on this computer" });

async function restart() {
  await app!.close();
  let page: Page;
  ({ app, page } = await launch(space.userData));
  return page;
}

test("Remember on this computer is hidden without a real desktop keyring", async () => {
  test.skip(KEYRING_RUNNING, "a keyring is running");
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "No Keyring.korvin"));
  await goTo(page, "/settings/organization?tab=settings-security");

  await expect(page.getByRole("button", { name: "Change passphrase" })).toBeVisible();
  // What the main process found, so the hidden switch below is not just a settings page still loading.
  const found = await page.evaluate(() => (window as { korvinDesktop?: { keyringSettings(): unknown } }).korvinDesktop!.keyringSettings());
  expect(found).toEqual({ status: 200, body: { offered: false, on: false } });
  await expect(page.getByText("Remember on this computer")).toHaveCount(0);
  await expect(rememberSwitch(page)).toHaveCount(0);
});

test("with a running keyring it is offered, unlocks after a restart, and turns off", async () => {
  test.skip(!KEYRING_RUNNING, "needs a desktop keyring (Linux CI starts GNOME Keyring)");
  let page;
  ({ app, page } = await launch(space.userData));
  const path = join(space.dir, "Remembered.korvin");
  await createBusinessFile(app, page, path);
  await goTo(page, "/settings/organization?tab=settings-security");

  // Off by default; turning it on explains the trade-off and needs the passphrase.
  await expect(rememberSwitch(page)).not.toBeChecked();
  await rememberSwitch(page).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/anyone who can use this desktop session/)).toBeVisible();
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(dialog).toBeHidden();
  await expect(rememberSwitch(page)).toBeChecked();

  // Lock still closes the business file: the passphrase is needed until a restart.
  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.getByLabel("Passphrase", { exact: true })).toBeEditable();
  await unlock(page);
  await expect(page).toHaveURL(/\/settings\/organization$/);

  // After a restart it unlocks without the passphrase.
  page = await restart();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toHaveCount(0);

  // Turning it off removes the slot and deletes the keyring entry.
  await goTo(page, "/settings/organization?tab=settings-security");
  await expect(rememberSwitch(page)).toBeChecked();
  await rememberSwitch(page).click();
  await expect(rememberSwitch(page)).not.toBeChecked();
  expect(JSON.parse(await readFile(join(space.userData, "keyring.json"), "utf8"))).toEqual({});
  expect(JSON.parse(await readFile(join(path, "key-envelope.json"), "utf8")).slots.keyring).toBeUndefined();

  page = await restart();
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
