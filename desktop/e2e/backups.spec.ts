// Backups and restore in the desktop app (spec stories 10 and 37-45).
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  addCustomer,
  answerBackupFolderStep,
  answerOpenDialog,
  answerSaveDialog,
  clickMenu,
  createBusinessFile,
  goTo,
  launch,
  PASSPHRASE,
  unlock,
  workspace,
} from "./app";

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

const backups = (folder: string) => readdirSync(folder).filter((name) => name.endsWith(".korvin-backup"));
const backupsSection = (page: Page) => page.getByRole("region", { name: "Backups" });

/** Records every message box the main process shows instead of showing it. */
async function recordMessageBoxes(app: ElectronApplication) {
  await app.evaluate(({ dialog }) => {
    const shown: unknown[] = [];
    (globalThis as { shownMessageBoxes?: unknown[] }).shownMessageBoxes = shown;
    dialog.showMessageBox = (async (...args: unknown[]) => {
      shown.push(args.at(-1));
      return { response: 0, checkboxChecked: false };
    }) as never;
  });
  return () => app.evaluate(() => (globalThis as { shownMessageBoxes?: unknown[] }).shownMessageBoxes ?? []);
}

test("setup asks for the backup folder; settings show the last backup, back up now and change the folder", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const folder = join(space.dir, "Backup drive");
  mkdirSync(folder);
  await createBusinessFile(app, page, join(space.dir, "Settings Test.korvin"), folder);

  await goTo(page, "/settings/organization?tab=settings-security");
  const section = backupsSection(page);
  await expect(section.getByText(folder)).toBeVisible();
  await expect(section.getByText("No backup yet")).toBeVisible();

  await section.getByRole("button", { name: "Back up now" }).click();
  await expect(section.getByText(/^Succeeded/)).toBeVisible();
  expect(backups(folder)).toEqual([expect.stringMatching(/^Settings Test \d{4}-\d\d-\d\d \d{6}\.korvin-backup$/)]);

  const other = join(space.dir, "Other drive");
  mkdirSync(other);
  await answerOpenDialog(app, other);
  await section.getByRole("button", { name: "Change folder" }).click();
  await expect(section.getByText(other)).toBeVisible();
});

test("closing writes the day's automatic backup once, and a failed one is shown, not hidden", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const folder = join(space.dir, "Backup drive");
  mkdirSync(folder);
  await createBusinessFile(app, page, join(space.dir, "Daily Test.korvin"), folder);

  // The drive is gone when the business file closes: the failure is shown then, and in settings.
  const shown = await recordMessageBoxes(app);
  rmSync(folder, { recursive: true });
  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect.poll(shown).toEqual([expect.objectContaining({ message: "The automatic backup failed" })]);
  await unlock(page);
  await goTo(page, "/settings/organization?tab=settings-security");
  await expect(backupsSection(page).getByText(/^Failed/)).toBeVisible();
  await expect(backupsSection(page).getByText(/can't be found/)).toBeVisible();

  // The drive is back: closing the app tries again and writes the day's backup.
  mkdirSync(folder);
  await app.close();
  expect(backups(folder)).toEqual([expect.stringMatching(/^Daily Test .* automatic\.korvin-backup$/)]);

  // A second close the same day writes no second automatic backup.
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
  await goTo(page, "/settings/organization?tab=settings-security");
  await expect(backupsSection(page).getByText(/^Succeeded .*\(automatic\)$/)).toBeVisible();
  await app.close();
  expect(backups(folder)).toHaveLength(1);
});

test("the first-run screen restores a backup with the recovery key into a new business file of its own", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const folder = join(space.dir, "Backup drive");
  mkdirSync(folder);
  const original = join(space.dir, "Original.korvin");
  const recoveryKey = await createBusinessFile(app, page, original, folder);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Restored Customer");
  await goTo(page, "/settings/organization?tab=settings-security");
  await backupsSection(page).getByRole("button", { name: "Back up now" }).click();
  await expect(backupsSection(page).getByText(/^Succeeded/)).toBeVisible();
  await app.close();
  const [backup] = backups(folder).filter((name) => !name.includes("automatic"));

  // A clean computer: no remembered business file.
  ({ app, page } = await launch(join(space.dir, "clean-user-data")));
  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();
  await page.getByRole("button", { name: "Restore a backup" }).click();
  await expect(page.getByRole("heading", { name: "Restore a backup" })).toBeVisible();
  await answerOpenDialog(app, join(folder, backup));
  await page.getByRole("button", { name: "Choose backup file" }).click();
  await expect(page.getByText(backup)).toBeVisible();

  const restored = join(space.dir, "Restored.korvin");
  await page.getByLabel("Passphrase", { exact: true }).fill("not the passphrase");
  await answerSaveDialog(app, restored);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("The passphrase is not correct. Check it and try again.");
  expect(readdirSync(space.dir)).not.toContain("Restored.korvin");

  await page.getByRole("button", { name: "Use the recovery key instead" }).click();
  await page.getByLabel("Recovery key", { exact: true }).fill(recoveryKey);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await answerBackupFolderStep(app, page);
  await goTo(page, "/operations/customers");
  await expect(page.getByText("Restored Customer").first()).toBeVisible();
  expect(readdirSync(restored)).toEqual(expect.arrayContaining(["business.db", "key-envelope.json"]));

  // It is its own business file: a later run reopens it, not the original.
  await app.close();
  ({ app, page } = await launch(join(space.dir, "clean-user-data")));
  await expect(page.getByText("Restored", { exact: true })).toBeVisible();
});

test("settings offer restoring a backup inside the app, into a new business file that leaves the open one as it was", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const folder = join(space.dir, "Backup drive");
  mkdirSync(folder);
  const original = join(space.dir, "Inside Test.korvin");
  await createBusinessFile(app, page, original, folder);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "In The Backup");
  await goTo(page, "/settings/organization?tab=settings-security");
  await backupsSection(page).getByRole("button", { name: "Back up now" }).click();
  await expect(backupsSection(page).getByText(/^Succeeded/)).toBeVisible();
  const [backup] = backups(folder);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "After The Backup");

  // Going back returns to the app as it was.
  await goTo(page, "/settings/organization?tab=settings-security");
  await backupsSection(page).getByRole("button", { name: "Restore a backup" }).click();
  await expect(page.getByRole("heading", { name: "Restore a backup" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(backupsSection(page)).toBeVisible();

  await backupsSection(page).getByRole("button", { name: "Restore a backup" }).click();
  await answerOpenDialog(app, join(folder, backup));
  await page.getByRole("button", { name: "Choose backup file" }).click();
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  const restored = join(space.dir, "Restored Inside.korvin");
  await answerSaveDialog(app, restored);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await answerBackupFolderStep(app, page);
  await goTo(page, "/operations/customers");
  await expect(page.getByText("In The Backup").first()).toBeVisible();
  await expect(page.getByText("After The Backup")).toHaveCount(0);

  await answerOpenDialog(app, original);
  await clickMenu(app, "open-business-file");
  await unlock(page);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();
  await goTo(page, "/operations/customers");
  await expect(page.getByText("After The Backup").first()).toBeVisible();
  await expect(page.getByText("In The Backup").first()).toBeVisible();
});
