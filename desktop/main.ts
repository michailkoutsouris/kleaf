// The Electron main process (ADR-0001): the start-up wiring. It serves the
// built SPA over the internal app:// protocol and forwards /api calls to the
// local service in a Node utility process (service-client.ts), so no TCP port
// opens. Only this process starts lifecycle operations, each from a native
// dialog or a menu command (session.ts); renderers get the narrow preload API
// and nothing else (ipc.ts). It also runs the update check, the one request
// that leaves the computer (ADR-0004).
import { app, BrowserWindow, Menu, net, Notification, powerMonitor, protocol, safeStorage, session } from "electron";
import { existsSync, statSync } from "node:fs";
import { url as inspectorUrl } from "node:inspector";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { agentActivityText } from "../src/shared/activity-labels";
import { MINUTE_MS } from "../src/shared/business-dates";
import type { RpcName } from "../src/shared/rpc-catalogue";
import type { RpcResult } from "../service/src/routes/registry";
import { createAgentNotice } from "./agent-notice";
import { attentionText, createAttentionNotice } from "./attention-notice";
import { businessFileArgument, businessFileKind } from "./command-line";
import { focusedOrFirst, pickDownloadPathSync, showError, warn } from "./dialogs";
import { readShellEnv } from "./env";
import { createIdleLock, isPersonInput } from "./idle-lock";
import { registerIpc } from "./ipc";
import { createRemember } from "./keyring";
import { APP_ID, APP_NAME, APP_ORIGIN, APP_SCHEME, BUILD, bridgeFile, storeBridgePath } from "./layout.mjs";
import type { Language, Translate } from "../src/shared/i18n-core";
import { message, pickLanguage } from "./messages";
import { applyNetworkPolicy, applyUpdatePolicy, CONTENT_SECURITY_POLICY, isUpdateRequest, testFeed, UPDATE_PARTITION } from "./network-policy";
import { served, type Reply } from "./reply";
import { createServiceClient } from "./service-client";
import { createSession } from "./session";
import { desktopSettings, idlePeriodOf, localConnectorOf } from "./settings";
import { createElectronUpdater } from "./updater";
import { createUpdates, updateChannel } from "./updates";
import { appIcon, broadcast, buildMenu, createWindow as openWindow, reloadAll } from "./windows";
import { windowControls } from "./window-chrome";

/** The repository, or the staged app, which keeps its layout (layout.mjs BUILD). */
const ROOT = resolve(__dirname, "../..");
const DIST = join(ROOT, BUILD.dist);

// A test build: run from source, or the package with its inspector on (desktop/fuses.ts test-build), never a release.
const ENV = readShellEnv(process.env, !app.isPackaged || Boolean(inspectorUrl()));

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
app.setName(APP_NAME);
// Windows shows a notification only for the AUMID of the app's Start menu shortcut: the installers' appId.
if (process.platform === "win32") app.setAppUserModelId(APP_ID);
// No proxy resolution: on Windows it would look up "wpad" (proxy auto-discovery) at start.
app.commandLine.appendSwitch("no-proxy-server");
app.setPath("userData", ENV.userDataDir || join(app.getPath("appData"), APP_NAME));

const settings = desktopSettings(app.getPath("userData"));

/** The interface language of the main process's dialogs, menu and notifications: the window's. */
let language: Language = "en";
const t: Translate = (key, params) => message(language, key, params);

let quitting = false;
const service = createServiceClient({
  entry: join(ROOT, BUILD.service),
  testBuild: ENV.testBuild,
  changed: (change) => {
    broadcast("changed", change);
    agentNotice.changed(change);
  },
  // The key went with the process: every window goes back to the unlock screen.
  stopped: () => {
    if (!quitting) reloadAll();
  },
});
const { call } = service;

// "Remember on this computer" (Linux): the keyring slot's secret, kept through safeStorage.
const remember = createRemember({ call, safeStorage, platform: process.platform, file: join(app.getPath("userData"), "keyring.json") });

const idleLock = createIdleLock(idlePeriodOf({}) * MINUTE_MS, () => void businessFile.lockEverywhere());

const nativeNotificationShow = Notification.prototype.show;

