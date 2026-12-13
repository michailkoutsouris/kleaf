// The one contract between the desktop shell's main process (desktop/ipc.ts),
// its preload (desktop/preload.ts) and the window (src/lib/desktop.ts). Every
// call, event and value the preload exposes is declared here once: the preload
// is generated from these lists, main.ts must implement every call (its handler
// table is typed by `DesktopCalls`), and the window gets `KleafDesktop` from
// the same types. Business-file types come from the local service, not copies.
//
// Replies: a call whose work can be refused answers a `Reply` (a status and a
// JSON body, an error's body being the RpcError's JSON, like the API); a read
// that cannot fail answers its value; a command answers nothing. A native
// dialog the person cancels answers null.
import type { CountrySetup } from "../../service/src/local/business-settings";
import type { BackupRecord, LocalChange, UnlockSecret } from "../../service/src/local/service";
import type { ServiceResult } from "../../service/src/local/process-adapter";
import type { LoggedChange } from "../../service/src/routes/types";
import type { ErrorBodyFor } from "./errors";

export type { BackupRecord, LocalChange, UnlockSecret };

/** Changes one agent made, oldest first, as the shell hands them to the window. */
export type AgentActivity = { agent: string; changes: LoggedChange[] };

/** Where the preload puts the API in the window: `globalThis.kleafDesktop`. */
export const DESKTOP_GLOBAL = "kleafDesktop";

/** A refused call's body (src/shared/errors.ts); word it with errorText. */
export type DesktopError = Partial<ErrorBodyFor>;
export type DesktopReply<T = unknown> = { status: number; body: T };
/** A call's answer: the result with status 200, else the error. */
type Reply<T> = DesktopReply<T | DesktopError>;

/** Whether the shell answered with success: the body is then the result, not an error. */
export const succeeded = <T>(reply: DesktopReply<T | DesktopError>): reply is DesktopReply<T> => reply.status === 200;

/**
 * `keyringUnlock`: the unlock screen tries "Remember on this computer" before asking for the passphrase.
 * `problem`: why the last business file could not be opened at start (it is `path`, and stays unchanged).
 */
export type BusinessFileStatus = Pick<ServiceResult<"status">, "path" | "locked"> &
  Partial<ServiceResult<"status">> & {
    keyringUnlock?: boolean;
    problem?: DesktopError;
    /** Test builds only: the database connection settings (desktop/e2e/packaged.spec.ts). */
    connections?: ServiceResult<"connectionSettings">;
  };
/** "Remember on this computer" (Linux): offered only with a real desktop keyring. */
export type KeyringSettings = { offered: boolean; on: boolean };
export type BackupStatus = { folder: string | null; last: BackupRecord | null };
/** The local connector for agents (MCP), off by default. `connectorDir` is set only by the tests. */
export type LocalConnectorState = { bridgePath?: string; connectorDir?: string; on: boolean };

/**
 * A draft for the person's own mail app: its address, subject and body and,
 * when a document goes with it, the PDF's bytes and suggested file name.
 */
export type EmailDraft = { to: string; subject: string; body: string; fileName?: string; data?: Uint8Array };

/** The last check of the release feed: when it ran, and whether it (and any download) succeeded. */
export type LastCheck = { at: string; ok: boolean };
/**
 * Who installs updates: this app from GitHub Releases ("github"), the
 * Microsoft Store ("store"), or the person by hand ("manual": an unsigned
 * Windows installer, whose updates nothing could verify).
 */
export type UpdateChannel = "github" | "store" | "manual";
/** Automatic updates (desktop/updates.ts): `on` is the setting, `ready` a downloaded version waiting for Restart to update. */
export type UpdateState = { on: boolean; lastCheck: LastCheck | null; ready: string | null; channel: UpdateChannel };

/** "native": the OS draws the window buttons (macOS's traffic lights). "custom": the app draws them (Windows, Linux). */
export type WindowControls = "native" | "custom";
export type WindowChrome = { platform: string; controls: WindowControls };
export type WindowState = { maximized: boolean; fullScreen: boolean };

export const WINDOW_COMMANDS = ["minimize", "toggle-maximize", "close"] as const;
export type WindowCommand = (typeof WINDOW_COMMANDS)[number];

/**
 * The application menu's commands, defined once: main.ts builds the menu from
 * them and the app's menu button (Windows, Linux) offers them. `label` is an
 * i18n key; `accelerator` is Electron's, as it acts on Windows and Linux (on
 * macOS a `role` item keeps the system's own); `aria` spells it for
 * aria-keyshortcuts where the shown key differs.
 */
