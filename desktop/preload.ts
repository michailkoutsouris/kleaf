// The only API a renderer gets (contextIsolation and the sandbox are on). Each
// call goes to the main process, which picks paths in native dialogs itself.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("korvinDesktop", {
  // Read once, synchronously, so the first render already formats in it.
  systemLocale: ipcRenderer.sendSync("korvin:system-locale") as string,
  // The frameless window: who draws its buttons, read once so the first render already leaves their room.
  windowChrome: ipcRenderer.sendSync("korvin:window-chrome") as { platform: string; controls: "native" | "custom" },
  windowState: () => ipcRenderer.invoke("korvin:window-state"),
  windowControl: (command: string) => ipcRenderer.invoke("korvin:window-control", command),
  menuCommand: (id: string) => ipcRenderer.invoke("korvin:menu-command", id),
  onWindowState: (callback: (state: unknown) => void) => subscribe("korvin:window-state", callback),
  status: () => ipcRenderer.invoke("korvin:status"),
  setLanguage: (language: string) => ipcRenderer.send("korvin:language", language),
  create: (passphrase: string, setup: { country: string; currency?: string | null }) =>
    ipcRenderer.invoke("korvin:create", passphrase, setup),
  open: () => ipcRenderer.invoke("korvin:open"),
  unlock: (secret: { passphrase: string } | { recoveryKey: string }) => ipcRenderer.invoke("korvin:unlock", secret),
  unlockWithKeyring: () => ipcRenderer.invoke("korvin:unlock-with-keyring"),
  keyringSettings: () => ipcRenderer.invoke("korvin:keyring-settings"),
  rememberOnThisComputer: (passphrase: string) => ipcRenderer.invoke("korvin:remember", passphrase),
  forgetOnThisComputer: () => ipcRenderer.invoke("korvin:forget"),
  lock: () => ipcRenderer.invoke("korvin:lock"),
  backupStatus: () => ipcRenderer.invoke("korvin:backup-status"),
  chooseBackupFolder: () => ipcRenderer.invoke("korvin:choose-backup-folder"),
  backUp: () => ipcRenderer.invoke("korvin:back-up"),
  chooseBackup: () => ipcRenderer.invoke("korvin:choose-backup"),
  restore: (secret: { passphrase: string } | { recoveryKey: string }) => ipcRenderer.invoke("korvin:restore", secret),
  copyText: (text: string) => ipcRenderer.invoke("korvin:copy-text", text),
  emailDraft: (draft: unknown) => ipcRenderer.invoke("korvin:email-draft", draft),
  onStateChanged: (callback: () => void) => subscribe("korvin:state-changed", callback),
  onChanged: (callback: (change?: unknown) => void) => subscribe("korvin:changed", callback),
  changePassphrase: (current: { passphrase: string } | { recoveryKey: string }, newPassphrase: string) =>
    ipcRenderer.invoke("korvin:change-passphrase", current, newPassphrase),
  reissueRecoveryKey: (passphrase: string) => ipcRenderer.invoke("korvin:reissue-recovery-key", passphrase),
  confirmRecoveryKey: (recoveryKey: string) => ipcRenderer.invoke("korvin:confirm-recovery-key", recoveryKey),
  checkPassphrase: (passphrase: string) => ipcRenderer.invoke("korvin:check-passphrase", passphrase),
  revealKey: (passphrase: string) => ipcRenderer.invoke("korvin:reveal-key", passphrase),
  idlePeriod: () => ipcRenderer.invoke("korvin:idle-period"),
  setIdlePeriod: (minutes: number) => ipcRenderer.invoke("korvin:set-idle-period", minutes),
  updates: () => ipcRenderer.invoke("korvin:updates"),
  setUpdateCheck: (on: boolean) => ipcRenderer.invoke("korvin:set-update-check", on),
  restartToUpdate: () => ipcRenderer.invoke("korvin:restart-to-update"),
  localConnector: () => ipcRenderer.invoke("korvin:local-connector"),
  setLocalConnector: (on: boolean) => ipcRenderer.invoke("korvin:set-local-connector", on),
  onUpdateState: (callback: (state: unknown) => void) => subscribe("korvin:update-state", callback),
});

function subscribe(channel: string, callback: (value?: unknown) => void) {
  const listener = (_event: unknown, value?: unknown) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => void ipcRenderer.removeListener(channel, listener);
}