/**
 * Shows an OS notification that brings the window forward on click.
 * Skipped when notifications are unsupported, or in background e2e runs
 * (`ENV.backgroundWindows`) unless a test overrides `Notification.prototype.show`
 * to capture notices in memory.
 */
function notify({ title, body }: { title: string; body: string }) {
  if (!Notification.isSupported()) return;
  if (ENV.backgroundWindows && Notification.prototype.show === nativeNotificationShow) return;
  const notification = new Notification({ title, body });
  notification.on("click", () => {
    const win = focusedOrFirst();
    if (!win) return;
    win.show();
    win.focus();
  });
  notification.show();
}

/** The one notification of this run: how many records Needs attention lists at the first unlock. */
const attentionNotice = createAttentionNotice({
  count: async () => {
    const reply = await call({ op: "rpc", name: "reminders.listReminders" satisfies RpcName });
    if (!served(reply)) throw new Error(`reminders.listReminders: ${JSON.stringify((reply as { body: unknown }).body)}`);
    return (reply.body as RpcResult<"reminders.listReminders">).counts.total;
  },
  show: (count) => notify({ title: APP_NAME, body: attentionText(count, t) }),
});

/** What an agent changes: a toast in every window, and the operating system's notification while kleaf is in the background. */
const agentNotice = createAgentNotice({
  deliver: (activity) => {
    broadcast("agentActivity", activity);
    if (!BrowserWindow.getFocusedWindow()) notify(agentActivityText(activity, t));
  },
});

const businessFile = createSession({
  call,
  testBuild: ENV.testBuild,
  settings,
  remember,
  idleLock,
  t,
  afterFirstUnlock: () => void attentionNotice.afterUnlock(),
});

/** Who draws minimise, maximise and close: macOS, or the app itself (window-chrome.ts). */
const WINDOW_CONTROLS = windowControls(process.platform, ENV.customWindowControls);

const createWindow = () =>
  openWindow({
    root: ROOT,
    controls: WINDOW_CONTROLS,
    hidden: ENV.backgroundWindows,
    onPersonInput: (input) => isPersonInput(input) && idleLock.touch(),
  });

const windowFor = () => focusedOrFirst() ?? createWindow();

function applyMenu() {
  Menu.setApplicationMenu(
    buildMenu({
      platform: process.platform,
      t,
      run: {
        "new-window": () => void createWindow(),
        "open-business-file": () => void businessFile.openChosen(windowFor()),
        lock: () => void businessFile.lockEverywhere(),
      },
    }),
  );
}

function setLanguage(value: string) {
  const next = pickLanguage([value]);
  if (next === language) return;
  language = next;
  void settings.update({ language });
  if (app.isReady()) applyMenu();
}

function createAppUpdates() {
  // A test's local fake release feed; a release's feed is the project's GitHub Releases (app-update.yml).
  const feed = testFeed(ENV.updateFeed);
  const { updater, abortRequests } = createElectronUpdater({ feed, packaged: app.isPackaged, userData: app.getPath("userData") });
  const updateSession = session.fromPartition(UPDATE_PARTITION, { cache: false });
  const updates = createUpdates({
    updater,
    settings: { read: settings.read, save: settings.update },
    prepare: businessFile.prepareForUpdate,
    stopTraffic: () => {
      abortRequests();
      void updateSession.closeAllConnections();
    },
    channel: updateChannel(process.platform, process.windowsStore === true),
    changed: (state) => broadcast("updateState", state),
    installFailed: (detail) =>
      void warn(t("The update could not be installed"), `${detail}\n\n${t("kleaf keeps running this version. Your records are safe in the business file.")}`),
  });
  applyUpdatePolicy(updateSession, (url) => updates.allowsTraffic() && isUpdateRequest(url, feed));
  return updates;
}

