import { blockedByDiscreetMode } from "@/lib/discreet-mode";

/**
 * The one way the app hands a file to the person: a browser-style download,
 * which the desktop app turns into a native save dialog (desktop/main.ts,
 * will-download). Discreet mode: no document or export leaves the app.
 */
export function downloadBlob(filename: string, blob: Blob): void {
  if (blockedByDiscreetMode()) return;
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // The download holds the blob from the click on, so the URL can go at once.
  window.URL.revokeObjectURL(url);
}
