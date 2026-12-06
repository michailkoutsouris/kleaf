// The first-milestone acceptance and the feasibility spike's checks (#12). With
// KORVIN_APP set, these drive the installed test build: CI runs them on every
// target with all outbound traffic blocked and monitored (desktop/e2e/offline-run.ts).
// Measurements go to test-results/measurements for docs/packaging-spike.md.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  addAvatar,
  addCustomer,
  answerBackupFolderStep,
  answerOpenDialog,
  answerSaveDialog,
  appProcesses,
  chooseBusinessCountry,
  clickMenu,
  createBusinessFile,
  customerId,
  goTo,
  launch,
  PACKAGED,
  PASSPHRASE,
  recordMeasurements,
  storedAvatar,
  unlock,
  workspace,
} from "./app";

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

const backupsSection = () => page.getByRole("region", { name: "Backups" });
const sha256 = async (base64: string) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", Buffer.from(base64, "base64"))).toString("hex");

test("first-milestone acceptance: a customer and an attachment survive lock and restart, and a backup restores on a clean computer with the recovery key", async () => {
  test.setTimeout(180_000);
  ({ app, page } = await launch(space.userData));
  const folder = join(space.dir, "Backup drive");
  await mkdir(folder);
  // Setup asks for no business profile: it ends on the dashboard.
  const recoveryKey = await createBusinessFile(app, page, join(space.dir, "Milestone.korvin"), folder);

  await goTo(page, "/operations/customers");
  await addCustomer(page, "Milestone Customer");
  const id = await customerId(page, "Milestone Customer");
  await addAvatar(page, id);
  const checksum = await sha256(await storedAvatar(page, id));
  expect(checksum).toMatch(/^[0-9a-f]{64}$/);

  await clickMenu(app, "lock");
  await unlock(page);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();
  expect(await sha256(await storedAvatar(page, id))).toBe(checksum);

  await app.close();
  ({ app, page } = await launch(space.userData));
  await unlock(page, "not the passphrase");
  await expect(page.getByRole("alert")).toHaveText("The passphrase is not correct. Check it and try again.");
  await unlock(page);
  await goTo(page, `/operations/customers/customer/${id}`);
  await expect(page.getByText("Milestone Customer").first()).toBeVisible();
  expect(await sha256(await storedAvatar(page, id))).toBe(checksum);

  await goTo(page, "/settings/organization?tab=settings-security");
  await backupsSection().getByRole("button", { name: "Back up now" }).click();
  await expect(backupsSection().getByText(/^Succeeded .*\(on demand\)$/)).toBeVisible(); // not the lock's automatic one
  await app.close();

  // A clean computer: no remembered business file, and the backup carried over on its own.
  const [backup] = (await readdir(folder)).filter((name) => !name.includes("automatic"));
  const carried = join(space.dir, "USB stick");
  await mkdir(carried);
  await copyFile(join(folder, backup), join(carried, backup));
  ({ app, page } = await launch(join(space.dir, "clean computer")));
  await page.getByRole("button", { name: "Restore a backup" }).click();
  await answerOpenDialog(app, join(carried, backup));
  await page.getByRole("button", { name: "Choose backup file" }).click();
  const restored = join(space.dir, "Restored.korvin");
  await answerSaveDialog(app, restored);
  await page.getByLabel("Passphrase", { exact: true }).fill("not the passphrase");
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("The passphrase is not correct. Check it and try again.");
  expect(await readdir(space.dir)).not.toContain("Restored.korvin");

  await page.getByRole("button", { name: "Use the recovery key instead" }).click();
  await page.getByLabel("Recovery key", { exact: true }).fill(recoveryKey);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await answerBackupFolderStep(app, page);
  expect(await customerId(page, "Milestone Customer")).toBe(id);
  expect(await sha256(await storedAvatar(page, id))).toBe(checksum);

  // CI restores this backup on the other operating systems too (the next test).
  if (process.env.KORVIN_EXPORT_BACKUP) {
    const out = join(process.env.KORVIN_EXPORT_BACKUP, `${process.platform}-${process.arch}`);
    await mkdir(out, { recursive: true });
    await copyFile(join(carried, backup), join(out, "milestone.korvin-backup"));
    await writeFile(join(out, "expected.json"), JSON.stringify({ recoveryKey, id, checksum }));
  }
});

