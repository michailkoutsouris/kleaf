// The only API a renderer gets (contextIsolation and the sandbox are on). Each
// call goes to the main process, which picks paths in native dialogs itself.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("korvinDesktop", {
  status: () => ipcRenderer.invoke("korvin:status"),
  create: (passphrase: string) => ipcRenderer.invoke("korvin:create", passphrase),
  open: () => ipcRenderer.invoke("korvin:open"),
  unlock: (secret: { passphrase: string } | { recoveryKey: string }) => ipcRenderer.invoke("korvin:unlock", secret),
  lock: () => ipcRenderer.invoke("korvin:lock"),
  copyText: (text: string) => ipcRenderer.invoke("korvin:copy-text", text),
  onStateChanged: (callback: () => void) => subscribe("korvin:state-changed", callback),
  onChanged: (callback: () => void) => subscribe("korvin:changed", callback),
});

function subscribe(channel: string, callback: () => void) {
  const listener = () => callback();
  ipcRenderer.on(channel, listener);
  return () => void ipcRenderer.removeListener(channel, listener);
}
