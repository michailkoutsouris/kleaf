import { _electron as electron, expect, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { RpcResult } from "../../service/src/routes/registry";
import type { RpcArgsOf } from "../../src/shared/rpc-schemas";
import { DESKTOP_GLOBAL, type DesktopCall, type DesktopCalls } from "../../src/shared/desktop-contract";
import { preferenceKey, type PreferenceName, type PreferenceValue } from "../../src/shared/preferences";
import type { RpcName } from "../../src/shared/rpc-catalogue";
import { PASSPHRASE } from "../../service/tests/passphrase";
import { harnessEnv, SHELL_ENV } from "../env";
import { APP_ORIGIN, BUILD } from "../layout.mjs";
import { SETTINGS_FILE_NAME, type DesktopSettings } from "../settings";

export { SAMPLE_PASSPHRASE } from "../../service/src/local/sample-passphrase";

/** The unpackaged app's entry: this checkout's build, or another one's (KLEAF_MAIN, e.g. an older version). */
const SERVICE_DIR = fileURLToPath(new URL("../../service", import.meta.url));
const MAIN = harnessEnv("main") || fileURLToPath(new URL(`../../${BUILD.main}`, import.meta.url));
/**
 * The packaged test build's executable, when the suite drives it (Seam 3);
 * otherwise the unpackaged app from the repository.
 */
export const PACKAGED = harnessEnv("app") ?? null;
export { PASSPHRASE };
/**
 * Chromium switches for the test machine, not the app (KLEAF_TEST_SWITCHES, space-separated):
 * CI's Windows runners have a 1024-pixel screen, too narrow for the desktop layout the tests use.
 */
const TEST_SWITCHES = harnessEnv("testSwitches")?.split(" ").filter(Boolean) ?? [];

/** A temp folder for one test: the app's user data and the business files. */
export async function workspace() {
  const dir = await mkdtemp(join(tmpdir(), "kleaf-desktop-"));
  // Windows releases a killed process's file handles a moment after it exits.
  const cleanup = () => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  return { dir, userData: join(dir, "user-data"), cleanup };
}

/**
 * Launches the app (packaged or not) on `userData`, with extra Chromium
 * `switches`, and returns its first window, in English unless `keepLanguage`
 * leaves the remembered language alone. The update check is on by default in
 * the app; here it starts off (`updates` turns it on, for a test's local fake
 * release feed), so the suite reaches nothing: CI runs it with all outbound
 * traffic blocked. A setting the person changed in an earlier launch stays.
 */
export async function launch(
  userData: string,
  env: Record<string, string> = {},
  switches: string[] = [],
  { keepLanguage = false, updates }: { keepLanguage?: boolean; updates?: boolean } = {},
) {
  await seedSettings(userData, (saved) => ({ ...saved, updateCheck: updates ?? saved.updateCheck ?? false }));
  const app = await electron.launch({
    // The packaged app loads only its own ASAR archive, and keeps the Chromium sandbox on Linux too.
    ...(PACKAGED ? { executablePath: PACKAGED, args: [...TEST_SWITCHES, ...switches], chromiumSandbox: true } : { args: [MAIN, ...switches] }),
    // Hidden windows, so a run doesn't take over the screen; KLEAF_FOREGROUND=1 shows them.
    env: {
      ...process.env,
      [SHELL_ENV.userDataDir]: userData,
      ...(harnessEnv("foreground") === "1" ? {} : { [SHELL_ENV.backgroundWindows]: "1" }),
      ...env,
    },
  });
  const page = await app.firstWindow();
  // The tests read English text; the language choice lives on this computer.
  if (!keepLanguage && (await storedPreference(page, "language")) !== "en") {
    await storePreference(page, "language", "en");
    await page.reload();
  }
  return { app, page };
}

/** A preference as the window stored it (src/shared/preferences.ts), null when it was never set. */
export const storedPreference = <Name extends PreferenceName>(page: Page, name: Name) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as unknown);
  }, preferenceKey(name)) as Promise<PreferenceValue<Name> | null>;