export const MENU_COMMANDS = [
  { id: "new-window", menu: "File", label: "New Window", accelerator: "CmdOrCtrl+N" },
  { id: "open-business-file", menu: "File", label: "Open Business File…", accelerator: "CmdOrCtrl+O" },
  { id: "lock", menu: "File", label: "Lock", accelerator: "CmdOrCtrl+L", separated: true },
  { id: "quit", menu: "File", role: "quit", label: "Quit", accelerator: "CmdOrCtrl+Q", separated: true },
  { id: "reset-zoom", menu: "View", role: "resetZoom", label: "Actual Size", accelerator: "CmdOrCtrl+0" },
  { id: "zoom-in", menu: "View", role: "zoomIn", label: "Zoom In", accelerator: "CmdOrCtrl+Plus", aria: "Control+Shift+=" },
  { id: "zoom-out", menu: "View", role: "zoomOut", label: "Zoom Out", accelerator: "CmdOrCtrl+-" },
  { id: "toggle-full-screen", menu: "View", role: "togglefullscreen", label: "Toggle Full Screen", accelerator: "F11", separated: true },
] as const satisfies readonly {
  id: string;
  /** The native submenu it sits in (its label is a translation key); the list is in menu order. */
  menu: "File" | "View";
  label: string;
  accelerator: string;
  role?: string;
  aria?: string;
  /** A separator goes before it within its menu. */
  separated?: boolean;
}[];
export type MenuCommand = (typeof MENU_COMMANDS)[number]["id"];
/** The commands the app runs itself; the others are Electron roles. */
export type AppMenuCommand = Exclude<(typeof MENU_COMMANDS)[number], { role: string }>["id"];

/** The computer's system, read once from Node's `process.platform` name. */
export type Platform = "mac" | "windows" | "linux";
export const platformOf = (nodePlatform: string): Platform =>
  nodePlatform === "darwin" ? "mac" : nodePlatform === "win32" ? "windows" : "linux";

/** A menu command's shortcut as aria-keyshortcuts spells it on this platform: "Meta+L" on macOS, "Control+L" elsewhere. */
export function ariaShortcut(id: MenuCommand, platform: Platform) {
  const command: (typeof MENU_COMMANDS)[number] = MENU_COMMANDS.find((entry) => entry.id === id)!;
  const keys = "aria" in command ? command.aria : command.accelerator.replace("CmdOrCtrl", "Control");
  return platform === "mac" && command.accelerator.startsWith("CmdOrCtrl") ? keys.replace("Control", "Meta") : keys;
}

/** Every call the window can make: its arguments and its answer. */
export type DesktopCalls = {
  windowState: [[], WindowState];
  /** Minimises, maximises (or restores) or closes this window. */
  windowControl: [[command: WindowCommand], void];
  /** Runs an item of the application menu, as its keyboard shortcut would. */
  menuCommand: [[id: MenuCommand], void];
  status: [[], BusinessFileStatus];
  /** Asks where to save the new business file, seeded from its country preset; null when the person cancels. */
  create: [[passphrase: string, setup: CountrySetup], Reply<{ recoveryKey: string }> | null];
  /** Asks which business file to open; the window then reloads. */
  open: [[], void];
  unlock: [[secret: UnlockSecret], Reply<BackupRecord | null>];
  /** Unlocks with the desktop keyring's entry; an error says why the passphrase is needed instead. */
  unlockWithKeyring: [[], Reply<BackupRecord | null>];
  keyringSettings: [[], Reply<KeyringSettings>];
  /** Adds the keyring slot, proven by the passphrase, and keeps its secret in the desktop keyring. */
  rememberOnThisComputer: [[passphrase: string], Reply<null>];
  /** Removes the keyring slot and deletes the keyring entry. */
  forgetOnThisComputer: [[], Reply<null>];
  lock: [[], void];
  backupStatus: [[], BackupStatus | null];
  /** Asks for the backup folder; null when the person cancels. */
  chooseBackupFolder: [[], Reply<null> | null];
  /** Backs up the open business file into the backup folder now. */
  backUp: [[], Reply<BackupRecord>];
  /** Asks which backup to restore and returns its file name; null when the person cancels. */
  chooseBackup: [[], string | null];
  /**
   * Asks where to save the restored business file (null when cancelled), then
   * restores the chosen backup. A 200 carries the closed business file's automatic backup attempt.
   */
  restore: [[secret: UnlockSecret], Reply<BackupRecord | null> | null];
  /** Writes text to the clipboard; the window's own clipboard access is refused. */
  copyText: [[text: string], void];
  /**
   * Opens a mailto draft in the person's mail app. With a document, first asks
   * where to save the PDF (the shell picks the folder in a native dialog) and
   * reveals the saved file afterwards. Nothing is sent.
   */
  emailDraft: [[draft: EmailDraft], Reply<{ saved: boolean }>];
  /** Rewraps only the passphrase slot; the current passphrase or the recovery key proves it. */
  changePassphrase: [[current: UnlockSecret, newPassphrase: string], Reply<null>];
  /** Shows a new recovery key; the old one works until `confirmRecoveryKey`. */
  reissueRecoveryKey: [[passphrase: string], Reply<{ recoveryKey: string }>];
  confirmRecoveryKey: [[recoveryKey: string], Reply<null>];
  /** Whether this is the business file's passphrase; it opens nothing. */
  checkPassphrase: [[passphrase: string], Reply<{ ok: true }>];
  /** The raw database key as hex, for standard SQLCipher tools. Never store it. */
  revealKey: [[passphrase: string], Reply<{ databaseKey: string }>];
  /** Minutes with no input before the business file locks, saved on this computer. */
  idlePeriod: [[], number];
  /** Saves one of IDLE_PERIOD_MINUTES; it applies at once. */
  setIdlePeriod: [[minutes: number], Reply<null>];
  updates: [[], UpdateState];
  /** Turns the update check on or off; off stops all update traffic at once. */
  setUpdateCheck: [[on: boolean], Reply<null>];
  /** Backs up and locks the open business file, then installs the downloaded update and restarts. */
  restartToUpdate: [[], Reply<null>];
  localConnector: [[], LocalConnectorState];
  /** Turns the local connector on (it listens on a socket of this user account) or off. */
  setLocalConnector: [[on: boolean], Reply<null>];
};
export type DesktopCall = keyof DesktopCalls;

