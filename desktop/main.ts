// The Electron main process (ADR-0001). It serves the built SPA over the
// internal app:// protocol and forwards /api calls to the local service in a
// Node utility process, so no TCP port opens and the RPC client is unchanged.
// Only this process starts lifecycle operations, each from a native dialog or
// a menu command; renderers get the narrow preload API and nothing else. It
// also runs the update check, the one request that leaves the computer (ADR-0004).
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  net,
  Notification,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
  utilityProcess,
  type ClientRequest,
  type IpcMainInvokeEvent,
  type UtilityProcess,
} from "electron";
import { autoUpdater, DebUpdater, RpmUpdater } from "electron-updater";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { url as inspectorUrl } from "node:inspector";
import { writeFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { agentActivityText } from "../src/lib/activity-labels";
import { DEFAULT_IDLE_PERIOD_MINUTES, IDLE_PERIOD_MINUTES } from "../src/lib/idle-periods";
import { createAgentNotice } from "./agent-notice";
import { attentionText, createAttentionNotice } from "./attention-notice";
import { businessFileArgument, isBusinessFile } from "./command-line";
import { mailtoUrl, parseEmailDraft } from "./email-draft";
import { pickLanguage, translate } from "./messages";
import { createIdleLock, isPersonInput } from "./idle-lock";
import { createJsonFile } from "../service/src/lib/state-file";
import { refuse, type Reply } from "./reply";
import { createRemember } from "./keyring";
import {
  applyNetworkPolicy,
  applyUpdatePolicy,
  CONTENT_SECURITY_POLICY,
  isUpdateRequest,
  SPELLCHECK,
  testFeed,
  UPDATE_PARTITION,
} from "./network-policy";
import { createUpdates, updateChannel, type UpdateError, type UpdateSettings } from "./updates";
import { frameOptions, isMenuCommand, isWindowCommand, runWindowCommand, windowControls, windowState } from "./window-chrome";
import { NEW_ISSUE_URL } from "../src/lib/project-links";
import type { RpcName } from "../src/shared/rpc-catalogue";
import type { LocalChange } from "../service/src/local/service";
import type { RpcResult } from "../service/src/routes/registry";

const ORIGIN = "app://kleaf";
const ROOT = resolve(__dirname, "../..");
const DIST = join(ROOT, "dist");
// The service bundle sits two levels under service/ (see build.mjs), so its
// migrations folder and its packages resolve as they do from service/src/local.
const SERVICE_ENTRY = join(ROOT, "service/build/desktop/service.mjs");

type ServiceRequest = Record<string, unknown> & { op: string };

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
app.setName("kleaf");
// Windows shows a notification only for the AUMID of the app's Start menu shortcut: the installers' appId.
if (process.platform === "win32") app.setAppUserModelId("app.kleaf.desktop");
// No proxy resolution: on Windows it would look up "wpad" (proxy auto-discovery) at start.
app.commandLine.appendSwitch("no-proxy-server");
// Keep the original data directory so existing preferences and remembered files still load.
app.setPath("userData", process.env.KLEAF_USER_DATA_DIR || join(app.getPath("appData"), "kleaf"));

// ── the local service in a utility process ─────────────────────────────────

let service: UtilityProcess | null = null;
let quitting = false;
/** The local connector setting (off by default): a restarted service process turns it on again. */
let connectorOn = false;
let nextId = 0;
const pending = new Map<number, (reply: Reply) => void>();

function startService() {
  const child = utilityProcess.fork(SERVICE_ENTRY, [], { serviceName: "kleaf local service" });
  child.on("message", (message: { id: number; reply: Reply } | { change: unknown }) => {
    if ("change" in message) {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send("kleaf:changed", message.change);
      agentNotice.changed(message.change as LocalChange);
      return;
    }
    pending.get(message.id)?.(message.reply);
    pending.delete(message.id);
  });
  child.on("exit", () => {
    if (service !== child) return;
    service = null;
    for (const settle of pending.values()) {
      settle(refuse(503, "SERVICE_STOPPED", "Please try again."));
    }
    pending.clear();
    // The key went with the process: every window goes back to the unlock screen.
    if (!quitting) reloadAll();
  });
  service = child;
  if (connectorOn) void call({ op: "connector", on: true }).then(reportConnectorFailure);
}

function reportConnectorFailure(reply: Reply) {
  if (reply.status !== 200) console.error("[desktop] the local connector could not start:", reply.body);
}

function call(request: ServiceRequest): Promise<Reply> {
  if (!service) startService();
  const id = ++nextId;
  return new Promise((settle) => {
    pending.set(id, settle);
    service!.postMessage({ id, request });
  });
}

// ── settings saved on this computer ─────────────────────────────────────────

type DesktopSettings = {
  lastBusinessFile?: string;
  idlePeriodMinutes?: number;
  localConnector?: boolean;
  /** The interface language the window last reported, for dialogs shown before a window has. */
  language?: string;
} & UpdateSettings;

const SETTINGS_FILE = join(app.getPath("userData"), "desktop-settings.json");
const settings = createJsonFile<DesktopSettings>(SETTINGS_FILE);
const readSettings = settings.read;
const saveSettings = settings.update;

/** The interface language of the main process's dialogs and notification: the window's (menu labels stay English). */
let language = "en";
const t = (key: string) => translate(language, key);

const lastBusinessFile = async () => (await readSettings()).lastBusinessFile;
const rememberBusinessFile = (path: string) => saveSettings({ lastBusinessFile: path });

const isIdlePeriod = (minutes: unknown): minutes is number => (IDLE_PERIOD_MINUTES as readonly unknown[]).includes(minutes);

/** The saved idle period in minutes; the default when none (or an unknown one) is saved. */
async function idlePeriod() {
  const { idlePeriodMinutes } = await readSettings();
  return isIdlePeriod(idlePeriodMinutes) ? idlePeriodMinutes : DEFAULT_IDLE_PERIOD_MINUTES;
}

// "Remember on this computer" (Linux): the keyring slot's secret, kept through safeStorage.
const remember = createRemember({
  call,
  safeStorage,
  platform: process.platform,
  file: join(app.getPath("userData"), "keyring.json"),
});

/**
 * The service's state; selects the last business file (locked) if none is.
 * `keyringUnlock` tells the unlock screen to try the keyring first. When the
 * last business file can't be opened (damaged, or from a newer version),
 * `problem` says why, so the window explains it instead of starting over.
 */
async function status(): Promise<Reply> {
  let reply = await call({ op: "status" });
  const last = await lastBusinessFile();
  let problem: { path: string; problem: unknown } | null = null;
  if ((reply.body as { path: string | null }).path === null && last && isBusinessFile(last)) {
    const opened = await call({ op: "open", path: last });
    if (opened.status !== 200) problem = { path: last, problem: opened.body };
    reply = await call({ op: "status" });
  }
  const body = reply.body as { keyringSlot?: boolean };
  return { ...reply, body: { ...body, keyringUnlock: remember.offersUnlock(Boolean(body.keyringSlot)), ...problem } };
}

// ── windows, lock and business files ────────────────────────────────────────

const MINUTE = 60_000;
const idleLock = createIdleLock(DEFAULT_IDLE_PERIOD_MINUTES * MINUTE, () => void lockEverywhere());

function reloadAll() {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.reload();
}

/** Closes every window but `keep`, so nothing from the previous business file stays open. */
function closeOthers(keep: BrowserWindow) {
  for (const win of BrowserWindow.getAllWindows()) if (win !== keep) win.destroy();
}

/**
 * Drops the data key (the service closes the database once a running write
 * commits) and reloads every window, which discards its query cache and all
 * in-memory UI state, open dialogs included. Each comes back on the unlock screen.
 * The reload starts at once, so the records are off screen before the computer
 * sleeps: the service drops access as soon as it reads the lock message, ahead
 * of any call the reloaded windows make.
 */
async function lockEverywhere() {
  idleLock.disarm();
  remember.locked(); // until a restart, unlocking takes the passphrase again
  const locked = call({ op: "lock" });
  reloadAll();
  await reportBackupFailure(await locked);
}

/** Closing writes the day's automatic backup; a failure is shown, never hidden. */
async function reportBackupFailure(reply: Reply) {
  const record = reply.body as { ok?: boolean; message?: string } | null;
  if (reply.status !== 200 || record?.ok !== false) return;
  const options = {
    type: "warning" as const,
    message: t("The automatic backup failed"),
    detail: `${t(record.message ?? "")}\n\n${t("Your records are safe in the business file. Settings shows the last backup.")}`,
  };
  const win = focusedOrFirst();
  await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
}

async function openBusinessFile(win: BrowserWindow) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: t("Open a business file"),
    properties: ["openDirectory"],
  });
  if (canceled || !filePaths[0]) return;
  await openBusinessFileAt(win, filePaths[0]);
}