/** Stores a preference the way the window does; null forgets it. Takes effect when the page next reads it. */
export const storePreference = <Name extends PreferenceName>(page: Page, name: Name, value: PreferenceValue<Name>) =>
  page.evaluate(
    ([key, raw]) => (raw === null ? localStorage.removeItem(key) : localStorage.setItem(key, raw)),
    [preferenceKey(name), value === null ? null : JSON.stringify(value)] as const,
  );

/**
 * Starts the app again on `userData` with `args`, as the file manager or a
 * terminal would while it runs: the new start hands its command line to the
 * running app and quits.
 */
export function startAgain(userData: string, args: string[]) {
  const [command, ...before] = PACKAGED ? [PACKAGED] : [createRequire(import.meta.url)("electron") as string, MAIN];
  const run = spawnSync(command, [...before, ...args], {
    env: { ...process.env, [SHELL_ENV.userDataDir]: userData },
    timeout: 60_000,
  });
  if (run.status !== 0) throw new Error(`The second start exited with ${run.status ?? run.signal}: ${run.stderr}`);
}

/** Records the native error boxes the app shows from now on (titles and text) instead of showing them. */
export async function recordErrorBoxes(app: ElectronApplication) {
  await app.evaluate(({ dialog }) => {
    const shown: Array<{ title: string; content: string }> = [];
    (globalThis as { errorBoxes?: typeof shown }).errorBoxes = shown;
    dialog.showErrorBox = (title, content) => void shown.push({ title, content });
  });
  return () => app.evaluate(() => (globalThis as { errorBoxes?: unknown[] }).errorBoxes);
}

/** Changes desktop-settings.json, the app's settings on this computer, before a launch. */
async function seedSettings(userData: string, change: (saved: DesktopSettings) => DesktopSettings) {
  const file = join(userData, SETTINGS_FILE_NAME);
  await mkdir(userData, { recursive: true });
  const saved = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
  await writeFile(file, JSON.stringify(change(saved)));
}

/**
 * Makes the next native save dialog (business file or download) answer
 * `filePath`. Returns how many times a save dialog has been answered since,
 * so a test of a cancelled save knows the app got that far.
 */
export async function answerSaveDialog(app: ElectronApplication, filePath: string | undefined) {
  await app.evaluate(({ dialog }, chosen) => {
    const state = globalThis as { saveDialogsAnswered?: number };
    state.saveDialogsAnswered = 0;
    const answer = () => void (state.saveDialogsAnswered! += 1);
    dialog.showSaveDialog = (async () => (answer(), { canceled: !chosen, filePath: chosen ?? "" })) as never;
    dialog.showSaveDialogSync = (() => (answer(), chosen)) as never;
  }, filePath);
  return () => app.evaluate(() => (globalThis as { saveDialogsAnswered?: number }).saveDialogsAnswered);
}

/** Makes the next native open dialog answer `folder`. */
export async function answerOpenDialog(app: ElectronApplication, folder: string) {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as never;
  }, folder);
}

/** Clicks an item of the application menu by its id, as the person would. */
export async function clickMenu(app: ElectronApplication, id: string) {
  await app.evaluate(({ Menu }, itemId) => Menu.getApplicationMenu()!.getMenuItemById(itemId)!.click(), id);
}

/**
 * Setup's business-country step: chooses `country` by its English name and,
 * for a preset with no currency of its own (Other), the business `currency`.
 */
