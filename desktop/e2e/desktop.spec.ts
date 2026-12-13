// The desktop app driven through Playwright's Electron launcher. With
// KLEAF_APP set they drive the packaged test build (Seam 3).
import { expect, test, type ElectronApplication, type Page, type Request } from "@playwright/test";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  addCustomer,
  answerBackupFolderStep,
  answerOpenDialog,
  answerSaveDialog,
  appProcesses,
  chooseBusinessCountry,
  clickMenu,
  createBusinessFile,
  goTo,
  holdToConfirm,
  internetSockets,
  launch,
  PASSPHRASE,
  recordErrorBoxes,
  rpc,
  startAgain,
  storePreference,
  unlock,
  workspace,
} from "./app";
import { interpolate, LANGUAGES, type Language } from "../../src/shared/i18n-core";
import { de } from "../../src/lib/translations/de";
import { en } from "../../src/lib/translations/en";
import { es } from "../../src/lib/translations/es";
import { fr } from "../../src/lib/translations/fr";
import { it as italian } from "../../src/lib/translations/it";
import presetFile from "../../data/country-presets.json" with { type: "json" };
import { APP_ORIGIN } from "../layout.mjs";

const EDIT = "Edit customer";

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
  const path = join(space.dir, "Acme Workshop.kleaf");

  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();
  await chooseBusinessCountry(page, "Greece");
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

  await answerBackupFolderStep(app, page);
  expect(readdirSync(path).sort()).toEqual(expect.arrayContaining(["business.db", "key-envelope.json"]));
});

test("unlock refuses a wrong passphrase clearly, then opens with the passphrase and with the recovery key", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const path = join(space.dir, "Unlock Test.kleaf");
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
  await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);

  await clickMenu(app, "lock");
  await page.getByRole("button", { name: "Use the recovery key instead" }).click();
  await page.getByLabel("Recovery key", { exact: true }).fill(recoveryKey.toLowerCase());
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);
});

test("lock clears the query cache and every open dialog, shows no records, and fetches fresh after unlock", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Lock Test.kleaf"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Saved Before Lock");

  // An open dialog with an unsaved draft.
  await page.getByRole("button", { name: "Add customer" }).first().click();
  await page.getByRole("dialog", { name: "Add customer" }).getByLabel(/full name/i).fill("Unsaved Draft");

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
    await createBusinessFile(app, page, join(space.dir, "Power Test.kleaf"));
    await goTo(page, "/operations/customers");
    await addCustomer(page, "Seen Before Sleep");

    await app.evaluate(({ powerMonitor }, name) => void powerMonitor.emit(name), event);
    await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
    expect(await page.evaluate(() => document.body.innerHTML.includes("Seen Before Sleep"))).toBe(false);
    await expect(rpc(page, "customers.listCustomers")).rejects.toThrow("customers.listCustomers: 423");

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
  await createBusinessFile(app, page, join(space.dir, "Idle Test.kleaf"));
  await goTo(page, "/settings/organization?tab=security");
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
  await expect(rpc(page, "customers.listCustomers")).rejects.toThrow("customers.listCustomers: 423");

  await app.close();
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await goTo(page, "/settings/organization?tab=security");
  await expect(page.getByRole("combobox", { name: "Idle period" })).toHaveText("1 minute");
});

test("customers are listed, created and edited, and a stale save in a second window is refused", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Customers Test.kleaf"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Two Window Customer");

  const opened = app.waitForEvent("window");
  await clickMenu(app, "new-window");
  const second = await opened;
  await goTo(second, "/operations/customers");
  await second.getByRole("button", { name: EDIT }).first().click();
  const staleDialog = second.getByRole("dialog", { name: "Edit customer" });
  await staleDialog.getByLabel(/full name/i).fill("Stale Change");

  // The first window saves a newer change while the second still edits version 1.
  await page.getByRole("button", { name: EDIT }).first().click();
  const dialog = page.getByRole("dialog", { name: "Edit customer" });
  await dialog.getByLabel(/full name/i).fill("Newer Change");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Newer Change").first()).toBeVisible();

  await staleDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(second.getByRole("alertdialog")).toContainText(
    "This record changed elsewhere. Your unsaved changes were kept for review.",
  );

  const stored = await rpc(page, "customers.listCustomers");
  expect(stored.map((c: { fullName: string }) => c.fullName)).toEqual(["Newer Change"]);
});