/** Refuses a path that is not a business file, before anything is closed. */
function refuseNotBusinessFile(path: string) {
  dialog.showErrorBox(
    t("This is not a business file"),
    `${path}\n\n${t("kleaf opens only business files: the folders ending in .kleaf that it creates.")}`,
  );
}

/** Opens the business file at `path`, locked, in `win` alone. */
async function openBusinessFileAt(win: BrowserWindow, path: string) {
  if (!isBusinessFile(path)) return refuseNotBusinessFile(path);
  idleLock.disarm();
  // Opening closes the previous business file even when the new one is refused.
  // Closing it here first shows a failed automatic backup instead of hiding it.
  await reportBackupFailure(await call({ op: "lock" }));
  const reply = await call({ op: "open", path });
  if (reply.status === 200) await rememberBusinessFile(path);
  else dialog.showErrorBox(t("This business file can't be opened"), t((reply.body as { message?: string }).message ?? ""));
  closeOthers(win);
  void win.loadURL(`${ORIGIN}/`); // a route of the previous file means nothing in this one
}

// ── updates (ADR-0004) ──────────────────────────────────────────────────────

// A test's local fake release feed, honoured from source and in the test build
// (its inspector on), never in a release, whose feed is the project's GitHub
// Releases (app-update.yml).
const UPDATE_FEED = !app.isPackaged || inspectorUrl() ? testFeed(process.env.KLEAF_UPDATE_FEED) : null;

