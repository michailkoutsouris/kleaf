// The only API a renderer gets (contextIsolation and the sandbox are on), built
// from the contract's lists (src/shared/desktop-contract.ts): every call goes to
// the main process, which picks paths in native dialogs itself.
import { contextBridge, ipcRenderer } from "electron";

import {
  DESKTOP_CALLS,
  DESKTOP_GLOBAL,
  DESKTOP_NOTES,
  DESKTOP_SUBSCRIPTIONS,
  DESKTOP_VALUES,
  desktopChannel,
} from "../src/shared/desktop-contract";

const api: Record<string, unknown> = {};
for (const name of DESKTOP_CALLS) api[name] = (...args: unknown[]) => ipcRenderer.invoke(desktopChannel("call", name), ...args);
for (const [name, event] of Object.entries(DESKTOP_SUBSCRIPTIONS)) {
  api[name] = (callback: (value?: unknown) => void) => {
    const channel = desktopChannel("event", event);
    const listener = (_event: unknown, value?: unknown) => callback(value);
    ipcRenderer.on(channel, listener);
    return () => void ipcRenderer.removeListener(channel, listener);
  };
}
// Read once, synchronously, so the first render already formats in the locale and leaves the window buttons' room.
for (const name of DESKTOP_VALUES) api[name] = ipcRenderer.sendSync(desktopChannel("value", name));
for (const name of DESKTOP_NOTES) api[name] = (...args: unknown[]) => ipcRenderer.send(desktopChannel("note", name), ...args);

contextBridge.exposeInMainWorld(DESKTOP_GLOBAL, api);
