// The business-file session: which business file is open, and the one lock
// sequence every way out of it shares (the lock menu item and button, sleep and
// screen lock, the idle lock, opening another file, an update, quitting).
// Locking drops the data key (the service closes the database once a running
// write commits); every window then reloads, which discards its query cache and
// all in-memory UI state, so each comes back on the unlock screen.
import type { BrowserWindow } from "electron";

import { MINUTE_MS } from "../src/shared/business-dates";
import { BUSINESS_FILE_EXTENSION, withBusinessFileExtension } from "../src/shared/business-file";
import type { BusinessFileStatus } from "../src/shared/desktop-contract";
import { messageText } from "../src/shared/errors";
import { businessFileKind } from "./command-line";
import { inDocuments, pickPath, pickSavePath, showError, warn } from "./dialogs";
import type { createIdleLock } from "./idle-lock";
import type { createRemember } from "./keyring";
import { served, type Reply, type ServiceCall } from "./reply";
import type { DesktopSettings } from "./settings";
import type { UpdateError } from "./updates";
import { broadcast, closeOthers, loadStart, reloadAll } from "./windows";
import type { Translate } from "../src/shared/i18n-core";

/**
 * How long quitting waits for the lock, which lets the backup under way finish.
 * Long enough for a large business file and a slow drive; a drive that stopped
 * answering must not keep kleaf running. The records are safe either way.
 */
const QUIT_LIMIT_MS = 10 * MINUTE_MS;

export function createSession({
  call,
  testBuild = false,
  settings,
  remember,
  idleLock,
  t,
  afterFirstUnlock,
}: {
  call: ServiceCall;
  /** A test build: status() also carries the database connection settings (packaged.spec.ts). */
  testBuild?: boolean;
  settings: { read(): Promise<DesktopSettings>; update(change: Partial<DesktopSettings>): Promise<void> };
  remember: ReturnType<typeof createRemember>;
  idleLock: ReturnType<typeof createIdleLock>;
  t: Translate;
  /** After an unlock: the Needs attention notification. */
  afterFirstUnlock(): void;
}) {
  const rememberBusinessFile = (path: string) => settings.update({ lastBusinessFile: path });

  /** Closing writes the day's automatic backup; a failure is shown, never hidden. */
  async function reportBackupFailure(reply: Reply) {
    const record = reply.body as { ok?: boolean; message?: string } | null;
    if (reply.status !== 200 || record?.ok !== false) return;
    await warn(
      t("The automatic backup failed"),
      `${t(record.message ?? "")}\n\n${t("Your records are safe in the business file. Settings shows the last backup.")}`,
    );
  }

  /** Locks the business file and reports the backup that closing it wrote. */
  async function close() {
    idleLock.disarm();
    await reportBackupFailure(await call({ op: "lock" }));
  }

  /** Locks in every window. The reload starts at once, so the records are off screen before the computer sleeps. */
  async function lockEverywhere() {
    idleLock.disarm();
    remember.locked(); // until a restart, unlocking takes the passphrase again
    const locked = call({ op: "lock" });
    reloadAll();
    await reportBackupFailure(await locked);
  }

  /** Refuses a path that is not a business file, before anything is closed. */
  function refuseNotBusinessFile(path: string) {
    showError(
      t("This is not a business file"),
      `${path}\n\n${t("kleaf opens only business file folders that it created.")}`,
    );
  }

  /** Opens the business file at `path`, locked, in `win` alone. */
  async function openAt(win: BrowserWindow, path: string) {
    if (businessFileKind(path) === "not-a-business-file") return refuseNotBusinessFile(path);
    // Opening closes the previous business file even when the new one is refused.
    // Closing it here first shows a failed automatic backup instead of hiding it.
    await close();
    const reply = await call({ op: "open", path });
    if (served(reply)) await rememberBusinessFile(path);
    else showError(t("This business file can't be opened"), messageText(reply.body, t));
    closeOthers(win);
    loadStart(win);
  }

  /** A new business file is open (created or restored): the app starts on it next time, in `win` alone. */
  async function startOn(win: BrowserWindow, path: string) {
    await rememberBusinessFile(path);
    closeOthers(win);
    idleLock.arm();
  }

  return {
    reportBackupFailure,
    lockEverywhere,
    openAt,
    startOn,
    refuseNotBusinessFile,
    rememberBusinessFile,

    /** Asks which business file to open, then opens it in `win`. */
    async openChosen(win: BrowserWindow) {
      const path = await pickPath(win, { title: t("Open a business file"), properties: ["openDirectory"] });
      if (path) await openAt(win, path);
    },

    /** Asks where a new business file goes; its path, ending in .kleaf, or null. */
    async chooseNew(win: BrowserWindow, title: string, buttonLabel: string, defaultName: string) {
      const path = await pickSavePath(win, { title, buttonLabel, defaultPath: inDocuments(`${defaultName}${BUSINESS_FILE_EXTENSION}`) });
      return path && withBusinessFileExtension(path);
    },

    /**
     * The service's state. When no business file is selected (a fresh start, or
     * a restarted service process) it selects the last one, locked; when that
     * can't be opened (damaged, or from a newer version), `problem` says why,
     * so the window explains it instead of starting over. `keyringUnlock` tells
     * the unlock screen to try the keyring first.
     */
    async status(): Promise<BusinessFileStatus> {
      const read = async () => {
        const reply = await call({ op: "status" });
        if (!served(reply)) throw new Error(reply.body.message);
        return reply.body;
      };
      let current = await read();
      const last = (await settings.read()).lastBusinessFile;
      let problem: BusinessFileStatus["problem"];
      if (current.path === null && last && businessFileKind(last) !== "not-a-business-file") {
        const opened = await call({ op: "open", path: last });
        if (!served(opened)) problem = opened.body;
        current = await read();
        if (problem) current = { ...current, path: last };
      }
      const connections = testBuild ? await call({ op: "connectionSettings" }) : null;
      return {
        ...current,
        keyringUnlock: remember.offersUnlock(current.keyringSlot),
        ...(problem && { problem }),
        ...(connections && served(connections) && { connections: connections.body }),
      };
    },

    /** After an unlock attempt: a successful one arms the idle lock and tells every window. */
    unlocked<R extends Reply>(reply: R) {
      if (reply.status !== 200) return reply;
      idleLock.arm();
      // Every window, the sender too: it may have reloaded while Argon2 ran.
      broadcast("stateChanged");
      afterFirstUnlock();
      void reportBackupFailure(reply); // the backup written before an upgrade
      return reply;
    },

    /**
     * Before an update installs: backs up the open business file, then locks it once any running write commits.
     * Every other business file gets its backup from the new version, before that version upgrades it (service.ts openDatabase).
     */
    async prepareForUpdate(): Promise<UpdateError | null> {
      const status = await call({ op: "status" });
      const { path, locked } = served(status) ? status.body : { path: null, locked: true };
      if (path && locked) {
        return { code: "LOCKED", message: "Unlock the business file first, so that kleaf can back it up before the update." };
      }
      if (path) {
        const backup = await call({ op: "backUp" });
        if (!served(backup)) return { code: backup.body.code, message: backup.body.message };
      }
      await lockEverywhere();
      return null;
    },

    /** Before quitting: locks, so the database closes cleanly after any running write and backup. Always settles. */
    closeToQuit: () => Promise.race([close(), new Promise<void>((settle) => setTimeout(settle, QUIT_LIMIT_MS))]),
  };
}