test("backups made on other computers restore here with their recovery keys, with the same customer and attachment", async () => {
  const from = process.env.KORVIN_FOREIGN_BACKUPS;
  test.skip(!from, "set KORVIN_FOREIGN_BACKUPS to a folder of exported milestone backups");
  test.setTimeout(300_000);
  const restoredFrom: Record<string, boolean> = {};
  for (const origin of await readdir(from!)) {
    const expected = JSON.parse(await readFile(join(from!, origin, "expected.json"), "utf8"));
    ({ app, page } = await launch(join(space.dir, `clean computer for ${origin}`)));
    await page.getByRole("button", { name: "Restore a backup" }).click();
    await answerOpenDialog(app, join(from!, origin, "milestone.korvin-backup"));
    await page.getByRole("button", { name: "Choose backup file" }).click();
    await answerSaveDialog(app, join(space.dir, `From ${origin}.korvin`));
    await page.getByRole("button", { name: "Use the recovery key instead" }).click();
    await page.getByLabel("Recovery key", { exact: true }).fill(expected.recoveryKey);
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await answerBackupFolderStep(app, page);
    expect(await customerId(page, "Milestone Customer"), origin).toBe(expected.id);
    expect(await sha256(await storedAvatar(page, expected.id)), origin).toBe(expected.checksum);
    restoredFrom[origin] = true;
    await app.close();
    app = undefined;
  }
  await recordMeasurements({ restoredBackupsFrom: restoredFrom });
  expect(Object.keys(restoredFrom).length).toBeGreaterThan(0);
});

/** Every file under `dir` (when it exists), changed at or after `since` if given. */
async function filesUnder(dir: string, since = 0): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    if (since && ((await stat(path).catch(() => null))?.mtimeMs ?? 0) < since) continue;
    files.push(path);
  }
  return files;
}

test("after a forced exit, no app-owned file holds a plaintext marker from the records", async () => {
  test.setTimeout(180_000);
  const started = Date.now() - 1_000;
  ({ app, page } = await launch(space.userData));
  const folder = join(space.dir, "Backup drive");
  await mkdir(folder);
  await createBusinessFile(app, page, join(space.dir, "Marker.korvin"), folder);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Plaintextmarker Zq8Lm Customer");
  const id = await customerId(page, "Plaintextmarker Zq8Lm Customer");
  await addAvatar(page, id);
  const attachment = Buffer.from(await storedAvatar(page, id), "base64");
  expect(attachment.length).toBeGreaterThan(200);
  await goTo(page, "/settings/organization?tab=settings-security");
  await backupsSection().getByRole("button", { name: "Back up now" }).click();
  await expect(backupsSection().getByText(/^Succeeded .*\(on demand\)$/)).toBeVisible(); // not the lock's automatic one
  await goTo(page, "/operations/customers");
  await expect(page.getByText("Plaintextmarker Zq8Lm Customer").first()).toBeVisible();

  // Where the app writes on this OS, besides the business file, the backups and the user data (all in space.dir).
  const places = await app.evaluate(({ app }) => {
    const path = (name: Parameters<typeof app.getPath>[0]) => {
      try {
        return app.getPath(name);
      } catch {
        return null;
      }
    };
    return { logs: path("logs"), crashDumps: path("crashDumps"), temp: path("temp"), home: path("home") };
  });
  const cache = {
    darwin: join(places.home!, "Library/Caches"),
    win32: process.env.LOCALAPPDATA ?? "",
  }[process.platform as "darwin"] ?? (process.env.XDG_CACHE_HOME || join(places.home!, ".cache"));
  const owned = [space.dir, places.logs, places.crashDumps].filter(Boolean) as string[];
  for (const name of ["kleaf", "LM Korvin", "com.lmkorvin.desktop", "lm-korvin"]) owned.push(join(cache, name));
  if (process.platform === "darwin") {
    owned.push(
      join(places.home!, "Library/Saved Application State/com.lmkorvin.desktop.savedState"),
      join(execFileSync("getconf", ["DARWIN_USER_CACHE_DIR"], { encoding: "utf8" }).trim(), "com.lmkorvin.desktop"),
    );
  }

  // The forced exit: every process of the app killed at once, mid-session and unlocked.
  const pids = (await appProcesses(app)).map((p) => p.pid);
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // A helper that ended by itself, or with its parent, since the list was made.
    }
  }
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  await expect.poll(() => pids.filter(alive), { timeout: 15_000 }).toEqual([]);
  app = undefined;

  const markers = [
    Buffer.from("Plaintextmarker Zq8Lm", "utf8"),
    Buffer.from("Plaintextmarker Zq8Lm", "utf16le"),
    attachment.subarray(64, 96), // the attachment's stored bytes, past the PNG header
    Buffer.from(attachment.subarray(66, 114).toString("base64")), // the same bytes in transit form
  ];
  const scanned = [...(await Promise.all(owned.map((dir) => filesUnder(dir)))).flat(), ...(await filesUnder(places.temp!, started))];
  const holding: string[] = [];
  for (const file of new Set(scanned)) {
    const bytes = await readFile(file).catch(() => Buffer.alloc(0));
    if (markers.some((marker) => bytes.includes(marker))) holding.push(file);
  }
  await recordMeasurements({ plaintextScan: { filesScanned: new Set(scanned).size, places: owned, holding } });
  expect(scanned.some((file) => file.endsWith("business.db-wal"))).toBe(true); // the exit left the open database's journal
  expect(holding).toEqual([]);
});