/**
 * Watches the requests `page` makes from now on. Every page load syncs the window's Needs attention
 * items: a notification write, announced to every window, that refreshes each bell. That is a change,
 * not a poll. `goToSettled` waits until the current page's sync and the bell read sent after it have
 * answered, loads `path`, and waits for the same there, so nothing of either load is still to come.
 */
function requestsOf(page: Page) {
  const calls: Request[] = [];
  const done = new Set<Request>();
  page.on("request", (request) => calls.push(request));
  page.on("requestfinished", (request) => done.add(request));
  page.on("requestfailed", (request) => done.add(request));
  const settled = () => {
    const urls = calls.map((request) => request.url());
    const sync = urls.lastIndexOf(`${APP_ORIGIN}/api/rpc/notifications.syncAttention`);
    return sync >= 0 && urls.lastIndexOf(`${APP_ORIGIN}/api/rpc/notifications.unreadCount`) > sync && calls.every((request) => done.has(request));
  };
  async function goToSettled(path: string) {
    await expect.poll(settled).toBe(true);
    calls.length = 0;
    await goTo(page, path);
    await expect.poll(settled).toBe(true);
  }
  return { calls, goToSettled };
}

test("saving a customer in one window refreshes the customer list in another, without polling or a reload", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const first = requestsOf(page);
  await createBusinessFile(app, page, join(space.dir, "Refresh Test.kleaf"));
  await first.goToSettled("/operations/customers");
  const opened = app.waitForEvent("window");
  await clickMenu(app, "new-window");
  const second = await opened;
  const { calls, goToSettled } = requestsOf(second);
  await goToSettled("/operations/customers");
  await expect(second.getByText("No customers yet")).toBeVisible();
  await second.evaluate(() => ((window as never as { sameDocument: boolean }).sameDocument = true));

  // Left alone, the second window asks the service for nothing: there is no poll.
  calls.length = 0;
  await second.waitForTimeout(3_000);
  expect(calls).toEqual([]);

  await addCustomer(page, "Seen In Both Windows");
  await expect(second.getByText("Seen In Both Windows").first()).toBeVisible();
  expect(calls.map((request) => request.url())).toContain(`${APP_ORIGIN}/api/rpc/customers.listCustomers`);
  expect(await second.evaluate(() => (window as never as { sameDocument?: boolean }).sameDocument)).toBe(true);
});

test("opening another business file closes everything from the previous one", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const first = join(space.dir, "First.kleaf");
  const second = join(space.dir, "Second.kleaf");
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

test("a business file named on the command line opens locked, at launch and in the running app, and anything else is refused", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const first = join(space.dir, "First.kleaf");
  const second = join(space.dir, "Second.kleaf");
  await createBusinessFile(app, page, first);
  await clickMenu(app, "lock");
  await page.getByRole("button", { name: "Create a new business file" }).click();
  await createBusinessFile(app, page, second); // the last one opened: a plain start shows it
  await app.close();

  ({ app, page } = await launch(space.userData, {}, [first]));
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.getByText("First", { exact: true })).toBeVisible();

  const errorBoxes = await recordErrorBoxes(app);
  startAgain(space.userData, [second]);
  await expect(page.getByText("Second", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();

  const photos = join(space.dir, "Holiday photos");
  mkdirSync(photos);
  startAgain(space.userData, [photos]);
  await expect.poll(errorBoxes).toEqual([{ title: "This is not a business file", content: expect.stringContaining(photos) }]);
  await expect(page.getByText("Second", { exact: true })).toBeVisible(); // still the one it had
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);
});

