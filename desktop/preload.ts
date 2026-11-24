// The only API a renderer gets (contextIsolation and the sandbox are on). Each
// call goes to the main process, which picks paths in native dialogs itself.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("korvinDesktop", {
  status: () => ipcRenderer.invoke("korvin:status"),
  create: (passphrase: string) => ipcRenderer.invoke("korvin:create", passphrase),
  open: () => ipcRenderer.invoke("korvin:open"),
  unlock: (secret: { passphrase: string } | { recoveryKey: string }) => ipcRenderer.invoke("korvin:unlock", secret),
  lock: () => ipcRenderer.invoke("korvin:lock"),
  changePassphrase: (current: { passphrase: string } | { recoveryKey: string }, newPassphrase: string) =>
    ipcRenderer.invoke("korvin:change-passphrase", current, newPassphrase),
  reissueRecoveryKey: (passphrase: string) => ipcRenderer.invoke("korvin:reissue-recovery-key", passphrase),
  confirmRecoveryKey: (recoveryKey: string) => ipcRenderer.invoke("korvin:confirm-recovery-key", recoveryKey),
  revealKey: (passphrase: string) => ipcRenderer.invoke("korvin:reveal-key", passphrase),
  onStateChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("korvin:state-changed", listener);
    return () => void ipcRenderer.removeListener("korvin:state-changed", listener);
  },
});