test("the shipped business file runs with WAL, full synchronous commits, memory-only temporary storage, foreign keys and the SQLCipher v4 format", async () => {
  ({ app, page } = await launch(space.userData));
  const path = join(space.dir, "Settings.korvin");
  await createBusinessFile(app, page, path);

  const { body } = await page.evaluate(() =>
    (window as never as { korvinDesktop: { status(): Promise<{ body: { connections: Record<string, Record<string, unknown>> } }> } }).korvinDesktop.status(),
  );
  const shipped = {
    journalMode: "wal",
    synchronous: 2, // FULL
    tempStore: 2, // MEMORY
    foreignKeys: 1,
    cipher: "sqlcipher",
    legacy: "4", // SQLCipher v4: 4096-byte pages, HMAC-SHA512, PBKDF2-HMAC-SHA512
    pageSize: "4096",
    hmacAlgorithm: "2",
    kdfAlgorithm: "2",
  };
  expect(body.connections.writer).toMatchObject({ ...shipped, queryOnly: 0 });
  expect(body.connections.reader).toMatchObject({ ...shipped, queryOnly: 1 });
  // Encrypted from the first byte: no SQLite header in the clear.
  const header = (await readFile(join(path, "business.db"))).subarray(0, 16).toString("latin1");
  expect(header).not.toBe("SQLite format 3\0");

  const runtime = await app.evaluate(({ app }) => {
    const fs = process.getBuiltinModule("node:fs");
    const prebuilds = `${process.resourcesPath}/app.asar.unpacked/node_modules/better-sqlite3/prebuilds`;
    return {
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron,
      packaged: app.isPackaged,
      prebuilds: fs.existsSync(prebuilds) ? fs.readdirSync(prebuilds) : null,
      glibc: (process.report.getReport() as { header: { glibcVersionRuntime?: string } }).header.glibcVersionRuntime ?? null,
    };
  });
  await recordMeasurements({ runtime, database: body.connections.writer });
  // The addon loaded in the local service from the target's own prebuild, and from no other.
  if (PACKAGED) expect(runtime.prebuilds).toEqual([`${runtime.platform}-${runtime.arch}.node`]);
});