// The system package manager installs a downloaded deb or rpm from the file
// alone: never apt-get or dnf, which would fetch from the distribution's mirrors.
DebUpdater.installWithCommandRunner = (_manager, file, run) => run(["dpkg", "-i", file]);
RpmUpdater.installWithCommandRunner = (_manager, file, run) => run(["rpm", "-U", file]);

/**
 * Before an update installs: backs up the open business file, then locks it once any running write commits.
 * Every other business file gets its backup from the new version, before that version upgrades it (service.ts openDatabase).
 */
async function prepareForUpdate(): Promise<UpdateError | null> {
  const { path, locked } = (await call({ op: "status" })).body as { path: string | null; locked: boolean };
  if (path && locked) {
    return { code: "LOCKED", message: "Unlock the business file first, so that kleaf can back it up before the update." };
  }
  if (path) {
    const backup = await call({ op: "backUp" });
    if (backup.status !== 200) return backup.body as UpdateError;
  }
  await lockEverywhere();
  return null;
}

function createUpdater() {
  const updater = autoUpdater;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = false; // only Restart to update installs, after its backup
  if (UPDATE_FEED) {
    updater.forceDevUpdateConfig = true;
    // An unpackaged run has no app-update.yml, where the download cache is named.
    if (!app.isPackaged) {
      const config = join(app.getPath("userData"), "dev-app-update.yml");
      writeFileSync(config, "updaterCacheDirName: kleaf-updater-test\n");
      updater.updateConfigPath = config; // before the feed: setting it forgets one
    }
    updater.setFeedURL({ provider: "generic", url: UPDATE_FEED });
  }
  const updateSession = session.fromPartition(UPDATE_PARTITION, { cache: false });
  // electron-updater's cancel leaves its request running, and closing the
  // session's connections spares active ones: its requests are kept here, so
  // turning the check off can abort them.
  const executor = (updater as unknown as { httpExecutor: { createRequest(...args: unknown[]): ClientRequest } }).httpExecutor;
  const inFlight = new Set<ClientRequest>();
  const createRequest = executor.createRequest.bind(executor);
  executor.createRequest = (...args) => {
    const request = createRequest(...args);
    const done = () => inFlight.delete(request);
    inFlight.add(request);
    request.on("response", (response) => response.on("end", done).on("aborted", done).on("error", done));
    request.on("abort", done).on("error", done);
    return request;
  };
  const updates = createUpdates({
    updater,
    settings: { read: readSettings, save: saveSettings },
    prepare: prepareForUpdate,
    stopTraffic: () => {
      for (const request of inFlight) request.abort();
      void updateSession.closeAllConnections();
    },
    channel: updateChannel(process.platform, process.windowsStore === true),
    changed: (state) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send("kleaf:update-state", state);
    },
    installFailed: (detail) => {
      const options = {
        type: "warning" as const,
        message: t("The update could not be installed"),
        detail: `${detail}\n\n${t("kleaf keeps running this version. Your records are safe in the business file.")}`,
      };
      const win = focusedOrFirst();
      void (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
    },
  });
  applyUpdatePolicy(updateSession, (url) => updates.allowsTraffic() && isUpdateRequest(url, UPDATE_FEED));
  return updates;
}

