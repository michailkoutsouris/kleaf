// The desktop app driven through Playwright's Electron launcher, unpackaged.
// These become Seam 3 (packaged app) tests once the app is packaged.
import { expect, test, type ElectronApplication } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  addCustomer,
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

// The customer list shows cards ("Edit") or a table ("Edit customer").
const EDIT = /^Edit( customer)?$/;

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

test("first run creates a business file, prints the recovery key and opens the app without a business profile", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const path = join(space.dir, "Acme Workshop.korvin");

  await expect(page.getByRole("heading", { name: "Create your business file" })).toBeVisible();
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Repeat the passphrase").fill("something else");
  await page.getByRole("button", { name: "Create business file" }).click();
  await expect(page.getByRole("alert")).toHaveText("The passphrases do not match.");

  await page.getByLabel("Repeat the passphrase").fill(PASSPHRASE);
  await answerSaveDialog(app, path);
  await page.getByRole("button", { name: "Create business file" }).click();

  await expect(page.getByRole("heading", { name: "Your recovery key" })).toBeVisible();
  await expect(page.getByText(/keep it somewhere safe/)).toBeVisible();
  await expect(page.getByLabel("Recovery key", { exact: true })).toHaveText(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){13}$/);
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute("data-printed", "yes");
  });
  await page.getByRole("button", { name: "Print recovery key" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");

  const proceed = page.getByRole("button", { name: "Continue" });
  await expect(proceed).toBeDisabled();
  await page.getByLabel("I have stored my recovery key somewhere safe").check();
  await proceed.click();

  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
  expect(readdirSync(path).sort()).toEqual(expect.arrayContaining(["business.db", "key-envelope.json"]));
});

test("unlock refuses a wrong passphrase clearly, then opens with the passphrase and with the recovery key", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const path = join(space.dir, "Unlock Test.korvin");
  const recoveryKey = await createBusinessFile(app, page, path);
  await app.close();
  const envelope = readFileSync(join(path, "key-envelope.json"), "utf8");

  // A later run opens on the unlock screen of the same business file.
  ({ app, page } = await launch(space.userData));
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.getByText("Unlock Test")).toBeVisible();

  await unlock(page, "not the passphrase");
  await expect(page.getByRole("alert")).toHaveText("The passphrase is not correct. Check it and try again.");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  expect(readFileSync(join(path, "key-envelope.json"), "utf8")).toBe(envelope);

  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);

  await clickMenu(app, "lock");
  await page.getByRole("button", { name: "Use the recovery key instead" }).click();
  await page.getByLabel("Recovery key", { exact: true }).fill(recoveryKey.toLowerCase());
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
});

test("lock clears the query cache and every open dialog, shows no records, and fetches fresh after unlock", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Lock Test.korvin"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Saved Before Lock");

  // An open dialog with an unsaved draft.
  await page.getByRole("button", { name: "Add Customer" }).first().click();
  await page.getByRole("dialog", { name: "Add Customer" }).getByLabel(/full name/i).fill("Unsaved Draft");

  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  const lockedText = await page.locator("body").innerText();
  expect(lockedText).not.toContain("Saved Before Lock");
  expect(lockedText).not.toContain("Unsaved Draft");
  expect(await page.evaluate(() => document.body.innerHTML.includes("Saved Before Lock"))).toBe(false);

  const listCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/rpc/customers.listCustomers")) listCalls.push(request.url());
  });
  await unlock(page);
  await expect(page).toHaveURL(/\/operations\/customers$/);
  await expect(page.getByText("Saved Before Lock").first()).toBeVisible();
  expect(listCalls.length).toBeGreaterThan(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Unsaved Draft")).toHaveCount(0);
});