/** The MCP bridge an agent's client is given to start. */
function bridgePath() {
  if (process.windowsStore) return storeBridgePath(process.env.LOCALAPPDATA ?? "");
  const bridge = bridgeFile(process.platform);
  return app.isPackaged ? join(process.resourcesPath, bridge) : join(ROOT, BUILD.native, `${process.platform}-${process.arch}`, bridge);
}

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
    const win = windowFor();
    if (!ENV.backgroundWindows) win.focus();
    void businessFile.openAt(win, path);
  });

  // macOS: a business file opened in Finder (a document package of the app's
  // file type). One opened to launch the app, like one on its command line, is
  // the business file it starts on.
  let launchFile = commandLineFile(process.argv, process.cwd());
  app.on("open-file", (event, path) => {
    event.preventDefault();
    if (app.isReady()) void businessFile.openAt(windowFor(), path);
    else launchFile = path;
  });

  app.whenReady().then(async () => {
    if (!app.isPackaged) app.dock?.setIcon(appIcon(ROOT));
    // A damaged settings file stops the launch: read as empty it would quietly turn every setting back to its default.
    const saved = await settings.read().catch((error: Error) => {
      language = pickLanguage(app.getPreferredSystemLanguages());
      showError(t("kleaf's settings can't be read"), `${t("Repair or delete this file, then start kleaf again:")}\n${settings.file}\n\n${error.message}`);
      app.exit(1);
      throw error;
    });
    language = pickLanguage([saved.language, ...app.getPreferredSystemLanguages()]);
    if (launchFile && businessFileKind(launchFile) === "not-a-business-file") businessFile.refuseNotBusinessFile(launchFile);
    else if (launchFile) await businessFile.rememberBusinessFile(launchFile);
    protocol.handle(APP_SCHEME, async (request) => {
      const url = new URL(request.url);
      if (url.host !== APP_NAME) return new Response("Not found", { status: 404 });
      if (url.pathname.startsWith("/api/")) {
        const reply: Reply = await call({ op: "api", method: request.method, path: url.pathname, body: await request.text() });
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
    applyNetworkPolicy(session.defaultSession, { origin: APP_ORIGIN, files: `${pathToFileURL(DIST).href}/` });
    // The update host's name is looked up by the operating system, as for any program. Chromium's
    // own resolver would query the DNS servers itself and may open an HTTPS connection to them.
    app.configureHostResolver({ enableBuiltInResolver: false, secureDnsMode: "off" });
    const updates = createAppUpdates();

    // Every browser-style download asks where to save; cancelling writes nothing.
    session.defaultSession.on("will-download", (event, item, contents) => {
      const filePath = pickDownloadPathSync(BrowserWindow.fromWebContents(contents), item.getFilename());
      if (filePath) item.setSavePath(filePath);
      else event.preventDefault();
    });

    registerIpc({
      call,
      session: businessFile,
      remember,
      updates,
      idlePeriod: async () => idlePeriodOf(await settings.read()),
      setIdlePeriod: async (minutes) => {
        await settings.update({ idlePeriodMinutes: minutes });
        idleLock.setPeriod(minutes * MINUTE_MS);
      },
      setConnector: async (on) => {
        service.setConnectorOn(on);
        await settings.update({ localConnector: on });
      },
      bridgePath,
      connectorDir: ENV.connectorDir,
      windowChrome: { platform: process.platform, controls: WINDOW_CONTROLS },
      setLanguage,
      t,
    });
    idleLock.setPeriod(idlePeriodOf(saved) * MINUTE_MS);
    applyMenu();
    // Sleep locks on every OS; Electron reports screen lock on macOS and Windows only.
    powerMonitor.on("suspend", () => void businessFile.lockEverywhere());
    powerMonitor.on("lock-screen", () => void businessFile.lockEverywhere());
    service.setConnectorOn(localConnectorOf(saved));
    service.start();
    createWindow();
    void updates.start(); // at launch, then daily, while the setting is on
  });

  app.on("window-all-closed", () => app.quit());

  // Lock before quitting so the database closes cleanly after any running write and backup.
  app.on("before-quit", (event) => {
    // Preferences such as the interface language live in localStorage, which
    // Chromium writes to disk lazily: a choice made just before quitting is kept.
    session.defaultSession.flushStorageData();
    if (quitting || !service.running()) return;
    event.preventDefault();
    quitting = true;
    void businessFile.closeToQuit().finally(() => app.quit());
  });
}