let updates: ReturnType<typeof createUpdates>;

/** Who draws minimise, maximise and close: macOS, or the app itself (window-chrome.ts). */
const WINDOW_CONTROLS = windowControls(process.platform, process.env.KLEAF_WINDOW_CONTROLS);
// Test runs (desktop/e2e) keep their windows hidden so the person at the computer keeps it:
// Chromium still renders, lays out and screenshots a hidden window.
const BACKGROUND_WINDOWS = process.env.KLEAF_BACKGROUND_WINDOWS === "1";

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    // The shell with its sidebar open has no narrow layout: 1024px leaves the page a usable
    // column, and 680px fits a 1366x768 screen's work area and a full form dialog.
    minWidth: 1024,
    minHeight: 680,
    show: !BACKGROUND_WINDOWS,
    title: "kleaf",
    icon: join(DIST, "favicon.png"),
    // No native title bar on any OS: the sidebar's head and the page panel's head are the window's.
    ...frameOptions(WINDOW_CONTROLS),
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: SPELLCHECK,
    },
  });
  win.webContents.on("input-event", (_event, input) => {
    if (isPersonInput(input)) idleLock.touch();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    // "Report an issue": the person's own browser opens the public tracker; the app sends nothing.
    if (url.startsWith(`${NEW_ISSUE_URL}?`)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) event.preventDefault();
  });
  // A page's beforeunload must never keep records on screen through a lock.
  win.webContents.on("will-prevent-unload", (event) => event.preventDefault());
  // The app draws the maximise button and the room for the traffic lights from this.
  const sendWindowState = () => win.webContents.send("kleaf:window-state", windowState(win));
  win.on("maximize", sendWindowState);
  win.on("unmaximize", sendWindowState);
  win.on("enter-full-screen", sendWindowState);
  win.on("leave-full-screen", sendWindowState);
  void win.loadURL(`${ORIGIN}/`);
  return win;
}

const focusedOrFirst = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

function buildMenu() {
  const isMac = process.platform === "darwin";
  return Menu.buildFromTemplate([
    ...(isMac ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        { id: "new-window", label: "New Window", accelerator: "CmdOrCtrl+N", click: () => createWindow() },
        {
          id: "open-business-file",
          label: "Open Business File…",
          accelerator: "CmdOrCtrl+O",
          click: () => {
            const win = focusedOrFirst() ?? createWindow();
            void openBusinessFile(win);
          },
        },
        { type: "separator" },
        { id: "lock", label: "Lock", accelerator: "CmdOrCtrl+L", click: () => void lockEverywhere() },
        { type: "separator" },
        isMac ? { role: "close" as const } : { id: "quit", role: "quit" as const },
      ],
    },
    { role: "editMenu" },
    {
      // The view menu's own items, with ids so the app's menu button can run them.
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { id: "reset-zoom", role: "resetZoom" },
        { id: "zoom-in", role: "zoomIn" },
        { id: "zoom-out", role: "zoomOut" },
        { type: "separator" },
        { id: "toggle-full-screen", role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ]);
}

// ── the preload API ─────────────────────────────────────────────────────────

/** Only the app's own pages may call the preload API. */
function fromApp(event: IpcMainInvokeEvent) {
  if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error("Refused: not a kleaf window.");
  return BrowserWindow.fromWebContents(event.sender)!;
}

/** The one notification of this run: how many records Needs attention lists at the first unlock. */
const attentionNotice = createAttentionNotice({
  count: async () => {
    const reply = await call({ op: "api", method: "POST", path: `/api/rpc/${"reminders.listReminders" satisfies RpcName}`, body: "{}" });
    if (reply.status !== 200) throw new Error("Needs attention could not be read");
    return (reply.body as RpcResult<"reminders.listReminders">).counts.total;
  },
  show: (count) => {
    if (Notification.isSupported()) new Notification({ title: "kleaf", body: attentionText(count, t) }).show();
  },
});

/** What an agent changes: a toast in every window, and the operating system's notification while kleaf is in the background. */
const agentNotice = createAgentNotice({
  deliver: (activity) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("kleaf:agent-activity", activity);
    // Background windows (the e2e runs) never have focus: no notification then, to keep the runs off the screen.
    if (BACKGROUND_WINDOWS || BrowserWindow.getFocusedWindow() || !Notification.isSupported()) return;
    const notification = new Notification(agentActivityText(activity, t));
    notification.on("click", () => {
      const win = focusedOrFirst();
      if (!win) return;
      win.show();
      win.focus();
    });
    notification.show();
  },
});