export async function chooseBusinessCountry(page: Page, country: string, currency?: string) {
  const firstIntro = page.getByRole("button", { name: "Give the router a break" });
  await expect(firstIntro.or(page.getByRole("combobox", { name: "Business country" }))).toBeVisible();
  if (await firstIntro.isVisible()) {
    await firstIntro.click();
    await page.getByRole("button", { name: "Skip my imaginary signup" }).click();
    await page.getByRole("button", { name: "Invoices first, source code later" }).click();
  }
  const combobox = page.getByRole("combobox", { name: "Business country" });
  // Opened from the keyboard: a list opened by a pointer press ignores the next pointer release near
  // that spot, and when its own release reached a throttled hidden window late, that next release
  // was the click on the country, which then chose nothing (seen once on the macOS arm64 runner).
  await combobox.press("Enter");
  await page.getByRole("option", { name: country, exact: true }).click();
  await expect(combobox).toContainText(country);
  if (currency) {
    await page.getByRole("combobox", { name: "Business currency" }).click();
    await page.getByPlaceholder("Search currency").fill(currency);
    await page.getByRole("option", { name: new RegExp(`^${currency}\\b`) }).click();
  }
  await page.getByRole("button", { name: "Continue" }).click();

}

/**
 * First run: creates a business file at `path` in `country` (Greece unless
 * given, with `currency` for Other) and returns its recovery key, ending in
 * the app. Setup's backup-folder step is answered with `backupFolder`, or skipped.
 */
export async function createBusinessFile(
  app: ElectronApplication,
  page: Page,
  path: string,
  backupFolder?: string,
  { country = "Greece", currency }: { country?: string; currency?: string } = {},
) {
  const step = page.getByRole("heading", { name: /^(Your router can take the day off\.|Choose your business country|Create your business file)$/ });
  await expect(step).toBeVisible();
  // An older version (the install-over test's first phase) has no business-country step, and its heading is not the page's first.
  if ((await step.textContent()) !== "Create your business file") await chooseBusinessCountry(page, country, currency);
  await expect(page.getByRole("heading", { name: "Create your business file" })).toBeVisible();
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Repeat the passphrase").fill(PASSPHRASE);
  await answerSaveDialog(app, path);
  await page.getByRole("button", { name: "Create business file" }).click();

  const key = page.getByLabel("Recovery key", { exact: true });
  await expect(key).toHaveText(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){13}$/);
  const recoveryKey = (await key.textContent())!;
  await page.getByLabel("I have stored my recovery key somewhere safe").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await answerBackupFolderStep(app, page, backupFolder);
  return recoveryKey;
}

/** Setup's backup-folder step: chooses `folder`, or "Not now", ending on the dashboard. */
export async function answerBackupFolderStep(app: ElectronApplication, page: Page, folder?: string) {
  await expect(page.getByRole("heading", { name: "Choose a backup folder" })).toBeVisible();
  if (folder) {
    await answerOpenDialog(app, folder);
    await page.getByRole("button", { name: "Choose backup folder" }).click();
  } else {
    await page.getByRole("button", { name: "Not now" }).click();
  }
  await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);
}

export async function unlock(page: Page, passphrase = PASSPHRASE) {
  // A lock reloads the window: type once the reloaded document has loaded and the
  // unlock screen's entrance has played, so nothing re-renders under the typing.
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await page.waitForLoadState("load");
  await animationsSettled(page);
  const field = page.getByLabel("Passphrase", { exact: true });
  await field.fill(passphrase);
  await expect(field).toHaveValue(passphrase);
  await page.getByRole("button", { name: "Unlock" }).click();
}

