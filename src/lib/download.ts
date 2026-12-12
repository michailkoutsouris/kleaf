import { desktop } from "@/lib/desktop";
import { blockedByDiscreetMode } from "@/lib/discreet-mode";
import { succeeded, type DesktopError, type EmailDraft } from "@/shared/desktop-contract";
import { mailtoUrl } from "@/shared/mailto";

/**
 * The one way an export is named: the title as written (letters of any
 * script kept, so Greek titles stay Greek), without the characters a file
 * name can't hold on Windows, macOS or Linux.
 */
export function fileName(title: string, extension: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ")
    // Windows drops a trailing dot, and a leading one hides the file elsewhere.
    .replace(/^\.+|\.+$/g, "");
  return `${base || "kleaf"}.${extension}`;
}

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

/**
 * Opens a draft in the person's mail app with `pdf`: the desktop app saves the
 * PDF and reveals it (`saved`); the dev web build downloads it and opens the
 * browser's mail handler.
 */
export async function openEmailDraft(draft: Omit<EmailDraft, "data"> & { fileName: string }, pdf: Blob): Promise<{ saved: boolean }> {
  if (!desktop) {
    downloadBlob(draft.fileName, pdf);
    window.location.href = mailtoUrl(draft);
    return { saved: false };
  }
  const reply = await desktop.emailDraft({ ...draft, data: new Uint8Array(await pdf.arrayBuffer()) });
  // The refusal's code and message travel on the Error, so errorText words it like any coded failure.
  if (!succeeded(reply)) {
    const refusal = reply.body as DesktopError;
    throw Object.assign(new Error(refusal.message), refusal);
  }
  return reply.body;
}