/** After an unlock attempt: a successful one arms the idle lock and tells every window. */
function unlocked(reply: Reply) {
  if (reply.status !== 200) return reply;
  idleLock.arm();
  // Every window, the sender too: it may have reloaded while Argon2 ran.
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send("kleaf:state-changed");
  void attentionNotice.afterUnlock();
  void reportBackupFailure(reply); // the backup written before an upgrade
  return reply;
}

/** Asks where a new business file goes; its path, ending in .kleaf, or null when the person cancels. */
async function chooseNewBusinessFile(win: BrowserWindow, title: string, buttonLabel: string, defaultName: string) {
  const defaultPath = join(app.getPath("documents"), `${defaultName}.kleaf`);
  const { canceled, filePath } = await dialog.showSaveDialog(win, { title, buttonLabel, defaultPath });
  if (canceled || !filePath) return null;
  return filePath.endsWith(".kleaf") ? filePath : `${filePath}.kleaf`;
}

/** A new business file is open (created or restored): the app starts on it next time, in `win` alone. */
async function startOn(win: BrowserWindow, path: string) {
  await rememberBusinessFile(path);
  closeOthers(win);
  idleLock.arm();
}

const invalid = (message: string) => refuse(400, "VALIDATION_ERROR", message);

function unlockSecret(secret: unknown) {
  const s = secret as { passphrase?: unknown; recoveryKey?: unknown } | null;
  if (typeof s?.passphrase === "string") return { passphrase: s.passphrase };
  if (typeof s?.recoveryKey === "string") return { recoveryKey: s.recoveryKey };
  return null;
}

/** The backup each window picked to restore, so the renderer never names a path. */
const chosenBackups = new Map<number, string>();

