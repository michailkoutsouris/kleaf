// The only API a renderer gets (contextIsolation and the sandbox are on). Each
// call goes to the main process, which picks paths in native dialogs itself.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("korvinDesktop", {
  status: () => ipcRenderer.invoke("korvin:status"),
  create: (passphrase: string) => ipcRenderer.invoke("korvin:create", passphrase),
  open: () => ipcRenderer.invoke("korvin:open"),
  unlock: (secret: { passphrase: string } | { recoveryKey: string }) => ipcRenderer.invoke("korvin:unlock", secret),
  lock: () => ipcRenderer.invoke("korvin:lock"),
  idlePeriod: () => ipcRenderer.invoke("korvin:idle-period"),
  setIdlePeriod: (minutes: number) => ipcRenderer.invoke("korvin:set-idle-period", minutes),
  onStateChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("korvin:state-changed", listener);
    return () => void ipcRenderer.removeListener("korvin:state-changed", listener);
  },
});