test("the shell's own dialogs speak the interface language", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await storePreference(page, "language", "el");
  await page.reload(); // the window reports its language to the shell as it loads

  const errorBoxes = await recordErrorBoxes(app);
  const photos = join(space.dir, "Holiday photos");
  mkdirSync(photos);
  startAgain(space.userData, [photos]);
  await expect.poll(errorBoxes).toEqual([{ title: "Αυτό δεν είναι αρχείο επιχείρησης", content: expect.stringContaining(photos) }]);
});

test("renderers are isolated and sandboxed, and API calls reach the service only through the app protocol", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await createBusinessFile(app, page, join(space.dir, "Security Test.kleaf"));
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
  expect(api.filter((url) => !url.startsWith(`${APP_ORIGIN}/api/`))).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(`${APP_ORIGIN}/`))).toEqual([]);

  // No process of the app listens on TCP, apart from the two debugging ports
  // Playwright's launcher itself opens in the main process.
  const processes = await appProcesses(app);
  const main = processes.find((p) => p.type === "Browser")!.pid;
  const ports = (pid: number) => internetSockets([pid], { listening: true }).map((socket) => socket.split(":").at(-1)!);
  expect(processes.some((p) => p.type === "Utility")).toBe(true);
  for (const { pid, type } of processes) {
    if (type !== "Browser") expect(ports(pid), `${type} ${pid}`).toEqual([]);
  }
  const debugPorts = [
    await app.evaluate(() => String(process.debugPort)), // Node inspector
    readFileSync(join(space.userData, "DevToolsActivePort"), "utf8").split("\n")[0], // Chromium DevTools
  ];
  expect(ports(main).filter((port) => !debugPorts.includes(port))).toEqual([]);
});

test("a browser-style download opens a native save dialog and writes only where the person chose", async () => {
  let page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Export Test.kleaf"));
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
  const answered = await answerSaveDialog(app, undefined);
  await download("cancelled.csv");
  await expect.poll(answered).toBe(1);
  expect(existsSync(downloads) ? readdirSync(downloads) : []).toEqual([]);
  expect(readdirSync(join(space.dir, "chosen"))).toEqual(["customers.csv"]);
});

test("customers are imported from a CSV file in the window, shown in History and removed by undoing the import", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Import Test.kleaf"));
  await goTo(page, "/operations/customers");

  // With no customers yet, the empty list offers Import too: the first is the page head's.
  await page.getByRole("button", { name: "Import" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import customers" });
  await dialog.getByLabel("File").setInputFiles({
    name: "clients.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("\uFEFFFull Name;Email;Country\nImported Anna;anna@example.com;GR\nImported Bertil;;SE\n"),
  });
  await expect(dialog.getByRole("combobox", { name: "Country *" })).toHaveText("Country");
  await dialog.getByRole("button", { name: "Preview" }).click();
  await expect(dialog.getByText("Customers to import: 2")).toBeVisible();
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Imported Bertil").first()).toBeVisible();

  await goTo(page, "/operations/history");
  await expect(page.getByText("Customer import").first()).toBeVisible();
  await expect(page.getByText("Desktop app").first()).toBeVisible();
  await page.getByRole("button", { name: "Reverse" }).first().click();
  await holdToConfirm(page.getByRole("alertdialog", { name: "Reverse action?" }).getByRole("button", { name: "Hold to reverse" }));
  await expect(page.getByText("Action reversed").first()).toBeVisible();
  const listed = await rpc(page, "customers.listCustomers");
  expect(listed).toEqual([]);
});

test("a customer's avatar is added, shown in the list and the detail view, and survives lock and restart", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Avatar Test.kleaf"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Avatar Customer");
  const [{ publicId }] = await rpc(page, "customers.listCustomers");
  const detail = `/operations/customers/customer/${publicId}`;
  // Radix renders an avatar's <img> only once its bytes have loaded.
  const avatar = (p: Page) => p.getByRole("img", { name: "Avatar Customer" }).first();
  const servedChecksum = (p: Page) =>
    avatar(p).evaluate(async (img: HTMLImageElement) => {
      const bytes = await fetch(img.src).then((r) => r.arrayBuffer());
      return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16)).join("");
    });

  await goTo(page, detail);
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#1f6feb";
    ctx.fillRect(0, 0, 96, 96);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByRole("button", { name: "Change profile photo" }).click();
  await page.getByRole("menuitem", { name: "Update" }).click();
  const dialog = page.getByRole("dialog", { name: "Profile photo" });
  await dialog.locator('input[type="file"]').setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await dialog.getByRole("button", { name: "Save photo" }).click();
  await expect(dialog).toBeHidden();

  await page.reload(); // the detail view shows the stored file, not the dialog's local preview
  await expect(avatar(page)).toHaveAttribute("src", /^\/api\/files\/[\w-]+$/);
  const checksum = await servedChecksum(page);
  await goTo(page, "/operations/customers");
  await expect(avatar(page)).toBeVisible();

  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Avatar Customer" })).toHaveCount(0);
  await unlock(page);
  await expect(avatar(page)).toBeVisible();

  await app.close();
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await goTo(page, "/operations/customers");
  await expect(avatar(page)).toBeVisible();
  await goTo(page, detail);
  await expect(avatar(page)).toBeVisible();
  expect(await servedChecksum(page)).toBe(checksum);
});

