// The desktop shell's preload API (desktop/preload.ts), present only when the
// app runs in the Electron window. Lifecycle calls answer like the API: a
// status and a JSON body, the body of an error being the RpcError's JSON.
import type { AgentActivity } from "@/lib/activity-labels";
import { t } from "@/lib/i18n";
import type { ChangeKind } from "@/shared/rpc-catalogue";

export type DesktopReply<T = unknown> = { status: number; body: T };
export type DesktopError = { code?: string; message?: string };

/** Whether the shell answered with success: the body is then the result, not an error. */
export const succeeded = <T>(reply: DesktopReply<T | DesktopError>): reply is DesktopReply<T> => reply.status === 200;
/**
 * `keyringUnlock`: the unlock screen tries "Remember on this computer" before asking for the passphrase.
 * `problem`: why the last business file could not be opened at start (it is `path`, and stays unchanged).
 */
export type BusinessFileStatus = { path: string | null; locked: boolean; keyringUnlock?: boolean; problem?: DesktopError };
/** "Remember on this computer" (Linux): offered only with a real desktop keyring. */
export type KeyringSettings = { offered: boolean; on: boolean };
export type UnlockSecret = { passphrase: string } | { recoveryKey: string };
/** Setup's business country (a country preset's key) and, when its preset has none, the business currency. */
export type CountrySetup = { country: string; currency?: string | null };
/** One backup attempt, as the local service records it. */
export type BackupRecord = { at: string; ok: boolean; automatic: boolean; path?: string; message?: string };
export type BackupStatus = { folder: string | null; last: BackupRecord | null };
/**
 * A draft for the person's own mail app: its address, subject and body and,
 * when a document goes with it, the PDF's bytes and suggested file name.
 */
export type EmailDraft = { to: string; subject: string; body: string; fileName?: string; data?: Uint8Array };

/** The draft as a mailto: link, for the dev web build, which has no desktop shell. */
export const mailtoHref = ({ to, subject, body }: Pick<EmailDraft, "to" | "subject" | "body">) => {
  const encode = (text: string) => encodeURIComponent(text.replace(/\n/g, "\r\n"));
  return `mailto:${encodeURIComponent(to)}?subject=${encode(subject)}&body=${encode(body)}`;
};

/**
 * Automatic updates (desktop/updates.ts): `on` is the setting, `lastCheck` the
 * last check of the release feed, `ready` a downloaded version waiting for
 * Restart to update. `channel` says who installs updates: this app ("github"),
 * the Microsoft Store ("store"), or the person by hand ("manual": an unsigned
 * Windows installer, whose updates nothing could verify).
 */
export type UpdateState = {
  on: boolean;
  lastCheck: { at: string; ok: boolean } | null;
  ready: string | null;
  channel: "github" | "store" | "manual";
};

/** The local connector for agents (MCP), off by default. */
export type LocalConnectorState = { bridgePath?: string; connectorDir?: string; on: boolean };

export { DEFAULT_IDLE_PERIOD_MINUTES, IDLE_PERIOD_MINUTES } from "./idle-periods";

/**
 * The window has no native title bar (desktop/window-chrome.ts). `controls`
 * says who draws minimise, maximise and close: "native" is macOS and its
 * traffic lights, "custom" the app's own, top-right (Windows and Linux).
 */
export type WindowChrome = { platform: string; controls: "native" | "custom" };
export type WindowCommand = "minimize" | "toggle-maximize" | "close";
export type WindowState = { maximized: boolean; fullScreen: boolean };
/** The application menu's commands the app offers where the OS shows no menu bar. */
export type MenuCommand = "new-window" | "open-business-file" | "lock" | "quit" | "zoom-in" | "zoom-out" | "reset-zoom" | "toggle-full-screen";

