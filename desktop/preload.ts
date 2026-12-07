// The only API a renderer gets (contextIsolation and the sandbox are on). Each
// call goes to the main process, which picks paths in native dialogs itself.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("kleafDesktop", {
  // Read once, synchronously, so the first render already formats in it.
  systemLocale: ipcRenderer.sendSync("kleaf:system-locale") as string,
  // The frameless window: who draws its buttons, read once so the first render already leaves their room.
  windowChrome: ipcRenderer.sendSync("kleaf:window-chrome") as { platform: string; controls: "native" | "custom" },
  windowState: () => ipcRenderer.invoke("kleaf:window-state"),
  windowControl: (command: string) => ipcRenderer.invoke("kleaf:window-control", command),
  menuCommand: (id: string) => ipcRenderer.invoke("kleaf:menu-command", id),
  onWindowState: (callback: (state: unknown) => void) => subscribe("kleaf:window-state", callback),
  status: () => ipcRenderer.invoke("kleaf:status"),
  setLanguage: (language: string) => ipcRenderer.send("kleaf:language", language),
  create: (passphrase: string, setup: { country: string; currency?: string | null }) =>
    ipcRenderer.invoke("kleaf:create", passphrase, setup),
  open: () => ipcRenderer.invoke("kleaf:open"),
  unlock: (secret: { passphrase: string } | { recoveryKey: string }) => ipcRenderer.invoke("kleaf:unlock", secret),
  unlockWithKeyring: () => ipcRenderer.invoke("kleaf:unlock-with-keyring"),
  keyringSettings: () => ipcRenderer.invoke("kleaf:keyring-settings"),
  rememberOnThisComputer: (passphrase: string) => ipcRenderer.invoke("kleaf:remember", passphrase),
  forgetOnThisComputer: () => ipcRenderer.invoke("kleaf:forget"),
  lock: () => ipcRenderer.invoke("kleaf:lock"),
  backupStatus: () => ipcRenderer.invoke("kleaf:backup-status"),
  chooseBackupFolder: () => ipcRenderer.invoke("kleaf:choose-backup-folder"),
  backUp: () => ipcRenderer.invoke("kleaf:back-up"),
  chooseBackup: () => ipcRenderer.invoke("kleaf:choose-backup"),
  restore: (secret: { passphrase: string } | { recoveryKey: string }) => ipcRenderer.invoke("kleaf:restore", secret),
  copyText: (text: string) => ipcRenderer.invoke("kleaf:copy-text", text),
  emailDraft: (draft: unknown) => ipcRenderer.invoke("kleaf:email-draft", draft),
  onStateChanged: (callback: () => void) => subscribe("kleaf:state-changed", callback),
  onChanged: (callback: (change?: unknown) => void) => subscribe("kleaf:changed", callback),
  onAgentActivity: (callback: (activity: unknown) => void) => subscribe("kleaf:agent-activity", callback),
  changePassphrase: (current: { passphrase: string } | { recoveryKey: string }, newPassphrase: string) =>
    ipcRenderer.invoke("kleaf:change-passphrase", current, newPassphrase),
  reissueRecoveryKey: (passphrase: string) => ipcRenderer.invoke("kleaf:reissue-recovery-key", passphrase),
  confirmRecoveryKey: (recoveryKey: string) => ipcRenderer.invoke("kleaf:confirm-recovery-key", recoveryKey),
  checkPassphrase: (passphrase: string) => ipcRenderer.invoke("kleaf:check-passphrase", passphrase),
  revealKey: (passphrase: string) => ipcRenderer.invoke("kleaf:reveal-key", passphrase),
  idlePeriod: () => ipcRenderer.invoke("kleaf:idle-period"),
  setIdlePeriod: (minutes: number) => ipcRenderer.invoke("kleaf:set-idle-period", minutes),
  updates: () => ipcRenderer.invoke("kleaf:updates"),
  setUpdateCheck: (on: boolean) => ipcRenderer.invoke("kleaf:set-update-check", on),
  restartToUpdate: () => ipcRenderer.invoke("kleaf:restart-to-update"),
  localConnector: () => ipcRenderer.invoke("kleaf:local-connector"),
  setLocalConnector: (on: boolean) => ipcRenderer.invoke("kleaf:set-local-connector", on),
  onUpdateState: (callback: (state: unknown) => void) => subscribe("kleaf:update-state", callback),
});

function subscribe(channel: string, callback: (value?: unknown) => void) {
  const listener = (_event: unknown, value?: unknown) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => void ipcRenderer.removeListener(channel, listener);
}