// Electron reports sleep as `suspend` on every OS, and screen lock as
// `lock-screen` on macOS and Windows; the test fires them as the OS would.
for (const event of ["suspend", "lock-screen"]) {
  test(`the OS ${event} event locks the business file and leaves nothing from the records on screen`, async () => {
    let page;
    ({ app, page } = await launch(space.userData));
    await createBusinessFile(app, page, join(space.dir, "Power Test.korvin"));
    await goTo(page, "/operations/customers");
    await addCustomer(page, "Seen Before Sleep");

    await app.evaluate(({ powerMonitor }, name) => void powerMonitor.emit(name), event);
    await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
    expect(await page.evaluate(() => document.body.innerHTML.includes("Seen Before Sleep"))).toBe(false);
    const status = await page.evaluate(() => fetch("/api/rpc/customers.listCustomers", { method: "POST", body: "{}" }).then((r) => r.status));
    expect(status).toBe(423);

    // Waking the computer or unlocking the screen opens nothing by itself.
    await app.evaluate(({ powerMonitor }) => void (powerMonitor.emit("resume"), powerMonitor.emit("unlock-screen")));
    await page.reload();
    await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
    await unlock(page);
    await expect(page.getByText("Seen Before Sleep").first()).toBeVisible();
  });
}

test("the idle period is set in settings, applies at once, locks the app once it elapses and survives a restart", async () => {
  test.setTimeout(180_000);
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Idle Test.korvin"));
  await goTo(page, "/settings/organization");
  const idlePeriod = page.getByRole("combobox", { name: "Idle period" });
  await expect(idlePeriod).toHaveText("15 minutes");
  await idlePeriod.click();
  await page.getByRole("option", { name: "1 minute" }).click();
  await expect(idlePeriod).toHaveText("1 minute");
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Idle Customer");

  // A minute with no input, and no restart in between.
  const idleFrom = Date.now();
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible({ timeout: 90_000 });
  expect(Date.now() - idleFrom).toBeGreaterThan(45_000);
  expect(await page.locator("body").innerText()).not.toContain("Idle Customer");
  const status = await page.evaluate(() => fetch("/api/rpc/customers.listCustomers", { method: "POST", body: "{}" }).then((r) => r.status));
  expect(status).toBe(423);

  await app.close();
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await goTo(page, "/settings/organization");
  await expect(page.getByRole("combobox", { name: "Idle period" })).toHaveText("1 minute");
});

test("customers are listed, created and edited, and a stale save in a second window is refused", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Customers Test.korvin"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Two Window Customer");

  const opened = app.waitForEvent("window");
  await clickMenu(app, "new-window");
  const second = await opened;
  await goTo(second, "/operations/customers");
  await second.getByRole("button", { name: EDIT }).first().click();
  const staleDialog = second.getByRole("dialog", { name: "Edit Customer" });
  await staleDialog.getByLabel(/full name/i).fill("Stale Change");

  // The first window saves a newer change while the second still edits version 1.
  await page.getByRole("button", { name: EDIT }).first().click();
  const dialog = page.getByRole("dialog", { name: "Edit Customer" });
  await dialog.getByLabel(/full name/i).fill("Newer Change");
  await dialog.getByRole("button", { name: "Update Customer" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Newer Change").first()).toBeVisible();

  await staleDialog.getByRole("button", { name: "Update Customer" }).click();
  await expect(second.getByRole("alertdialog")).toContainText(
    "This record changed elsewhere. Your unsaved changes were kept for review.",
  );

  const stored = await page.evaluate(() =>
    fetch("/api/rpc/customers.listCustomers", { method: "POST", body: "{}" }).then((r) => r.json()),
  );
  expect(stored.map((c: { fullName: string }) => c.fullName)).toEqual(["Newer Change"]);
});