export type KleafDesktop = {
  /** The computer's locale for formats (Electron's app.getSystemLocale()), e.g. "de-DE". */
  systemLocale: string;
  windowChrome: WindowChrome;
  windowState(): Promise<WindowState>;
  /** Minimises, maximises (or restores) or closes this window. */
  windowControl(command: WindowCommand): Promise<void>;
  /** Runs an item of the application menu, as its keyboard shortcut would. */
  menuCommand(id: MenuCommand): Promise<void>;
  /** This window was maximised, restored, or entered or left full screen. */
  onWindowState(callback: (state: WindowState) => void): () => void;
  status(): Promise<DesktopReply<BusinessFileStatus>>;
  /** The interface language, for the shell's own dialogs and notification. */
  setLanguage(language: string): void;
  /** Asks where to save the new business file, seeded from its country preset; null when the person cancels. */
  create(passphrase: string, setup: CountrySetup): Promise<DesktopReply<{ recoveryKey: string } | DesktopError> | null>;
  /** Asks which business file to open; the window then reloads. */
  open(): Promise<void>;
  unlock(secret: UnlockSecret): Promise<DesktopReply<null | DesktopError>>;
  /** Unlocks with the desktop keyring's entry; an error says why the passphrase is needed instead. */
  unlockWithKeyring(): Promise<DesktopReply<null | DesktopError>>;
  keyringSettings(): Promise<DesktopReply<KeyringSettings | DesktopError>>;
  /** Adds the keyring slot, proven by the passphrase, and keeps its secret in the desktop keyring. */
  rememberOnThisComputer(passphrase: string): Promise<DesktopReply<null | DesktopError>>;
  /** Removes the keyring slot and deletes the keyring entry. */
  forgetOnThisComputer(): Promise<DesktopReply<null | DesktopError>>;
  lock(): Promise<void>;
  backupStatus(): Promise<DesktopReply<BackupStatus | null>>;
  /** Asks for the backup folder; null when the person cancels. */
  chooseBackupFolder(): Promise<DesktopReply<null | DesktopError> | null>;
  /** Backs up the open business file into the backup folder now. */
  backUp(): Promise<DesktopReply<BackupRecord | DesktopError>>;
  /** Asks which backup to restore and returns its file name; null when the person cancels. */
  chooseBackup(): Promise<string | null>;
  /**
   * Asks where to save the restored business file (null when cancelled), then
   * restores the chosen backup. A 200 carries the closed business file's automatic backup attempt.
   */
  restore(secret: UnlockSecret): Promise<DesktopReply<BackupRecord | null | DesktopError> | null>;
  /** Writes text to the clipboard; the window's own clipboard access is refused. */
  copyText(text: string): Promise<void>;
  /**
   * Opens a mailto draft in the person's mail app. With a document, first asks
   * where to save the PDF (a file name only; the shell picks the folder in a
   * native dialog) and reveals the saved file afterwards. Nothing is sent.
   */
  emailDraft(draft: EmailDraft): Promise<DesktopReply<{ saved: boolean } | DesktopError>>;
  /** Rewraps only the passphrase slot; the current passphrase or the recovery key proves it. */
  changePassphrase(current: UnlockSecret, newPassphrase: string): Promise<DesktopReply<null | DesktopError>>;
  /** Shows a new recovery key; the old one works until `confirmRecoveryKey`. */
  reissueRecoveryKey(passphrase: string): Promise<DesktopReply<{ recoveryKey: string } | DesktopError>>;
  confirmRecoveryKey(recoveryKey: string): Promise<DesktopReply<null | DesktopError>>;
  /** The raw database key as hex, for standard SQLCipher tools. Never store it. */
  /** Whether this is the business file's passphrase; it opens nothing. */
  checkPassphrase(passphrase: string): Promise<DesktopReply<{ ok: true } | DesktopError>>;
  revealKey(passphrase: string): Promise<DesktopReply<{ databaseKey: string } | DesktopError>>;
  /** Minutes with no input before the business file locks, saved on this computer. */
  idlePeriod(): Promise<number>;
  /** Saves one of IDLE_PERIOD_MINUTES; it applies at once. */
  setIdlePeriod(minutes: number): Promise<DesktopReply<null | DesktopError>>;
  updates(): Promise<UpdateState>;
  /** Turns the update check on or off; off stops all update traffic at once. */
  setUpdateCheck(on: boolean): Promise<DesktopReply<null | DesktopError>>;
  /** Backs up and locks the open business file, then installs the downloaded update and restarts. */
  restartToUpdate(): Promise<DesktopReply<null | DesktopError>>;
  localConnector(): Promise<LocalConnectorState>;
  /** Turns the local connector on (it listens on a Unix socket of this user account) or off. */
  setLocalConnector(on: boolean): Promise<DesktopReply<null | DesktopError>>;
  /** The update state changed: a check ran, or an update is ready. */
  onUpdateState(callback: (state: UpdateState) => void): () => void;
  /** Another window unlocked the business file. */
  onStateChanged(callback: () => void): () => void;
  /** Something changed: a save in any window, or by an agent; `kind` says what (src/shared/rpc-catalogue.ts). */
  onChanged(callback: (change?: { kind: ChangeKind; changeSource: string }) => void): () => void;
  /** Changes an agent made through the local connector, grouped by agent (desktop/agent-notice.ts). */
  onAgentActivity?(callback: (activity: AgentActivity) => void): () => void;
};

export const desktop = (globalThis as { kleafDesktop?: KleafDesktop }).kleafDesktop;

const RESTORE_EVENT = "kleaf:show-restore";

/** Shows the restore screen over the app (Settings → Backups); the gate listens for it. */
export const showRestoreScreen = () => window.dispatchEvent(new Event(RESTORE_EVENT));

export function onShowRestoreScreen(callback: () => void) {
  window.addEventListener(RESTORE_EVENT, callback);
  return () => window.removeEventListener(RESTORE_EVENT, callback);
}

/** Copies text to the clipboard, through the shell in the desktop app. */
export const copyText = (text: string) => (desktop ? desktop.copyText(text) : navigator.clipboard.writeText(text));

export const MIN_PASSPHRASE_LENGTH = 8;

/** Why a new passphrase (typed twice) is refused, per field; empty when it is fine. */
export function passphraseProblems(passphrase: string, repeated: string): { next?: string; repeated?: string } {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) return { next: t("Use at least 8 characters.") };
  if (passphrase !== repeated) return { repeated: t("The passphrases do not match.") };
  return {};
}

/** What to tell the person when a lifecycle call fails. */
export function desktopErrorText(body: unknown) {
  const { code, message } = (body ?? {}) as DesktopError;
  if (code === "WRONG_PASSPHRASE") return t("The passphrase is not correct. Check it and try again.");
  return t(message || "Something went wrong. Please try again.");
}
