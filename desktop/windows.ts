// The app's windows and its application menu. Every window loads the app from
// app://kleaf/ with the preload API and nothing else, and the menu is built
// from the contract's one list of commands (MENU_COMMANDS).
import { BrowserWindow, Menu, shell, type IpcMainEvent, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from "electron";
import { join } from "node:path";

import { NEW_ISSUE_URL } from "../src/shared/project-links";
import { desktopChannel, MENU_COMMANDS, type AppMenuCommand, type DesktopEvents, type WindowControls } from "../src/shared/desktop-contract";
import type { Translate } from "../src/shared/i18n-core";
import { WINDOW_SIZE } from "../src/shared/shell-chrome";
import { APP_NAME, APP_ORIGIN, BUILD } from "./layout.mjs";
import { SPELLCHECK } from "./network-policy";
import { frameOptions, windowState } from "./window-chrome";

/** Whether `url` is one of the app's own pages. */
export const isAppUrl = (url: string | undefined) => Boolean(url?.startsWith(`${APP_ORIGIN}/`));

/** The window a preload call came from; a call from anything but the app's own pages is refused. */
export function fromApp(event: IpcMainInvokeEvent | IpcMainEvent) {
  if (!isAppUrl(event.senderFrame?.url)) throw new Error("Refused: not a kleaf window.");
  return BrowserWindow.fromWebContents(event.sender)!;
}

export function broadcast<E extends keyof DesktopEvents>(event: E, ...value: DesktopEvents[E] extends undefined ? [] : [DesktopEvents[E]]) {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(desktopChannel("event", event), ...value);
}

export function reloadAll() {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.reload();
}

/** Closes every window but `keep`, so nothing from the previous business file stays open. */
export function closeOthers(keep: BrowserWindow) {
  for (const win of BrowserWindow.getAllWindows()) if (win !== keep) win.destroy();
}

/** Loads the app's start page: a route of a previous business file means nothing in another. */
export const loadStart = (win: BrowserWindow) => void win.loadURL(`${APP_ORIGIN}/`);

export function createWindow({
  root,
  controls,
  hidden,
  onPersonInput,
}: {
  /** The repository, or the staged app: where BUILD's paths start. */
  root: string;
  controls: WindowControls;
  /** Test runs keep their windows hidden: Chromium still renders, lays out and screenshots them. */
  hidden: boolean;
  onPersonInput(input: Electron.InputEvent): void;
}) {
  const win = new BrowserWindow({
    ...WINDOW_SIZE,
    show: !hidden,
    title: APP_NAME,
    icon: appIcon(root),
    // No native title bar on any OS (window-chrome.ts).
    ...frameOptions(controls),
    webPreferences: {
      preload: join(root, BUILD.preload),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: SPELLCHECK,
    },
  });
  win.webContents.on("input-event", (_event, input) => onPersonInput(input));
  win.webContents.setWindowOpenHandler(({ url }) => {
    // "Report an issue": the person's own browser opens the public tracker; the app sends nothing.
    if (url.startsWith(`${NEW_ISSUE_URL}?`)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    // A contact's email or phone link (a table's contact cell): the person's own mail or phone app opens it.
    if (/^(mailto|tel):/.test(url)) void shell.openExternal(url);
  });
  // A page's beforeunload must never keep records on screen through a lock.
  win.webContents.on("will-prevent-unload", (event) => event.preventDefault());
  // The app draws the maximise button and the room for the traffic lights from this.
  const sendWindowState = () => win.webContents.send(desktopChannel("event", "windowState"), windowState(win));
  win.on("maximize", sendWindowState);
  win.on("unmaximize", sendWindowState);
  win.on("enter-full-screen", sendWindowState);
  win.on("leave-full-screen", sendWindowState);
  loadStart(win);
  return win;
}

/** The app's icon, which the build copies into dist/ (from source, the dock shows it too). */
export const appIcon = (root: string) => join(root, BUILD.dist, "favicon.png");

/**
 * The application menu, its commands from MENU_COMMANDS with their labels in
 * the interface language. On macOS a role item keeps the system's own
 * shortcut; elsewhere every command takes the one the app's menu button shows.
 */
export function buildMenu({
  platform,
  t,
  run,
}: {
  platform: NodeJS.Platform;
  t: Translate;
  /** The app's own commands; the others are Electron roles. */
  run: Record<AppMenuCommand, () => void>;
}) {
  const isMac = platform === "darwin";
  const items = (menu: (typeof MENU_COMMANDS)[number]["menu"]): MenuItemConstructorOptions[] =>
    MENU_COMMANDS.filter((command) => command.menu === menu).flatMap((command): MenuItemConstructorOptions[] => {
      const separator = "separated" in command ? [{ type: "separator" as const }] : [];
      // macOS quits from the app menu, so its File menu ends in Close.
      if (isMac && command.id === "quit") return [...separator, { role: "close" }];
      const role = "role" in command ? command.role : undefined;
      return [
        ...separator,
        {
          id: command.id,
          label: t(command.label),
          ...(role ? { role } : { click: run[command.id as AppMenuCommand] }),
          // On macOS a role keeps the system's own shortcut.
          ...(!role || !isMac ? { accelerator: command.accelerator } : {}),
        },
      ];
    });
  return Menu.buildFromTemplate([
    ...(isMac ? [{ role: "appMenu" as const }] : []),
    { label: t("File"), submenu: items("File") },
    { role: "editMenu" },
    {
      // The view menu's own items, with ids so the app's menu button can run them.
      label: t("View"),
      submenu: [{ role: "reload" }, { role: "forceReload" }, { role: "toggleDevTools" }, { type: "separator" }, ...items("View")],
    },
    { role: "windowMenu" },
  ]);
}
