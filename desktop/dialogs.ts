// The main process's native dialogs, in one place: each opens over the window
// that asked (or the focused one), and a cancelled dialog answers null.
import { app, BrowserWindow, dialog, type OpenDialogOptions, type SaveDialogOptions } from "electron";
import { join } from "node:path";

export const focusedOrFirst = (): BrowserWindow | undefined =>
  BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

/** A warning over the focused window, or on its own: a failure is shown, never hidden. */
export function warn(message: string, detail: string) {
  const options = { type: "warning" as const, message, detail };
  const win = focusedOrFirst();
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
}

/** An error that needs no window (before one opens, or about the command line). */
export const showError = (title: string, detail: string) => dialog.showErrorBox(title, detail);

/** The path picked in an open dialog, or null. */
export async function pickPath(win: BrowserWindow, options: OpenDialogOptions) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, options);
  return canceled || !filePaths[0] ? null : filePaths[0];
}

/** Where to save, picked in a save dialog, or null. */
export async function pickSavePath(win: BrowserWindow, options: SaveDialogOptions) {
  const { canceled, filePath } = await dialog.showSaveDialog(win, options);
  return canceled || !filePath ? null : filePath;
}

/** `name` in the person's Downloads folder, where a saved document starts. */
export const inDownloads = (name: string) => join(app.getPath("downloads"), name);
/** `name` in the person's Documents folder, where a new business file starts. */
export const inDocuments = (name: string) => join(app.getPath("documents"), name);

/** Where a browser-style download goes, or null: synchronous, since `will-download` needs the answer before it returns. */
export function pickDownloadPathSync(win: BrowserWindow | null, fileName: string) {
  const options = { defaultPath: inDownloads(fileName) };
  return (win ? dialog.showSaveDialogSync(win, options) : dialog.showSaveDialogSync(options)) ?? null;
}