test("opening another business file closes everything from the previous one", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const first = join(space.dir, "First.korvin");
  const second = join(space.dir, "Second.korvin");
  await createBusinessFile(app, page, first);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Only In First");
  const opened = app.waitForEvent("window");
  await clickMenu(app, "new-window");
  await opened;
  expect(app.windows()).toHaveLength(2);

  await clickMenu(app, "lock");
  await page.getByRole("button", { name: "Create a new business file" }).click();
  await createBusinessFile(app, page, second);
  expect(app.windows()).toHaveLength(1);
  await goTo(page, "/operations/customers");
  await expect(page.getByText("No customers yet")).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("Only In First");

  await answerOpenDialog(app, first);
  await clickMenu(app, "open-business-file");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.getByText("First", { exact: true })).toBeVisible();
  await unlock(page);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();
  await goTo(page, "/operations/customers");
  await expect(page.getByText("Only In First").first()).toBeVisible();
});

test("renderers are isolated and sandboxed, and API calls reach the service only through the app protocol", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await createBusinessFile(app, page, join(space.dir, "Security Test.korvin"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Port Check Customer");

  // getLastWebPreferences (missing from Electron's typings) reports what each window runs with.
  const preferences = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) =>
      (w.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> }).getLastWebPreferences(),
    ),
  );
  for (const p of preferences) {
    expect(p).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false });
  }
  expect(await page.evaluate(() => [typeof (window as never as { require?: unknown }).require, typeof (window as never as { process?: unknown }).process])).toEqual([
    "undefined",
    "undefined",
  ]);

  const api = requests.filter((url) => url.includes("/api/"));
  expect(api.length).toBeGreaterThan(0);
  expect(api.filter((url) => !url.startsWith("app://korvin/api/"))).toEqual([]);
  expect(requests.filter((url) => !url.startsWith("app://korvin/"))).toEqual([]);

  // No process of the app listens on TCP, apart from the two debugging ports
  // Playwright's launcher itself opens in the main process.
  const metrics = await app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type })));
  const main = metrics.find((m) => m.type === "Browser")!.pid;
  const listening = (pid: number) =>
    execFileSync("lsof", ["-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-p", String(pid)], { encoding: "utf8" })
      .split("\n")
      .slice(1)
      .filter(Boolean);
  const safeListening = (pid: number) => {
    try {
      return listening(pid);
    } catch {
      return []; // lsof exits 1 when the process has no listening socket
    }
  };
  expect(metrics.some((m) => m.type === "Utility")).toBe(true);
  for (const { pid, type } of metrics) {
    if (type !== "Browser") expect(safeListening(pid), `${type} ${pid}`).toEqual([]);
  }
  const debugPorts = [
    await app.evaluate(() => String(process.debugPort)), // Node inspector
    readFileSync(join(space.userData, "DevToolsActivePort"), "utf8").split("\n")[0], // Chromium DevTools
  ];
  const mainPorts = safeListening(main).map((line) => line.match(/:(\d+) \(LISTEN\)/)?.[1]);
  expect(mainPorts.filter((port) => !debugPorts.includes(port!))).toEqual([]);
});

test("a browser-style download opens a native save dialog and writes only where the person chose", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Export Test.korvin"));
  const downloads = join(space.dir, "downloads");
  await app.evaluate(({ app }, dir) => app.setPath("downloads", dir), downloads);
  const download = (name: string) =>
    page.evaluate((fileName) => {
      // The Blob + anchor download every export in the app uses (csv-export.ts).
      const url = URL.createObjectURL(new Blob(["Name\r\nExported Customer\r\n"], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, name);

  const chosen = join(space.dir, "chosen", "customers.csv");
  await import("node:fs/promises").then(({ mkdir }) => mkdir(join(space.dir, "chosen")));
  await answerSaveDialog(app, chosen);
  await download("customers.csv");
  await expect.poll(() => existsSync(chosen)).toBe(true);
  await expect.poll(() => readFileSync(chosen, "utf8")).toBe("Name\r\nExported Customer\r\n");

  // Cancelling the dialog writes nothing anywhere.
  await answerSaveDialog(app, undefined);
  await download("cancelled.csv");
  await page.waitForTimeout(1_000);
  expect(existsSync(downloads) ? readdirSync(downloads) : []).toEqual([]);
  expect(readdirSync(join(space.dir, "chosen"))).toEqual(["customers.csv"]);
});