/** The calls, for the preload to expose; typed so that none is missing or extra. */
export const DESKTOP_CALLS = Object.keys({
  windowState: 1, windowControl: 1, menuCommand: 1, status: 1, create: 1, open: 1, unlock: 1, unlockWithKeyring: 1,
  keyringSettings: 1, rememberOnThisComputer: 1, forgetOnThisComputer: 1, lock: 1, backupStatus: 1,
  chooseBackupFolder: 1, backUp: 1, chooseBackup: 1, restore: 1, copyText: 1, emailDraft: 1, changePassphrase: 1,
  reissueRecoveryKey: 1, confirmRecoveryKey: 1, checkPassphrase: 1, revealKey: 1, idlePeriod: 1, setIdlePeriod: 1,
  updates: 1, setUpdateCheck: 1, restartToUpdate: 1, localConnector: 1, setLocalConnector: 1,
} satisfies Record<DesktopCall, 1>) as DesktopCall[];

/** What the main process announces to every window. */
export type DesktopEvents = {
  /** This window was maximised, restored, or entered or left full screen. */
  windowState: WindowState;
  /** The update state changed: a check ran, or an update is ready. */
  updateState: UpdateState;
  /** Another window unlocked the business file. */
  stateChanged: undefined;
  /** Something changed: a save in any window, or by an agent; `kind` says what (src/shared/rpc-catalogue.ts). */
  changed: LocalChange;
  /** Changes an agent made through the local connector, grouped by agent (desktop/agent-notice.ts). */
  agentActivity: AgentActivity;
};
export type DesktopEvent = keyof DesktopEvents;

/** Each event's subscriber in the preload API: `onChanged(callback)` for "changed". */
export const DESKTOP_SUBSCRIPTIONS = {
  onWindowState: "windowState",
  onUpdateState: "updateState",
  onStateChanged: "stateChanged",
  onChanged: "changed",
  onAgentActivity: "agentActivity",
} as const satisfies Record<string, DesktopEvent>;

/** Values the preload reads once, synchronously, so the first render already has them. */
export type DesktopValues = {
  /** The computer's locale for formats (Electron's app.getSystemLocale()), e.g. "de-DE". */
  systemLocale: string;
  /** The computer's languages, most preferred first (app.getPreferredSystemLanguages()): the list the shell's menus pick from too. */
  systemLanguages: string[];
  /** Who draws the window buttons. */
  windowChrome: WindowChrome;
};
export const DESKTOP_VALUES = ["systemLocale", "systemLanguages", "windowChrome"] as const satisfies readonly (keyof DesktopValues)[];

/** Messages the window sends without an answer. */
export type DesktopNotes = {
  /** The interface language, for the shell's own dialogs, menu and notifications. */
  setLanguage: [language: string];
};
export const DESKTOP_NOTES = ["setLanguage"] as const satisfies readonly (keyof DesktopNotes)[];

/** The IPC channel of a call, event, value or note. */
export const desktopChannel = (kind: "call" | "event" | "value" | "note", name: string) => `kleaf:${kind}:${name}`;

type Subscriptions = {
  [K in keyof typeof DESKTOP_SUBSCRIPTIONS]: (
    callback: (value: DesktopEvents[(typeof DESKTOP_SUBSCRIPTIONS)[K]]) => void,
  ) => () => void;
};

/** The preload API, as the window sees it. */
export type KleafDesktop = { [K in DesktopCall]: (...args: DesktopCalls[K][0]) => Promise<DesktopCalls[K][1]> } & Subscriptions &
  DesktopValues & { [K in keyof DesktopNotes]: (...args: DesktopNotes[K]) => void };

/** The preload's API in this window, or undefined outside the desktop app (the dev web build, tests). */
export const desktopApi = (): KleafDesktop | undefined => (globalThis as Record<string, unknown>)[DESKTOP_GLOBAL] as KleafDesktop | undefined;

/**
 * The computer's languages, most preferred first: the shell's list (the one its
 * menus and dialogs pick from), else the browser's in the dev web build.
 */
export const computerLanguages = (): readonly string[] =>
  desktopApi()?.systemLanguages ?? (typeof navigator === "undefined" ? undefined : navigator.languages) ?? NO_LANGUAGES;

// One empty list, so a caller that keeps a result while its inputs are the same sees the same value (Node has no navigator.languages).
const NO_LANGUAGES: readonly string[] = [];
