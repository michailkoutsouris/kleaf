// The notification center: the bell's panel lists the business file's
// notification history (every toast shown, the update alert and each new
// Needs attention item). The history lives in the encrypted business file, so
// it survives a lock and a restart; each Needs attention item is recorded once.
// With KORVIN_APP set this runs on the packaged test build.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { holdToConfirm, addCustomer, clickMenu, createBusinessFile, goTo, launch, rpc, unlock, workspace } from "./app";

const SAMPLE_PASSPHRASE = "sample business only";
const WORKER = fileURLToPath(new URL("../../worker", import.meta.url));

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

const bell = () => page.locator("[data-notification-bell]");
const center = () => page.getByRole("complementary", { name: "Notifications" });

/** Opens the notification center from the bell; focus goes into it. */
async function openCenter() {
  await bell().click();
  await expect(center()).toBeVisible();
  await expect(center()).toBeFocused();
}

test("a toast lands in the notification center and stays there across a lock and a restart; its action, Mark all read and Clear all work", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Notifications Test.korvin"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Notified Customer");

  const added = () => center().locator("[data-notification]", { hasText: "Customer added successfully" });
  await expect(bell()).toHaveAccessibleName(/^Notifications, \d+ unread$/);
  await openCenter();
  await expect(added()).toHaveCount(1);
  await expect(added()).toHaveAttribute("data-unread", "");
  await expect(center().getByRole("heading", { name: "Today" })).toBeVisible();
  const centerOffset = await added().evaluate(row => {
    const title = row.querySelector("p")!;
    const icon = row.querySelector("button[aria-label^='Dismiss'] svg")!.getBoundingClientRect();
    const firstLineCenter = title.getBoundingClientRect().top + parseFloat(getComputedStyle(title).lineHeight) / 2;
    return Math.abs(icon.top + icon.height / 2 - firstLineCenter);
  });
  expect(centerOffset).toBeLessThanOrEqual(1);
  // Escape closes it and gives focus back to the bell.
  await page.keyboard.press("Escape");
  await expect(center()).toBeHidden();
  await expect(bell()).toBeFocused();

  await clickMenu(app, "lock");
  await unlock(page);
  await openCenter();
  await expect(added()).toHaveCount(1);

  await app.close();
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await openCenter();
  await expect(added()).toHaveCount(1);

  // An action opens its record, marks the notification read and closes the panel.
  await added().getByRole("button", { name: "Open customer" }).click();
  await expect(page).toHaveURL(/\/operations\/customers\/customer\/CUS-/);
  await expect(center()).toBeHidden();
  await openCenter();
  await expect(added()).not.toHaveAttribute("data-unread", "");
  await page.keyboard.press("Escape");

  // A second toast is unread; Mark all read clears the badge.
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Second Customer");
  await expect(bell()).toHaveAccessibleName(/^Notifications, \d+ unread$/);
  await openCenter();
  await center().getByRole("button", { name: "Mark all read" }).click();
  await expect(bell()).toHaveAccessibleName("Notifications");
  await expect(center().locator("[data-unread]")).toHaveCount(0);

  await center().getByRole("button", { name: "Clear all" }).click();
  await holdToConfirm(page.getByRole("alertdialog", { name: "Clear all notifications?" }).getByRole("button", { name: "Hold to clear all" }));
  await expect(center().getByText("No notifications")).toBeVisible();
  expect(await rpc(page, "notifications.list")).toEqual([]);
});

test("a toast that lands under a pointer at rest still leaves on time, and one the pointer moves onto stays", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Resting Pointer.korvin"));
  await goTo(page, "/operations/vehicles?tab=check-in-log");
  const toasts = page.locator("[data-sileo-toast]");
  // A switch worked from the keyboard shows a toast without the pointer moving.
  const toggle = async () => {
    await page.getByRole("switch", { name: "Open an entry for each new repair order" }).focus();
    await page.keyboard.press("Space");
    await expect(toasts).toHaveCount(1);
  };

  // Where a toast lands: show one and note the place of its title bar.
  await toggle();
  const bar = (await toasts.locator("[data-sileo-header]").boundingBox())!;
  const spot = { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 };
  await expect(toasts).toHaveCount(0, { timeout: 15_000 });

  // The pointer rests there, on the page, and the next toast rises under it: it keeps its six seconds.
  await page.mouse.move(spot.x, spot.y);
  await toggle();
  await expect(toasts).toHaveCount(0, { timeout: 15_000 });

  // A pointer that moves onto a toast holds it.
  await page.mouse.move(300, 300);
  await toggle();
  await page.mouse.move(spot.x, spot.y);
  await page.waitForTimeout(12_000);
  await expect(toasts).toHaveCount(1);
});

test("the sample business's overdue sale is recorded once, silently, and not again after another unlock", async () => {
  const file = join(space.dir, "Sample.korvin");
  const made = spawnSync("bun", ["run", "sample", file, "--seed", "1"], { cwd: WORKER, encoding: "utf8", timeout: 120_000 });
  expect(made.status, made.stderr).toBe(0);

  ({ app, page } = await launch(space.userData, {}, [file]));
  await unlock(page, SAMPLE_PASSPHRASE);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);

  const { reminders } = await rpc<{ reminders: Array<{ id: string; category: string; title: string }> }>(page, "reminders.listReminders");
  const overdue = reminders.find((reminder) => reminder.category === "receivable");
  expect(overdue, "the sample business has an overdue sale").toBeTruthy();
  const key = `attention:${overdue!.id}:overdue`;
  const recorded = async () =>
    (await rpc<Array<{ dedupeKey: string | null }>>(page, "notifications.list")).filter((row) => row.dedupeKey === key).length;
  await expect.poll(recorded).toBe(1);
  // Recorded silently: the bell counts it, no toast says so.
  await expect(bell()).toHaveAccessibleName(/^Notifications, \d+ unread$/);
  await expect(page.locator("[data-sileo-toast]")).toHaveCount(0);

  const item = () => center().locator("[data-notification]", { hasText: overdue!.title }).filter({ hasText: "Owes" });
  await openCenter();
  await expect(item()).toHaveCount(1);
  await expect(item().getByRole("button", { name: /^Open customer$|^View sales$/ })).toBeVisible();

  await clickMenu(app, "lock");
  // The unlock syncs Needs attention again: wait for that sync, then the item is still there once.
  const synced = page.waitForResponse((response) => response.url().endsWith("/api/rpc/notifications.syncAttention") && response.ok());
  await unlock(page, SAMPLE_PASSPHRASE);
  await synced;
  await openCenter();
  await expect(item()).toHaveCount(1);
  expect(await recorded()).toBe(1);
});