/** Adds a customer through the customers page's dialog. */
export async function addCustomer(page: Page, fullName: string) {
  await page.getByRole("button", { name: "Add customer" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add customer" });
  await dialog.getByLabel(/full name/i).fill(fullName);
  await dialog.getByRole("button", { name: "Add customer" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(fullName).first()).toBeVisible();
}

export async function goTo(page: Page, path: string) {
  await page.goto(`${APP_ORIGIN}${path}`);
}

/** Chooses the business currency (an ISO 4217 code) in Settings and saves it if it changed. */
export async function setBusinessCurrency(page: Page, code: string) {
  await goTo(page, "/settings/organization");
  const picker = page.getByRole("combobox", { name: "Business currency" });
  await expect(picker).toContainText(/\b[A-Z]{3}\b/); // the saved settings fill the form first: a code, not the placeholder
  await picker.click();
  await page.getByPlaceholder("Search currency").fill(code);
  await page.getByRole("option", { name: new RegExp(`^${code}\\b`) }).click();
  // Save stays disabled when the file already uses that currency: nothing to save then.
  const save = page.getByRole("button", { name: "Save Financial settings" });
  if (!(await save.isEnabled())) return;
  await save.click();
  await expect(page.getByText("Financial settings updated").first()).toBeVisible();
}

/** The process ids of the app: the main process, Chromium's and the local service's. */
export const appProcesses = (app: ElectronApplication) =>
  app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type })));

/**
 * "<protocol> <address>" for each end of every internet socket the processes
 * `pids` hold (only listening TCP sockets with `listening`): lsof on macOS and
 * Linux, netstat on Windows. A socket bound to every interface reads `*:<port>`.
 */
export function internetSockets(pids: number[], { listening = false } = {}): string[] {
  if (process.platform === "win32") {
    const wanted = new Set(pids.map(String));
    const sockets: string[] = [];
    for (const line of execFileSync("netstat", ["-ano"], { encoding: "utf8" }).split(/\r?\n/)) {
      const [protocol, local, remote, state, pid = state] = line.trim().split(/\s+/);
      if ((protocol !== "TCP" && protocol !== "UDP") || !wanted.has(pid)) continue;
      if (listening && (protocol !== "TCP" || state !== "LISTENING")) continue;
      for (const end of listening ? [local] : [local, remote]) {
        const address = end.replace(/^(0\.0\.0\.0|\[::\]):/, "*:");
        if (address !== "*:*" && address !== "*:0") sockets.push(`${protocol} ${address}`);
      }
    }
    return sockets;
  }
  const filter = listening ? ["-iTCP", "-sTCP:LISTEN"] : ["-i"];
  // lsof exits 1 when no process has such a socket.
  const out = spawnSync("lsof", ["-nP", "-a", ...filter, "-p", pids.join(","), "-F", "Pn"], { encoding: "utf8" }).stdout;
  const sockets: string[] = [];
  let protocol = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("P")) protocol = line.slice(1);
    // `*:*` is a socket with no address and no port yet: it has sent and received nothing (as on Windows above).
    if (line.startsWith("n")) for (const end of line.slice(1).split("->")) if (end !== "*:*") sockets.push(`${protocol} ${end}`);
  }
  return sockets;
}

/** The id of the one customer named `fullName`, from the service. */
export async function customerId(page: Page, fullName: string): Promise<string> {
  const customers = await rpc(page, "customers.listCustomers");
  return customers.find((c) => c.fullName === fullName)!.publicId;
}

