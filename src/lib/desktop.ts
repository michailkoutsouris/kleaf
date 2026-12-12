// The desktop shell's preload API in the window, present only when the app
// runs in the Electron window; the dev web build has none. Its calls, events
// and types are declared once in src/shared/desktop-contract.ts.
import { downloadBlob } from "@/lib/download";
import { getLanguage, subscribeLanguage } from "@/lib/i18n";
import { DESKTOP_GLOBAL, succeeded, type DesktopError, type EmailDraft, type KleafDesktop } from "@/shared/desktop-contract";
import { mailtoUrl } from "@/shared/mailto";

// The preload builds this object from the same contract (desktop/preload.ts).
export const desktop = (globalThis as Record<string, unknown>)[DESKTOP_GLOBAL] as KleafDesktop | undefined;

// The shell's own dialogs, menu and notifications follow the interface language (desktop/messages.ts).
if (desktop) {
  desktop.setLanguage(getLanguage());
  subscribeLanguage(() => desktop.setLanguage(getLanguage()));
}

const RESTORE_EVENT = "kleaf:show-restore";

/** Shows the restore screen over the app (Settings → Backups); the gate listens for it. */
export const showRestoreScreen = () => window.dispatchEvent(new Event(RESTORE_EVENT));

export function onShowRestoreScreen(callback: () => void) {
  window.addEventListener(RESTORE_EVENT, callback);
  return () => window.removeEventListener(RESTORE_EVENT, callback);
}

/** Copies text to the clipboard, through the shell in the desktop app. */
export const copyText = (text: string) => (desktop ? desktop.copyText(text) : navigator.clipboard.writeText(text));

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