function registerIpc() {
  // The computer's locale for formats, read by the preload once per page; it is no secret.
  ipcMain.on("kleaf:system-locale", (event) => {
    event.returnValue = app.getSystemLocale();
  });
  ipcMain.handle("kleaf:status", (event) => (fromApp(event), status()));

  // The window's own title bar: who draws the window buttons, read by the preload once per page.
  ipcMain.on("kleaf:window-chrome", (event) => {
    event.returnValue = { platform: process.platform, controls: WINDOW_CONTROLS };
  });
  ipcMain.handle("kleaf:window-state", (event) => windowState(fromApp(event)));
  ipcMain.handle("kleaf:window-control", (event, command: unknown) => {
    const win = fromApp(event);
    if (isWindowCommand(command)) runWindowCommand(win, command);
  });
  // The app's menu button runs the application menu's own items, so each command has one definition.
  ipcMain.handle("kleaf:menu-command", (event, id: unknown) => {
    const win = fromApp(event);
    // A role item (zoom, full screen) acts on the window and page it is handed.
    if (isMenuCommand(id)) Menu.getApplicationMenu()?.getMenuItemById(id)?.click(undefined, win, event.sender);
  });
  // The interface language, reported by every page as it loads and whenever the person changes it.
  ipcMain.on("kleaf:language", (event, value: unknown) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`) || typeof value !== "string") return;
    const next = pickLanguage([value]);
    if (next === language) return;
    language = next;
    void saveSettings({ language });
  });

  ipcMain.handle("kleaf:create", async (event, passphrase: unknown, setup: unknown) => {
    const win = fromApp(event);
    if (typeof passphrase !== "string" || !passphrase) return invalid("Choose a passphrase.");
    // The local service checks the country against the presets before writing anything.
    const { country, currency } = (setup ?? {}) as { country?: unknown; currency?: unknown };
    if (typeof country !== "string") return invalid("Choose a business country.");
    const path = await chooseNewBusinessFile(win, t("Create a business file"), t("Create"), "My business");
    if (!path) return null;
    const reply = await call({
      op: "create",
      path,
      passphrase,
      setup: { country, currency: typeof currency === "string" ? currency : null },
    });
    if (reply.status === 200) await startOn(win, path);
    return reply;
  });

  ipcMain.handle("kleaf:open", (event) => openBusinessFile(fromApp(event)));

  ipcMain.handle("kleaf:unlock", async (event, secret: unknown) => {
    fromApp(event);
    const checked = unlockSecret(secret);
    if (!checked) return invalid("Enter the passphrase or the recovery key.");
    return unlocked(await call({ op: "unlock", secret: checked }));
  });

  ipcMain.handle("kleaf:unlock-with-keyring", async (event) => (fromApp(event), unlocked(await remember.unlock())));

  // "Remember on this computer" (Linux). Turning it on needs the passphrase typed again.
  ipcMain.handle("kleaf:keyring-settings", async (event) => (fromApp(event), { status: 200, body: await remember.settings() }));
  ipcMain.handle("kleaf:remember", (event, passphrase: unknown) => {
    fromApp(event);
    if (typeof passphrase !== "string") return invalid("Enter the passphrase.");
    return remember.turnOn(passphrase);
  });
  ipcMain.handle("kleaf:forget", (event) => (fromApp(event), remember.turnOff()));

  ipcMain.handle("kleaf:lock", (event) => (fromApp(event), lockEverywhere()));

  ipcMain.handle("kleaf:backup-status", (event) => (fromApp(event), call({ op: "backupStatus" })));

  ipcMain.handle("kleaf:choose-backup-folder", async (event) => {
    const win = fromApp(event);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: t("Choose a backup folder"),
      buttonLabel: t("Choose"),
      properties: ["openDirectory", "createDirectory"],
    });
    if (canceled || !filePaths[0]) return null;
    return call({ op: "setBackupFolder", path: filePaths[0] });
  });

  ipcMain.handle("kleaf:back-up", (event) => (fromApp(event), call({ op: "backUp" })));

  ipcMain.handle("kleaf:choose-backup", async (event) => {
    const win = fromApp(event);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: t("Choose a backup to restore"),
      properties: ["openFile"],
      filters: [{ name: t("kleaf backups"), extensions: ["kleaf-backup"] }],
    });
    if (canceled || !filePaths[0]) return null;
    chosenBackups.set(event.sender.id, filePaths[0]);
    return basename(filePaths[0]);
  });

  ipcMain.handle("kleaf:restore", async (event, secret: unknown) => {
    const win = fromApp(event);
    const backupPath = chosenBackups.get(event.sender.id);
    if (!backupPath) return invalid("Choose a backup first.");
    const checked = unlockSecret(secret);
    if (!checked) return invalid("Enter the passphrase or the recovery key.");
    const path = await chooseNewBusinessFile(win, t("Save the restored business file"), t("Restore"), "Restored business");
    if (!path) return null;
    const reply = await call({ op: "restore", backupPath, secret: checked, path });
    if (reply.status === 200) {
      chosenBackups.delete(event.sender.id);
      await startOn(win, path);
      void reportBackupFailure(reply); // the business file it closed
    }
    return reply;
  });

  // The permission policy refuses the web clipboard, so copy buttons write through here.
  ipcMain.handle("kleaf:copy-text", (event, text: unknown) => {
    fromApp(event);
    if (typeof text === "string") clipboard.writeText(text);
  });

  // An email draft: open a mailto draft in the person's mail app. With a
  // document, save it where they choose first and reveal the file to attach.
  // Nothing is sent.
  ipcMain.handle("kleaf:email-draft", async (event, value: unknown) => {
    const win = fromApp(event);
    const draft = parseEmailDraft(value);
    if (!draft) return invalid("That document can't be saved.");
    if (!draft.data || !draft.fileName) {
      await shell.openExternal(mailtoUrl(draft));
      return { status: 200, body: { saved: false } };
    }
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: join(app.getPath("downloads"), draft.fileName),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return { status: 200, body: { saved: false } };
    await writeFile(filePath, draft.data);
    await shell.openExternal(mailtoUrl(draft));
    shell.showItemInFolder(filePath);
    return { status: 200, body: { saved: true } };
  });

  // Key lifecycle (settings). Each needs the secret typed again; device unlock never counts.
  ipcMain.handle("kleaf:change-passphrase", (event, current: unknown, newPassphrase: unknown) => {
    fromApp(event);
    const checked = unlockSecret(current);
    if (!checked) return invalid("Enter the passphrase or the recovery key.");
    if (typeof newPassphrase !== "string" || !newPassphrase) return invalid("Choose a passphrase.");
    return call({ op: "changePassphrase", current: checked, newPassphrase });
  });
  ipcMain.handle("kleaf:reissue-recovery-key", (event, passphrase: unknown) => {
    fromApp(event);
    if (typeof passphrase !== "string") return invalid("Enter the passphrase.");
    return call({ op: "reissueRecoveryKey", passphrase });
  });
  ipcMain.handle("kleaf:confirm-recovery-key", (event, recoveryKey: unknown) => {
    fromApp(event);
    if (typeof recoveryKey !== "string") return invalid("Enter the recovery key.");
    return call({ op: "confirmRecoveryKey", recoveryKey });
  });
  ipcMain.handle("kleaf:check-passphrase", (event, passphrase: unknown) => {
    fromApp(event);
    if (typeof passphrase !== "string") return invalid("Enter the passphrase.");
    return call({ op: "checkPassphrase", passphrase });
  });
  ipcMain.handle("kleaf:reveal-key", (event, passphrase: unknown) => {
    fromApp(event);
    if (typeof passphrase !== "string") return invalid("Enter the passphrase.");
    return call({ op: "revealKey", passphrase });
  });

  ipcMain.handle("kleaf:idle-period", (event) => (fromApp(event), idlePeriod()));

  ipcMain.handle("kleaf:updates", (event) => (fromApp(event), updates.state()));
  ipcMain.handle("kleaf:set-update-check", async (event, on: unknown) => {
    fromApp(event);
    if (typeof on !== "boolean") return invalid("Turn the update check on or off.");
    await updates.setOn(on);
    return { status: 200, body: null };
  });
  ipcMain.handle("kleaf:restart-to-update", (event) => (fromApp(event), updates.restart()));

  // Whether it listens: a connector that could not start at launch shows off.
  ipcMain.handle("kleaf:local-connector", async (event) => {
    fromApp(event);
    const reply = await call({ op: "connectorStatus" });
    const bridge = process.platform === "win32" ? "kleaf-mcp.exe" : "kleaf-mcp";
    return {
      // The Store's package moves with every update, so its bridge has a command of its own
      // (desktop/resources/appx-extensions.xml) where Windows keeps app commands.
      bridgePath: process.windowsStore
        ? join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WindowsApps", bridge)
        : app.isPackaged ? join(process.resourcesPath, bridge) : join(ROOT, "service/build/native", `${process.platform}-${process.arch}`, bridge),
      connectorDir: process.env.KLEAF_CONNECTOR_DIR,
      on: (reply.body as { on?: boolean } | null)?.on === true };
  });
  ipcMain.handle("kleaf:set-local-connector", async (event, on: unknown) => {
    fromApp(event);
    if (typeof on !== "boolean") return invalid("Turn the local connector on or off.");
    const reply = await call({ op: "connector", on });
    if (reply.status !== 200) return reply;
    connectorOn = on;
    await saveSettings({ localConnector: on });
    // The top bar's agent indicator, in every window, follows the switch.
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("kleaf:changed", { kind: "agents", changeSource: "desktop" } satisfies LocalChange);
    return { status: 200, body: null };
  });

  ipcMain.handle("kleaf:set-idle-period", async (event, minutes: unknown) => {
    fromApp(event);
    if (!isIdlePeriod(minutes)) return invalid("Choose one of the offered idle periods.");
    await saveSettings({ idlePeriodMinutes: minutes });
    idleLock.setPeriod(minutes * MINUTE);
    return { status: 200, body: null };
  });
}

// ── start ───────────────────────────────────────────────────────────────────

if (!app.requestSingleInstanceLock()) {
  // A second copy on the same user data would be a second writer: hand over.
  app.quit();
} else {
  // A business file on the command line ("Open in kleaf" in Explorer, the Linux desktop
  // entry, a terminal) opens locked; a second start hands its command line to this one.
  const commandLineFile = (argv: string[], cwd: string) => businessFileArgument(argv, { defaultApp: Boolean(process.defaultApp), cwd });
  app.on("second-instance", (_event, argv, cwd) => {
    const path = commandLineFile(argv, cwd);
    if (!path) return void createWindow();
    const win = focusedOrFirst() ?? createWindow();
    if (!BACKGROUND_WINDOWS) win.focus();
    void openBusinessFileAt(win, path);
  });

  // macOS: a business file opened in Finder (a document package of the app's
  // file type). One opened to launch the app, like one on its command line, is
  // the business file it starts on.
  let launchFile = commandLineFile(process.argv, process.cwd());
  app.on("open-file", (event, path) => {
    event.preventDefault();
    if (app.isReady()) void openBusinessFileAt(focusedOrFirst() ?? createWindow(), path);
    else launchFile = path;
  });

  app.whenReady().then(async () => {
    if (!app.isPackaged) app.dock?.setIcon(join(DIST, "favicon.png"));
    // A damaged settings file stops the launch: read as empty it would quietly turn every setting back to its default.
    const saved = await readSettings().catch((error: Error) => {
      language = pickLanguage(app.getPreferredSystemLanguages());
      dialog.showErrorBox(t("kleaf's settings can't be read"), `${t("Repair or delete this file, then start kleaf again:")}\n${SETTINGS_FILE}\n\n${error.message}`);
      app.exit(1);
      throw error;
    });
    language = pickLanguage([saved.language, ...app.getPreferredSystemLanguages()]);
    if (launchFile && !isBusinessFile(launchFile)) refuseNotBusinessFile(launchFile);
    else if (launchFile) await rememberBusinessFile(launchFile);
    protocol.handle("app", async (request) => {
      const url = new URL(request.url);
      if (url.host !== "kleaf") return new Response("Not found", { status: 404 });
      if (url.pathname.startsWith("/api/")) {
        const reply = await call({ op: "api", method: request.method, path: url.pathname, body: await request.text() });
        // no-store: nothing from the records may land in Chromium's disk cache.
        const headers = { "Cache-Control": "no-store" };
        return reply.contentType // a stored file's bytes (GET /api/files/<id>)
          ? new Response(reply.body as Uint8Array<ArrayBuffer>, { status: reply.status, headers: { ...headers, "Content-Type": reply.contentType } })
          : Response.json(reply.body, { status: reply.status, headers });
      }
      const file = resolve(DIST, `.${decodeURIComponent(url.pathname)}`);
      const isAsset = file.startsWith(DIST + sep) && existsSync(file) && statSync(file).isFile();
      // Any other path is a client-side route of the SPA.
      const page = await net.fetch(pathToFileURL(isAsset ? file : join(DIST, "index.html")).toString());
      const headers = new Headers(page.headers);
      headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
      return new Response(page.body, { status: page.status, headers });
    });
    // The app protocol reads its pages from dist/ with file: requests, which the session must let through.
    applyNetworkPolicy(session.defaultSession, { origin: ORIGIN, files: `${pathToFileURL(DIST).href}/` });
    // The update host's name is looked up by the operating system, as for any program. Chromium's
    // own resolver would query the DNS servers itself and may open an HTTPS connection to them.
    app.configureHostResolver({ enableBuiltInResolver: false, secureDnsMode: "off" });
    updates = createUpdater();

    // Every browser-style download asks where to save; cancelling writes nothing.
    session.defaultSession.on("will-download", (event, item, contents) => {
      const win = BrowserWindow.fromWebContents(contents);
      const options = { defaultPath: join(app.getPath("downloads"), item.getFilename()) };
      const filePath = win ? dialog.showSaveDialogSync(win, options) : dialog.showSaveDialogSync(options);
      if (filePath) item.setSavePath(filePath);
      else event.preventDefault();
    });

    registerIpc();
    void idlePeriod().then((minutes) => idleLock.setPeriod(minutes * MINUTE));
    Menu.setApplicationMenu(buildMenu());
    // Sleep locks on every OS; Electron reports screen lock on macOS and Windows only.
    powerMonitor.on("suspend", () => void lockEverywhere());
    powerMonitor.on("lock-screen", () => void lockEverywhere());
    connectorOn = saved.localConnector === true;
    startService();
    createWindow();
    void updates.start(); // at launch, then daily, while the setting is on
  });

  app.on("window-all-closed", () => app.quit());

  // Lock before quitting so the database closes cleanly after any running write.
  app.on("before-quit", (event) => {
    // Preferences such as the interface language live in localStorage, which
    // Chromium writes to disk lazily: a choice made just before quitting is kept.
    session.defaultSession.flushStorageData();
    if (quitting || !service) return;
    event.preventDefault();
    quitting = true;
    idleLock.disarm();
    void call({ op: "lock" })
      .then(reportBackupFailure)
      .finally(() => app.quit());
  });
}
