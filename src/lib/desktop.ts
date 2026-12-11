// The desktop shell's preload API in the window, present only when the app
// runs in the Electron window; the dev web build has none. Its calls, events
// and types are declared once in src/shared/desktop-contract.ts.
import { getLanguage, subscribeLanguage, t } from "@/lib/i18n";
import { DESKTOP_GLOBAL, type DesktopError, type KleafDesktop } from "@/shared/desktop-contract";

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

/** What to tell the person when a lifecycle call fails. */
export function desktopErrorText(body: unknown) {
  const { code, message } = (body ?? {}) as DesktopError;
  if (code === "WRONG_PASSPHRASE") return t("The passphrase is not correct. Check it and try again.");
  return t(message || "Something went wrong. Please try again.");
}
