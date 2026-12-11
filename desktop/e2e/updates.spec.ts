// Automatic updates (ADR-0004) against a local fake release feed: the check at
// launch, the background download, Restart to update with its backup first,
// and the setting that turns all of it off. With KLEAF_APP set this drives
// the packaged test build (Seam 3), which reads app-update.yml like a release
// and verifies a download as a release does; the feed stays on this computer
// (KLEAF_UPDATE_FEED takes only a loopback address, and a release ignores it).
//
// Installing a real update is out of reach here: the fake update is no app, and
// a real one must be signed (macOS, #66). So Restart to update ends in the
// install being attempted: the app quits to install, or reports that the update
// could not be installed.
//
// A Windows copy does not update itself (desktop/updates.ts): its installer is
// unsigned, and the Microsoft Store updates its own package. There the one test
// is that the release feed is asked nothing.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { addCustomer, createBusinessFile, goTo, launch, unlock, workspace } from "./app";
import { SHELL_ENV } from "../env";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;
let page: Page;
let feed: Awaited<ReturnType<typeof fakeReleaseFeed>> | undefined;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await feed?.close();
  feed = undefined;
  await space.cleanup();
});

/**
 * A release feed on this computer offering `version`: update metadata for
 * every OS (latest*.yml) and one made-up installer per package type, whose
 * SHA-512 the metadata states. `slow` trickles the installer out over seconds.
 */
