// The preload API's main-process side: one handler per call of the contract
// (src/shared/desktop-contract.ts), each checking what the window sent. The
// table is typed by `DesktopCalls`, so a missing call or a reply of the wrong
// shape fails the typecheck. Only the app's own pages may call (windows.ts fromApp).
import { app, clipboard, ipcMain, Menu, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { basename } from "node:path";
import { writeFile } from "node:fs/promises";

import { BACKUP_EXTENSION } from "../src/shared/business-file";
import {
  DESKTOP_CALLS,
  desktopChannel,
  type DesktopCalls,
  type LocalChange,
  type UnlockSecret,
  type WindowChrome,
} from "../src/shared/desktop-contract";
import { mailtoUrl } from "../src/shared/mailto";
import { isLongEnough, TOO_SHORT } from "../src/shared/passphrase";
import { inDownloads, pickPath, pickSavePath } from "./dialogs";
import { parseEmailDraft } from "./email-draft";
import type { createRemember } from "./keyring";
import { ok, refuse, served, type ServiceCall } from "./reply";
import type { createSession } from "./session";
import { isIdlePeriod } from "./settings";
import type { createUpdates } from "./updates";
import { isMenuCommand, isWindowCommand, runWindowCommand, windowState } from "./window-chrome";
import { broadcast, fromApp, isAppUrl } from "./windows";
import type { Translate } from "../src/shared/i18n-core";

type Handlers = {
  [K in keyof DesktopCalls]: (
    win: BrowserWindow,
    event: IpcMainInvokeEvent,
    ...args: unknown[]
  ) => DesktopCalls[K][1] | Promise<DesktopCalls[K][1]>;
};

const invalid = (message: string) => refuse(400, "VALIDATION_ERROR", message);

// What the window sends, checked: each refusal says what to enter.
const ENTER_PASSPHRASE = "Enter the passphrase.";
const ENTER_SECRET = "Enter the passphrase or the recovery key.";
const CHOOSE_PASSPHRASE = "Choose a passphrase.";
const isText = (value: unknown): value is string => typeof value === "string";

function unlockSecret(secret: unknown): UnlockSecret | null {
  const s = secret as { passphrase?: unknown; recoveryKey?: unknown } | null;
  if (isText(s?.passphrase)) return { passphrase: s.passphrase };
  if (isText(s?.recoveryKey)) return { recoveryKey: s.recoveryKey };
  return null;
}

/** A new passphrase: the window checks the same rule as the person types (src/shared/passphrase.ts). */
const newPassphraseProblem = (passphrase: unknown) =>
  !isText(passphrase) || !passphrase ? invalid(CHOOSE_PASSPHRASE) : !isLongEnough(passphrase) ? refuse(400, "PASSPHRASE_TOO_SHORT", TOO_SHORT.message, TOO_SHORT.params) : null;

export function registerIpc(deps: {
  call: ServiceCall;
  session: ReturnType<typeof createSession>;
  remember: ReturnType<typeof createRemember>;
  updates: ReturnType<typeof createUpdates>;
  idlePeriod(): Promise<number>;
  setIdlePeriod(minutes: number): Promise<void>;
  setConnector(on: boolean): Promise<void>;
  bridgePath(): string;
  connectorDir?: string;
  windowChrome: WindowChrome;
  setLanguage(value: string): void;
  t: Translate;
}) {
  const { call, session, remember, updates, t } = deps;
  /** The backup each window picked to restore, so the renderer never names a path. */
  const chosenBackups = new Map<number, string>();

  const handlers: Handlers = {
    windowState: (win) => windowState(win),
    windowControl: (win, _event, command) => {
      if (isWindowCommand(command)) runWindowCommand(win, command);
    },
    // The app's menu button runs the application menu's own items, so each command has one definition.
    // A role item (zoom, full screen) acts on the window and page it is handed.
    menuCommand: (win, event, id) => {
      if (isMenuCommand(id)) Menu.getApplicationMenu()?.getMenuItemById(id)?.click(undefined, win, event.sender);
    },
    status: () => session.status(),

    create: async (win, _event, passphrase, setup) => {
      const refused = newPassphraseProblem(passphrase);
      if (refused) return refused;
      // The local service checks the country against the presets before writing anything.
      const { country, currency } = (setup ?? {}) as { country?: unknown; currency?: unknown };
      if (!isText(country)) return invalid("Choose a business country.");
      const path = await session.chooseNew(win, t("Create a business file"), t("Create"), "My business");
      if (!path) return null;
      const reply = await call({
        op: "create",
        path,
        passphrase: passphrase as string,
        setup: { country, currency: isText(currency) ? currency : null },
      });
      if (served(reply)) await session.startOn(win, path);
      return reply;
    },
    open: (win) => session.openChosen(win),
    unlock: async (_win, _event, secret) => {
      const checked = unlockSecret(secret);
      if (!checked) return invalid(ENTER_SECRET);
      return session.unlocked(await call({ op: "unlock", secret: checked }));
    },
    unlockWithKeyring: async () => session.unlocked(await remember.unlock()),

    // "Remember on this computer" (Linux). Turning it on needs the passphrase typed again.
    keyringSettings: async () => ok(await remember.settings()),
    rememberOnThisComputer: (_win, _event, passphrase) => (isText(passphrase) ? remember.turnOn(passphrase) : invalid(ENTER_PASSPHRASE)),
    forgetOnThisComputer: () => remember.turnOff(),
    lock: () => session.lockEverywhere(),

    backupStatus: async () => {
      const reply = await call({ op: "backupStatus" });
      if (!served(reply)) throw new Error(reply.body.message);
      return reply.body;
    },
    chooseBackupFolder: async (win) => {
      const path = await pickPath(win, {
        title: t("Choose a backup folder"),
        buttonLabel: t("Choose"),
        properties: ["openDirectory", "createDirectory"],
      });
      return path ? call({ op: "setBackupFolder", path }) : null;
    },
    backUp: () => call({ op: "backUp" }),
    chooseBackup: async (win, event) => {
      const path = await pickPath(win, {
        title: t("Choose a backup to restore"),
        properties: ["openFile"],
        filters: [{ name: t("kleaf backups"), extensions: [BACKUP_EXTENSION.slice(1)] }],
      });
      if (!path) return null;
      chosenBackups.set(event.sender.id, path);
      return basename(path);
    },
    restore: async (win, event, secret) => {
      const backupPath = chosenBackups.get(event.sender.id);
      if (!backupPath) return invalid("Choose a backup first.");
      const checked = unlockSecret(secret);
      if (!checked) return invalid(ENTER_SECRET);
      const path = await session.chooseNew(win, t("Save the restored business file"), t("Restore"), "Restored business");
      if (!path) return null;
      const reply = await call({ op: "restore", backupPath, secret: checked, path });
      if (served(reply)) {
        chosenBackups.delete(event.sender.id);
        await session.startOn(win, path);
        void session.reportBackupFailure(reply); // the business file it closed
      }
      return reply;
    },

    // The permission policy refuses the web clipboard, so copy buttons write through here.
    copyText: (_win, _event, text) => {
      if (isText(text)) clipboard.writeText(text);
    },

    // An email draft: open a mailto draft in the person's mail app. With a
    // document, save it where they choose first and reveal the file to attach.
    // Nothing is sent.
    emailDraft: async (win, _event, value) => {
      const draft = parseEmailDraft(value);
      if (!draft) return invalid("That document can't be saved.");
      if (!draft.data || !draft.fileName) {
        await shell.openExternal(mailtoUrl(draft));
        return ok({ saved: false });
      }
      const filePath = await pickSavePath(win, { defaultPath: inDownloads(draft.fileName), filters: [{ name: "PDF", extensions: ["pdf"] }] });
      if (!filePath) return ok({ saved: false });
      await writeFile(filePath, draft.data);
      await shell.openExternal(mailtoUrl(draft));
      shell.showItemInFolder(filePath);
      return ok({ saved: true });
    },

    // Key lifecycle (settings). Each needs the secret typed again; device unlock never counts.
    changePassphrase: (_win, _event, current, newPassphrase) => {
      const checked = unlockSecret(current);
      if (!checked) return invalid(ENTER_SECRET);
      return newPassphraseProblem(newPassphrase) ?? call({ op: "changePassphrase", current: checked, newPassphrase: newPassphrase as string });
    },
    reissueRecoveryKey: (_win, _event, passphrase) =>
      isText(passphrase) ? call({ op: "reissueRecoveryKey", passphrase }) : invalid(ENTER_PASSPHRASE),
    confirmRecoveryKey: (_win, _event, recoveryKey) =>
      isText(recoveryKey) ? call({ op: "confirmRecoveryKey", recoveryKey }) : invalid("Enter the recovery key."),
    checkPassphrase: (_win, _event, passphrase) =>
      isText(passphrase) ? call({ op: "checkPassphrase", passphrase }) : invalid(ENTER_PASSPHRASE),
    revealKey: (_win, _event, passphrase) => (isText(passphrase) ? call({ op: "revealKey", passphrase }) : invalid(ENTER_PASSPHRASE)),

    idlePeriod: () => deps.idlePeriod(),
    setIdlePeriod: async (_win, _event, minutes) => {
      if (!isIdlePeriod(minutes)) return invalid("Choose one of the offered idle periods.");
      await deps.setIdlePeriod(minutes);
      return ok(null);
    },

    updates: () => updates.state(),
    setUpdateCheck: async (_win, _event, on) => {
      if (typeof on !== "boolean") return invalid("Turn the update check on or off.");
      await updates.setOn(on);
      return ok(null);
    },
    restartToUpdate: () => updates.restart(),

    // Whether it listens: a connector that could not start at launch shows off.
    localConnector: async () => {
      const reply = await call({ op: "connectorStatus" });
      return { bridgePath: deps.bridgePath(), connectorDir: deps.connectorDir, on: served(reply) && reply.body.on };
    },
    setLocalConnector: async (_win, _event, on) => {
      if (typeof on !== "boolean") return invalid("Turn the local connector on or off.");
      const reply = await call({ op: "connector", on });
      if (!served(reply)) return reply;
      await deps.setConnector(on);
      // The top bar's agent indicator, in every window, follows the switch.
      broadcast("changed", { kind: "agents", changeSource: "desktop" } satisfies LocalChange);
      return ok(null);
    },
  };

  for (const name of DESKTOP_CALLS) {
    const handler = handlers[name] as (win: BrowserWindow, event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
    ipcMain.handle(desktopChannel("call", name), (event, ...args) => handler(fromApp(event), event, ...args));
  }

  // Values the preload reads once, synchronously; neither is a secret.
  ipcMain.on(desktopChannel("value", "systemLocale"), (event) => {
    event.returnValue = app.getSystemLocale();
  });
  ipcMain.on(desktopChannel("value", "windowChrome"), (event) => {
    event.returnValue = deps.windowChrome;
  });
  // The interface language, reported by every page as it loads and whenever the person changes it.
  ipcMain.on(desktopChannel("note", "setLanguage"), (event, value: unknown) => {
    if (isAppUrl(event.senderFrame?.url) && isText(value)) deps.setLanguage(value);
  });
}