test("a standard SQLCipher tool opens a copy of the business file with its revealed raw key", async () => {
  const sqlcipher = process.env.SQLCIPHER;
  test.skip(!sqlcipher, "set SQLCIPHER to a SQLCipher command-line tool");
  ({ app, page } = await launch(space.userData));
  const path = join(space.dir, "Interop.korvin");
  await createBusinessFile(app, page, path);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Read By SQLCipher");
  const { body } = await page.evaluate((passphrase) =>
    (window as never as { korvinDesktop: { revealKey(p: string): Promise<{ body: { databaseKey: string } }> } }).korvinDesktop.revealKey(passphrase),
  PASSPHRASE);
  // docs/open-with-sqlcipher.md: lock first, work on a copy, key it first, SQLCipher 4 settings.
  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  const copy = join(space.dir, "business-copy.db");
  await copyFile(join(path, "business.db"), copy);
  const version = execFileSync(sqlcipher!, [":memory:"], { input: "PRAGMA cipher_version;\n", encoding: "utf8" }).trim();
  const run = spawnSync(sqlcipher!, [copy], {
    input: `PRAGMA key = "x'${body.databaseKey}'";\nPRAGMA cipher_compatibility = 4;\nSELECT full_name FROM customers;\n`,
    encoding: "utf8",
  });
  const opened = run.stdout.includes("Read By SQLCipher");
  await recordMeasurements({ sqlcipherInterop: { tool: version, opened, error: run.stderr.trim() || null } });
  expect(opened, run.stderr).toBe(true);
});

/** Runs a PowerShell script with `env` added to its environment, and returns what it prints. */
const powershell = (script: string, env: Record<string, string>) =>
  execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", env: { ...process.env, ...env } });

// Explorer's verbs on the folder at $env:KORVIN_PATH, without their accelerator marks.
const EXPLORER_ITEM = `$shell = New-Object -ComObject Shell.Application
  function item($path) { $shell.NameSpace((Split-Path $path)).ParseName((Split-Path $path -Leaf)) }
  function verbs($path) { @((item $path).Verbs() | ForEach-Object { $_.Name -replace '&', '' }) }`;
const OPEN_IN_KLEAF = "Open in kleaf";
/** The deb's and rpm's desktop entry, which offers the app for folders. */
const LINUX_DESKTOP_ENTRY = "/usr/share/applications/lm-korvin.desktop";

/**
 * How the OS's file manager shows the business file at `path`: on macOS as one
 * item of the app's type; on Windows and Linux as a folder with the app's icon
 * and type name, and the app offered to open it (`other` is a plain folder).
 */
function fileManagerView(path: string, other: string) {
  if (process.platform === "darwin") {
    const script = `ObjC.import("Foundation");
      function run(argv) {
        const url = $.NSURL.fileURLWithPath(argv[0]);
        const value = (key) => { const ref = Ref(); url.getResourceValueForKeyError(ref, key, null); return ObjC.unwrap(ref[0]); };
        return JSON.stringify({ singleItem: value($.NSURLIsPackageKey) === true, type: value($.NSURLLocalizedTypeDescriptionKey) });
      }`;
    return JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", script, path], { encoding: "utf8" }));
  }
  if (process.platform === "win32") {
    const explorer = JSON.parse(
      powershell(
        `${EXPLORER_ITEM}
        @{ folder = [bool](item $env:KORVIN_PATH).IsFolder; verbs = @(verbs $env:KORVIN_PATH); otherVerbs = @(verbs $env:KORVIN_OTHER);
           attributes = (Get-Item -Force -LiteralPath $env:KORVIN_PATH).Attributes.ToString();
           iniAttributes = (Get-Item -Force -LiteralPath (Join-Path $env:KORVIN_PATH 'desktop.ini')).Attributes.ToString() } | ConvertTo-Json -Compress`,
        { KORVIN_PATH: path, KORVIN_OTHER: other },
      ),
    );
    const ini = readFileSync(join(path, "desktop.ini")).subarray(2).toString("utf16le"); // past the byte-order mark
    return {
      folder: explorer.folder,
      // Explorer reads desktop.ini only in a system folder; the file itself is hidden.
      readsDesktopIni: explorer.attributes.includes("System") && explorer.iniAttributes.includes("Hidden"),
      icon: ini.match(/^IconResource=(.*)$/m)?.[1].trim().toLowerCase(),
      typeName: ini.match(/^InfoTip=(.*)$/m)?.[1].trim(),
      openInLmKorvin: explorer.verbs.includes(OPEN_IN_KLEAF),
      onOtherFolders: explorer.otherVerbs.includes(OPEN_IN_KLEAF),
    };
  }
  const type = execFileSync("gio", ["info", "-a", "standard::content-type", path], { encoding: "utf8" }).match(
    /standard::content-type: (\S+)/,
  )![1];
  // GIO's applications for folders: what Files and Dolphin offer under "Open With".
  const folderApps = execFileSync("gio", ["mime", "inode/directory"], { encoding: "utf8" });
  return {
    folder: type === "inode/directory",
    directoryFile: readFileSync(join(path, ".directory"), "utf8"),
    openWithLmKorvin: /^\s*lm-korvin\.desktop$/m.test(folderApps.split(/Registered applications:/)[1] ?? ""),
  };
}