async function fakeReleaseFeed(version: string, { slow = false } = {}) {
  const installer = randomBytes(256 * 1024);
  const sha512 = createHash("sha512").update(installer).digest("base64");
  const files = ["mac.zip", "win-x64.exe", "linux-x86_64.AppImage", "linux-amd64.deb", "linux-x86_64.rpm"].map(
    (suffix) => `kleaf-${version}-${suffix}`,
  );
  const metadata = [
    `version: ${version}`,
    "files:",
    ...files.flatMap((file) => [`  - url: ${file}`, `    sha512: ${sha512}`, `    size: ${installer.length}`]),
    `path: ${files[0]}`,
    `sha512: ${sha512}`,
    "releaseDate: '2026-11-25T08:00:00.000Z'",
    "",
  ].join("\n");

  const requests: string[] = [];
  const headers = new Set<string>();
  const unfinished: string[] = [];
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://feed").pathname.slice(1);
    requests.push(path);
    for (const name of Object.keys(request.headers)) headers.add(name);
    if (/^latest(-[a-z0-9-]+)?\.yml$/.test(path)) return void response.end(metadata);
    if (!files.includes(path)) return void response.writeHead(404).end();
    response.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": installer.length });
    if (!slow) return void response.end(installer);
    let sent = 0;
    const trickle = setInterval(() => {
      response.write(installer.subarray(sent, (sent += 2048)));
      if (sent >= installer.length) {
        clearInterval(trickle);
        response.end();
      }
    }, 100);
    response.on("close", () => {
      clearInterval(trickle);
      if (!response.writableFinished) unfinished.push(path);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    /** The paths asked for, in order. */
    requests,
    /** Every request header name the app sent. */
    headers,
    /** Installer downloads the app broke off. */
    unfinished,
    installerRequested: () => requests.some((path) => files.includes(path)),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** About's "Last update check" line. */
async function lastUpdateCheck() {
  const prior = new URL(page.url());
  await goTo(page, "/settings/organization?tab=settings-about");
  const about = page.getByRole("region", { name: "About kleaf" });
  const line = about.locator("[data-settings-row]", { hasText: "Last update check" }).locator(":scope > :last-child");
  await expect(line).not.toBeEmpty();
  const text = (await line.textContent())!;
  await goTo(page, prior.pathname + prior.search);
  return text;
}

/** Records the main process's message boxes instead of showing them. */
const recordMessageBoxes = (app: ElectronApplication) =>
  app.evaluate(({ dialog }) => {
    const shown: string[] = ((globalThis as never as { messageBoxes: string[] }).messageBoxes = []);
    dialog.showMessageBox = (async (...args: unknown[]) => {
      shown.push((args.find((arg) => arg && typeof arg === "object" && "message" in arg) as { message: string }).message);
      return { response: 0, checkboxChecked: false };
    }) as never;
  });

/** Whether this copy updates itself from the release feed: not on Windows (desktop/updates.ts). */
const SELF_UPDATING = process.platform !== "win32";

test("a Windows copy asks the release feed nothing and reports no update check", async () => {
  test.skip(SELF_UPDATING, "Only Windows copies do not update themselves");
  feed = await fakeReleaseFeed("999.0.0");
  ({ app, page } = await launch(space.userData, { [SHELL_ENV.updateFeed]: feed.url }, [], { updates: true }));
  await createBusinessFile(app, page, join(space.dir, "Update Test.kleaf"));
  await goTo(page, "/settings/organization?tab=settings-about");
  const about = page.getByRole("region", { name: "About kleaf" });
  await expect(about).toBeVisible();
  await expect(about.getByText("Last update check")).toHaveCount(0);
  expect(feed.requests).toEqual([]);
});

test("checks the release feed at launch, downloads the update in the background, and backs up the business file before Restart to update installs it", async () => {
  test.skip(!SELF_UPDATING, "A Windows copy does not update itself");
  feed = await fakeReleaseFeed("999.0.0");
  ({ app, page } = await launch(space.userData, { [SHELL_ENV.updateFeed]: feed.url }, [], { updates: true }));
  const folder = join(space.dir, "Backup drive");
  await mkdir(folder);
  await createBusinessFile(app, page, join(space.dir, "Update Test.kleaf"), folder);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Update Check Customer");

  // The check at launch read the update metadata and fetched the installer.
  await expect.poll(() => feed!.requests.some((path) => path.startsWith("latest"))).toBe(true);
  await expect.poll(feed.installerRequested).toBe(true);
  // Nothing that tells this computer apart: no per-install id, no languages.
  expect([...feed.headers]).not.toContain("x-user-staging-id");
  expect([...feed.headers]).not.toContain("accept-language");

  const notice = page.getByRole("region", { name: /^Notifications/ }).getByRole("button", { name: "Restart to update" });
  await expect(notice).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("kleaf 999.0.0 is ready to install.")).toBeVisible();
  expect(await lastUpdateCheck()).not.toMatch(/^(Never|Failed)/);

  const backupsBefore = (await readdir(folder)).filter((name) => !name.includes("automatic"));
  await recordMessageBoxes(app);
  const closed = new Promise<"quit">((resolve) => app!.once("close", () => resolve("quit")));
  await notice.click();

  // First a backup of the open business file, then the lock (after any running write) ...
  await expect.poll(async () => (await readdir(folder)).filter((name) => !name.includes("automatic")).length).toBe(backupsBefore.length + 1);
  // ... then the install: the app quits for it, or reports that it failed (this update is no app).
  const outcome = await Promise.race([
    closed,
    expect
      .poll(() => app!.evaluate(() => (globalThis as never as { messageBoxes: string[] }).messageBoxes), { timeout: 60_000 })
      .toContain("The update could not be installed")
      .then(() => "reported" as const),
  ]);
  if (outcome === "quit") {
    app = undefined;
    return;
  }
  // The install failed after the lock: the business file stays locked, and opens again.
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await unlock(page);
  await goTo(page, "/operations/customers");
  await expect(page.getByText("Update Check Customer").first()).toBeVisible();
});

test("with the update check off kleaf asks the release feed nothing, and turning it off breaks off a download at once", async () => {
  test.skip(!SELF_UPDATING, "A Windows copy does not update itself");
  feed = await fakeReleaseFeed("999.0.0", { slow: true });
  ({ app, page } = await launch(space.userData, { [SHELL_ENV.updateFeed]: feed.url }, [], { updates: true }));
  await createBusinessFile(app, page, join(space.dir, "Update Off.kleaf"));

  // The download trickles in; turning the check off stops it.
  await expect.poll(feed.installerRequested).toBe(true);
  await goTo(page, "/settings/organization?tab=settings-computer");
  const toggle = page.getByRole("switch", { name: "Check for updates automatically" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect.poll(() => feed!.unfinished).toHaveLength(1);
  const asked = feed.requests.length;
  await page.waitForTimeout(3_000);
  expect(feed.requests).toHaveLength(asked);
  await expect(page.getByRole("button", { name: "Restart to update" })).toHaveCount(0);

  // The setting stays off: the next launch asks the feed nothing.
  await app.close();
  ({ app, page } = await launch(space.userData, { [SHELL_ENV.updateFeed]: feed.url }));
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);
  await page.waitForTimeout(3_000);
  expect(feed.requests).toHaveLength(asked);
  expect(await lastUpdateCheck()).not.toBe("Never"); // the launch check before it was turned off
});

test("the update session reaches the release feed and nothing else, only while the check is on, and the windows reach neither", async () => {
  test.skip(!SELF_UPDATING, "A Windows copy does not update itself");
  feed = await fakeReleaseFeed("0.0.1"); // nothing newer: no download
  ({ app, page } = await launch(space.userData, { [SHELL_ENV.updateFeed]: feed.url }, [], { updates: true }));
  await createBusinessFile(app, page, join(space.dir, "Update Session.kleaf"));
  await expect.poll(() => feed!.requests.length).toBeGreaterThan(0);
  const viaUpdateSession = (url: string) =>
    app!.evaluate(({ session }, address) => session.fromPartition("electron-updater").fetch(address).then((r) => `reached ${r.status}`, (e: Error) => e.message), url);

  expect(await viaUpdateSession(`${feed.url}latest.yml`)).toBe("reached 200");
  expect(await viaUpdateSession("https://example.invalid/latest.yml")).toMatch(/ERR_BLOCKED_BY_CLIENT/);
  expect(await viaUpdateSession("https://github.com/michailkoutsouris/kleaf/issues/new")).toMatch(/ERR_BLOCKED_BY_CLIENT/);
  // The windows' session blocks the update host like any other address.
  const fromWindow = await app.evaluate(({ session }, address) => session.defaultSession.fetch(address).then(() => "reached", (e: Error) => e.message), `${feed.url}latest.yml`);
  expect(fromWindow).toMatch(/ERR_BLOCKED_BY_CLIENT/);

  await goTo(page, "/settings/organization?tab=settings-computer");
  await page.getByRole("switch", { name: "Check for updates automatically" }).click();
  await expect(page.getByRole("switch", { name: "Check for updates automatically" })).not.toBeChecked();
  expect(await viaUpdateSession(`${feed.url}latest.yml`)).toMatch(/ERR_BLOCKED_BY_CLIENT/);
});