/** Gives the customer an avatar (an attachment) through its detail page's dialog. */
export async function addAvatar(page: Page, publicId: string) {
  await goTo(page, `/operations/customers/customer/${publicId}`);
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext("2d")!;
    for (let x = 0; x < 96; x += 8) {
      ctx.fillStyle = `hsl(${x * 3}, 70%, 50%)`; // varied pixels, so the stored bytes are distinctive
      ctx.fillRect(x, 0, 8, 96);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByRole("button", { name: "Change profile photo" }).click();
  await page.getByRole("menuitem", { name: "Update" }).click();
  const dialog = page.getByRole("dialog", { name: "Profile photo" });
  await dialog.locator('input[type="file"]').setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await dialog.getByRole("button", { name: "Save photo" }).click();
  await expect(dialog).toBeHidden();
}

/** The stored bytes of the customer's avatar, as the app serves them (base64). */
export async function storedAvatar(page: Page, publicId: string): Promise<string> {
  const customer = await rpc(page, "customers.getCustomer", { id: publicId });
  if (!customer?.avatarUrl) throw new Error(`No avatar: ${JSON.stringify(customer)}`);
  return page.evaluate(async (url) => {
    const bytes = new Uint8Array((await fetch(url).then((r) => r.arrayBuffer())) as ArrayBuffer);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }, customer.avatarUrl);
}

export { recordMeasurements } from "../ci/measurements";

/**
 * Opens the database of a closed business file in the test process with its
 * raw key (as revealed in Settings), the way standard SQLCipher tools do,
 * through the service's own SQLite module.
 */
export function openBusinessDatabase(file: string, databaseKey: string) {
  const Database = createRequire(new URL("../../service/package.json", import.meta.url))("better-sqlite3");
  const db = new Database(file);
  db.pragma("cipher = 'sqlcipher'");
  db.pragma("legacy = 4");
  db.key(Buffer.from(`x'${databaseKey}'`));
  return db as {
    pragma(sql: string, options?: { simple: boolean }): unknown;
    prepare(sql: string): { run(...params: unknown[]): unknown; all(...params: unknown[]): unknown[] };
    close(): void;
  };
}

/** The raw database key, as Settings reveals it after the passphrase is typed again. */
export async function revealedKey(page: Page): Promise<string> {
  const { body } = await callDesktop(page, "revealKey", PASSPHRASE);
  if (!("databaseKey" in body)) throw new Error(`The key was not revealed: ${body.message}`);
  return body.databaseKey;
}

/** Calls the preload API in `page`, as the window does, typed by the contract. */
export function callDesktop<K extends DesktopCall>(page: Page, name: K, ...args: DesktopCalls[K][0]): Promise<DesktopCalls[K][1]> {
  type Api = Record<string, (...values: unknown[]) => unknown>;
  return page.evaluate(
    ([global, call, values]) => (window as unknown as Record<string, Api>)[global][call](...values),
    [DESKTOP_GLOBAL, name, args as unknown[]] as const,
  ) as Promise<DesktopCalls[K][1]>;
}

/**
 * Collects every failed API answer `page` gets (status 400 and up) whose URL
 * matches `urls`, as "<status> <url>": a spec ends with
 * `expect(failures).toEqual([])`, since any failed call is a fault.
 */
export function watchApiFailures(page: Page, urls: RegExp = /\/api\//): string[] {
  const failures: string[] = [];
  page.on("response", (response) => {
    if (urls.test(response.url()) && response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  return failures;
}

const callRpc = (page: Page, name: string, args: object) =>
  page.evaluate(
    async ({ name, args }) => {
      const response = await fetch(`/api/rpc/${name}`, { method: "POST", body: JSON.stringify(args) });
      if (!response.ok) throw new Error(`${name}: ${response.status} ${await response.text()}`);
      return response.json();
    },
    { name, args },
  );

/** The arguments an RPC takes, optional when it needs none. */
type ArgsOf<A> = Record<string, never> extends A ? [args?: A] : [args: A];

/**
 * Calls an RPC from the window, as the app's own client does, typed by the
 * catalogue: a renamed RPC or a changed argument fails the desktop typecheck.
 */
export const rpc = <N extends RpcName>(page: Page, name: N, ...[args]: ArgsOf<RpcArgsOf<N>>) =>
  callRpc(page, name, args ?? {}) as Promise<RpcResult<N>>;

/** Calls a mutating RPC from the window with a fresh clientMutationId, as every submit does. */
export const mutate = <N extends RpcName>(page: Page, name: N, ...[args]: ArgsOf<Omit<RpcArgsOf<N>, "clientMutationId">>) =>
  callRpc(page, name, { ...args, clientMutationId: crypto.randomUUID() }) as Promise<RpcResult<N>>;

/** Closes a dialog with Escape, pressed again when it came before the dialog could take it (a slow runner shows it a moment early). */
export const closeWithEscape = (page: Page, dialog: Locator) =>
  expect(async () => {
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden({ timeout: 1_000 });
  }).toPass();

/**
 * Waits for every animation and transition running now that ends (a dialog or a menu opening or
 * closing); endless ones, like a spinner, are left out.
 */
export async function animationsSettled(page: Page) {
  await page.evaluate(async () => {
    const ending = document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.allSettled(ending.map((animation) => animation.finished));
  });
}

/** Holds Space on `button` until its action runs, as a person would, in throttled hidden test windows too. */
export async function holdToConfirm(button: Locator) {
  const page = button.page();
  await expect(button).toBeEnabled();
  // A dialog or menu that is still opening or closing moves focus as it ends, and a hold that
  // loses focus is called off: hold once everything has settled.
  await animationsSettled(page);
  await button.evaluate((element) => {
    delete document.body.dataset.testHoldRan;
    element.addEventListener("click", () => (document.body.dataset.testHoldRan = "yes"), { once: true });
  });
  await button.focus();
  await page.keyboard.down("Space");
  try {
    await expect(button).toHaveAttribute("data-hold-phase", "holding");
    await expect(button.and(page.locator('[data-hold-phase="holding"]'))).toHaveCount(0);
  } finally {
    await page.keyboard.up("Space");
  }
  // A button still there must have run its action; one whose action closed its dialog is gone.
  if ((await button.count()) > 0) {
    expect(await page.evaluate(() => document.body.dataset.testHoldRan), "the hold was called off before it ran").toBe("yes");
  }
}

export async function choose(combobox: Locator, option: string | RegExp) {
  await combobox.click();
  await combobox.page().getByRole("option", { name: option, exact: true }).click();
}

/** Opens a date picker's `trigger` and picks `date` ("YYYY-MM-DD") from its calendar: year and month from the head's selects, then the day. */
export async function pickDate(trigger: Locator, date: string) {
  const [year, month, day] = date.split("-").map(Number);
  await trigger.click();
  const calendar = trigger.page().getByRole("dialog").last(); // the picker's popover, opened last
  await calendar.getByRole("combobox", { name: "Choose the Year" }).selectOption(String(year));
  await calendar.getByRole("combobox", { name: "Choose the Month" }).selectOption(String(month - 1));
  await calendar.getByRole("grid").getByRole("button").filter({ hasText: new RegExp(`^${day}$`) }).click();
}

/** The table row (or rows) in `scope` that show `text`. */
export const tableRow = (scope: Page | Locator, text: string) => scope.getByRole("row").filter({ hasText: text });

/** Moves the record in `row` to `status` through the row's status select. */
export async function moveStatus(page: Page, row: Locator, status: string) {
  await row.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: status, exact: true }).click();
}

/** Picks `option` in the picker in `scope` that shows `combobox` (its placeholder or current value). */
export async function pickOption(page: Page, scope: Locator, combobox: string, option: RegExp | string) {
  await scope.getByRole("combobox").filter({ hasText: combobox }).first().click();
  await page.getByRole("option", { name: option }).first().click();
}

/** A complete Greek business profile, so documents can be issued (the checksum-valid demo tax ID). */
export const ISSUER_PROFILE = { companyName: "Kleaf Workshop", taxId: "094014201", address: "Ermou 1", city: "Athens", postalCode: "10563" };

/** Makes the sample business file at `file` with `bun run sample` (seed 1); fails the test if it cannot. */
export function makeSampleBusiness(file: string, ...args: string[]) {
  const made = spawnSync("bun", ["run", "sample", file, "--seed", "1", ...args], { cwd: SERVICE_DIR, encoding: "utf8", timeout: 120_000 });
  expect(made.status, made.stderr).toBe(0);
  return made;
}

/** One of a table row's rarer actions: picked from its More actions menu. */
export async function rowAction(page: Page, row: Locator, action: string | RegExp) {
  await row.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: action }).click();
}