/** Opens `path` from the file manager: a double-click on macOS, "Open in kleaf" on Windows, "Open With kleaf" on Linux. */
function openFromFileManager(path: string, userData: string) {
  // The new start hands the business file over to the app already running on this user data.
  const env = { ...process.env, KORVIN_USER_DATA_DIR: userData, KORVIN_PATH: path };
  if (process.platform === "win32") {
    powershell(
      `${EXPLORER_ITEM}
      (item $env:KORVIN_PATH).Verbs() | Where-Object { ($_.Name -replace '&', '') -eq '${OPEN_IN_KLEAF}' } | ForEach-Object { $_.DoIt() }
      Start-Sleep 3`,
      env,
    );
    return;
  }
  // gio launch expands the desktop entry's Exec line as Files does (a file URL for %U).
  const [command, ...args] = process.platform === "darwin" ? ["open", path] : ["gio", "launch", LINUX_DESKTOP_ENTRY, path];
  spawnSync(command, args, { timeout: 15_000, env });
}

const EXPECTED_VIEW: Partial<Record<NodeJS.Platform, Record<string, unknown>>> = {
  darwin: { singleItem: true, type: "kleaf business file" },
  win32: {
    folder: true,
    readsDesktopIni: true,
    icon: `${PACKAGED},0`.toLowerCase(),
    typeName: "kleaf business file",
    openInLmKorvin: true,
    onOtherFolders: false,
  },
  linux: {
    folder: true,
    directoryFile: "[Desktop Entry]\nIcon=lm-korvin\nComment=kleaf business file\n",
    openWithLmKorvin: true,
  },
};

// Story 18 as amended after the packaging gate (docs/packaging-spike.md, item 1): Explorer and
// the Linux file managers give file types to files only, so there the business file stays a folder.
test("a business file shows as one item on macOS and as a marked folder on Windows and Linux, and opening it from the file manager opens it in the app", async () => {
  test.skip(!PACKAGED, "needs the installed app, registered with the OS");
  ({ app, page } = await launch(space.userData));
  const opened = join(space.dir, "Opened From The File Manager.korvin");
  await createBusinessFile(app, page, opened);
  await clickMenu(app, "lock");
  await page.getByRole("button", { name: "Create a new business file" }).click();
  await createBusinessFile(app, page, join(space.dir, "Another.korvin"));
  const other = join(space.dir, "Holiday photos");
  await mkdir(other);

  const view = fileManagerView(opened, other);
  await recordMeasurements({ fileManagerView: view });
  expect(view).toEqual(EXPECTED_VIEW[process.platform]);

  openFromFileManager(opened, space.userData);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  await expect(page.getByText("Opened From The File Manager", { exact: true })).toBeVisible();
  await unlock(page);
  await expect(page).toHaveURL(/^app:\/\/korvin\/dashboard/);
});

/** Accessibility violations on the current screen (axe-core), by rule. */
async function accessibility(page: Page) {
  // A screen still fading in has see-through text, which reads as poor contrast: let what ends, end.
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished)),
  );
  // Legacy mode runs axe in the window itself; the default opens a blank page, which Electron refuses.
  const { violations } = await new AxeBuilder({ page }).setLegacyMode(true).analyze();
  return violations.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.length }));
}