// The text of every text node under `selector`, in document order, apart from
// text marked as another language (the picker's language names). Text nodes
// rather than innerText, which would apply CSS uppercasing.
const texts = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent!.trim();
      if (text && !walker.currentNode.parentElement!.closest("body [lang]")) out.push(text);
    }
    return out;
  });

const keysByEnglishText = new Map<string, string[]>();
for (const [key, text] of Object.entries(en)) {
  keysByEnglishText.set(text, [...(keysByEnglishText.get(text) ?? []), key]);
}
// Keys with {{slots}} as patterns, so shown text with its values filled in still finds its key.
const slottedKeys = Object.keys(en)
  .filter((key) => key.includes("{{"))
  .map((key) => ({ key, pattern: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\{(\w+)\}\}/g, "(?<$1>.+?)")}$`) }));
const slotted = (text: string, table: Record<string, string>) => {
  for (const { key, pattern } of slottedKeys) {
    const values = pattern.exec(text)?.groups;
    if (values) return [interpolate(table[key] ?? key, values)];
  }
  return undefined;
};

// A period the app words through Intl rather than a key ("15 minutes", "1 hour"),
// as `lang` words it.
const periodIn = (text: string, lang: string) => {
  const match = /^(\d+) (minute|hour)s?$/.exec(text);
  return match && new Intl.NumberFormat(lang, { style: "unit", unit: match[2], unitDisplay: "long" }).format(Number(match[1]));
};

// A business format locale label worded through Intl.DisplayNames ("Greek (Greece)"),
// as `lang` words it.
const LOCALE_NAMES_EN = new Intl.DisplayNames(["en"], { type: "language", languageDisplay: "standard" });
const LOCALE_BY_EN = new Map<string, string>();
for (const code of ["en-US", ...(Object.values(presetFile.presets) as { locale?: { locale?: string } }[]).map((p) => p.locale?.locale)]) {
  if (!code) continue;
  const label = LOCALE_NAMES_EN.of(code);
  if (label) LOCALE_BY_EN.set(label, code);
}
const localeIn = (text: string, lang: string) => {
  const code = LOCALE_BY_EN.get(text);
  return code ? new Intl.DisplayNames([lang], { type: "language", languageDisplay: "standard" }).of(code) : undefined;
};

// A country preset's official terms (its tax ID's and business registry's names)
// are data, not UI text: they show in the interface language where the preset
// words them, else in English, else in its own (pickWording).
// By English wording; presets that share one keep each its own label.
type Term = { label: Record<string, string> } | undefined;
const presetTerms = new Map<string, Record<string, string>[]>();
for (const preset of Object.values(presetFile.presets) as { taxId?: Term; businessRegistry?: { number: Term; office: Term } }[]) {
  for (const term of [preset.taxId, preset.businessRegistry?.number, preset.businessRegistry?.office]) {
    if (term) presetTerms.set(term.label.en, [...(presetTerms.get(term.label.en) ?? []), term.label]);
  }
}
// A preset term as `lang` shows it: the same rule as labelOf in src/lib/tax-id-warning.ts (pickWording).
const termIn = (label: Record<string, string>, lang: string) => label[lang] ?? label.en ?? Object.values(label)[0];

// Where `shown` differs from the English texts as `table` translates them: each
// English UI string must appear as its translation, a period or locale as Intl words it in
// `lang`, a preset term in `lang` where its preset words it (else its own), and anything else
// (names, numbers, shortcuts) as it is.
const untranslated = (english: string[], shown: string[], table: Record<string, string>, lang: string) =>
  english.flatMap((text, i) => {
    const expected = keysByEnglishText.has(text)
      ? keysByEnglishText.get(text)!.map((key) => table[key] ?? key)
      : (presetTerms.get(text)?.map((label) => termIn(label, lang)) ??
          slotted(text, table) ?? [periodIn(text, lang) ?? localeIn(text, lang) ?? table[text] ?? text]);
    return expected.includes(shown[i]) ? [] : [{ english: text, expected, shown: shown[i] ?? null }];
  });

test("each new language translates navigation and settings with no English left, and survives a restart", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Languages.kleaf"));
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  const preferencesTexts = () => texts(page, '[role="dialog"][data-state="open"]');
  const englishPreferences = await preferencesTexts();
  await page.keyboard.press("Escape");
  const englishNavigation = await texts(page, "aside");
  await goTo(page, "/settings/organization");
  await expect(page.getByRole("heading", { name: "Business profile" })).toBeVisible();
  const englishSettings = await texts(page, "main");
  // Enough UI strings that "nothing left in English" says something.
  const uiStrings = [...englishPreferences, ...englishNavigation, ...englishSettings].filter((text) =>
    keysByEnglishText.has(text),
  );
  expect(uiStrings.length).toBeGreaterThan(40);

  const tables: [Language, Record<string, string>][] = [
    ["de", de],
    ["fr", fr],
    ["es", es],
    ["it", italian],
  ];
  let current: Record<string, string> = en;
  for (const [lang, table] of tables) {
    await page.getByRole("button", { name: current["Preferences"], exact: true }).click();
    await page.getByRole("combobox", { name: current["Language"], exact: true }).click();
    await page.getByRole("option", { name: new RegExp(`^${LANGUAGES[lang].name}`) }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);

    expect(untranslated(englishPreferences, await preferencesTexts(), table, lang), `${lang} preferences`).toEqual([]);
    await page.keyboard.press("Escape");
    expect(untranslated(englishNavigation, await texts(page, "aside"), table, lang), `${lang} navigation`).toEqual([]);
    await goTo(page, "/settings/organization");
    await expect(page.getByRole("heading", { name: table["Business profile"] })).toBeVisible();
    expect(untranslated(englishSettings, await texts(page, "main"), table, lang), `${lang} settings`).toEqual([]);

    await app.close();
    ({ app, page } = await launch(space.userData, {}, [], { keepLanguage: true }));
    await expect(page.getByRole("heading", { name: table["Unlock your business file"] })).toBeVisible();
    await page.getByLabel(table["Passphrase"], { exact: true }).fill(PASSPHRASE);
    await page.getByRole("button", { name: table["Unlock"] }).click();
    await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);
    expect(untranslated(englishNavigation, await texts(page, "aside"), table, lang), `${lang} after restart`).toEqual([]);
    current = table;
  }
});