test("measures printing the recovery key and the keyring backend on Linux, and finds no serious or critical accessibility problem on setup, unlock and customers", async () => {
  test.setTimeout(180_000);
  ({ app, page } = await launch(space.userData));
  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const setup = await accessibility(page);
  await chooseBusinessCountry(page, "Greece");
  await expect(page.getByRole("heading", { name: "Create your business file" })).toBeVisible();
  const setupPassphrase = await accessibility(page);

  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Repeat the passphrase").fill(PASSPHRASE);
  await answerSaveDialog(app, join(space.dir, "Measured.korvin"));
  await page.getByRole("button", { name: "Create business file" }).click();
  const shown = page.getByLabel("Recovery key", { exact: true });
  await expect(shown).toHaveText(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){13}$/);
  const key = (await shown.textContent())!;

  // Printing the recovery key: the print view shows only the printout, then Chromium's print path
  // renders it to PDF and, where the OS has a printer for tests (KORVIN_TEST_PRINTER), to its queue.
  await page.emulateMedia({ media: "print" });
  const printView = await page.locator("body").innerText();
  await page.emulateMedia({ media: "screen" });
  expect(printView).toContain(key);
  expect(printView).not.toContain("Continue"); // only the printout prints
  const pdf = Buffer.from(
    await app.evaluate(async ({ BrowserWindow }) =>
      Buffer.from(await BrowserWindow.getAllWindows()[0].webContents.printToPDF({})).toString("base64"),
    ),
    "base64",
  );
  const pdfFile = fileURLToPath(new URL(`../../test-results/measurements/recovery-key-${process.platform}-${process.arch}.pdf`, import.meta.url));
  await mkdir(join(pdfFile, ".."), { recursive: true });
  await writeFile(pdfFile, pdf);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  const printer = process.env.KORVIN_TEST_PRINTER;
  const paper = printer
    ? await app.evaluate(
        ({ BrowserWindow }, deviceName) =>
          new Promise((resolve) =>
            BrowserWindow.getAllWindows()[0].webContents.print({ silent: true, deviceName }, (success, failureReason) =>
              resolve({ success, failureReason }),
            ),
          ),
        printer,
      )
    : null;
  const printers = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0].webContents.getPrintersAsync()).map((p) => p.name),
  );

  await page.getByLabel("I have stored my recovery key somewhere safe").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await answerBackupFolderStep(app, page);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Accessible Customer");
  const customers = await accessibility(page);
  await clickMenu(app, "lock");
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  const unlockScreen = await accessibility(page);
  // The unlock screen again in the dark theme, applied at start from this computer's preference.
  await page.evaluate(() => localStorage.setItem("korvin:visual-preferences", JSON.stringify({ theme: "dark", language: "en" })));
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeVisible();
  const unlockDark = await accessibility(page);

  // Linux: whether Electron's safeStorage found a real keyring (not its basic_text fallback).
  const keyring =
    process.platform === "linux"
      ? await app.evaluate(({ safeStorage }) => {
          safeStorage.isEncryptionAvailable(); // selects the backend
          return safeStorage.getSelectedStorageBackend();
        })
      : null;

  await recordMeasurements({
    printing: { printView: printView.trim().split("\n").filter(Boolean), pdfBytes: pdf.length, pdfPages: (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length, printers, paper },
    accessibility: { setup, setupPassphrase, unlock: unlockScreen, unlockDark, customers },
    // CI measures Linux twice: with no keyring daemon, and with GNOME Keyring unlocked (KORVIN_KEYRING).
    ...(keyring && {
      [`keyring (${process.env.KORVIN_KEYRING ?? "no keyring daemon"})`]: { backend: keyring, realKeyring: !["basic_text", "unknown"].includes(keyring) },
    }),
  });
  if (printer) expect(paper).toEqual({ success: true, failureReason: "" });
  // Serious and critical problems fail the gate, and so do the heading problems fixed in #71;
  // other moderate and minor ones are measured (docs/packaging-spike.md).
  const screens = { setup, "setup (passphrase)": setupPassphrase, unlock: unlockScreen, "unlock (dark)": unlockDark, customers };
  const blocks = (v: { id: string; impact?: string | null }) =>
    v.impact === "serious" || v.impact === "critical" || ["page-has-heading-one", "heading-order"].includes(v.id);
  // The light gate's label link ("Use the recovery key instead") is the bright accent by the owner's
  // choice, knowingly below 4.5:1: that one node is measured, not blocking. Anything more still fails.
  const chosen = (screen: string, v: { id: string; nodes: number }) => screen === "unlock" && v.id === "color-contrast" && v.nodes === 1;
  const blocking = Object.entries(screens).flatMap(([screen, found]) =>
    found.filter((v) => blocks(v) && !chosen(screen, v)).map((v) => ({ screen, ...v })),
  );
  expect(blocking).toEqual([]);
});
