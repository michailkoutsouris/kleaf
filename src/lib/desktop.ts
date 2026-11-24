// The desktop shell's preload API (desktop/preload.ts), present only when the
// app runs in the Electron window. Lifecycle calls answer like the API: a
// status and a JSON body, the body of an error being the RpcError's JSON.

export type DesktopReply<T = unknown> = { status: number; body: T };
export type DesktopError = { code?: string; message?: string };
export type BusinessFileStatus = { path: string | null; locked: boolean };
export type UnlockSecret = { passphrase: string } | { recoveryKey: string };

export type KorvinDesktop = {
  status(): Promise<DesktopReply<BusinessFileStatus>>;
  /** Asks where to save the new business file; null when the person cancels. */
  create(passphrase: string): Promise<DesktopReply<{ recoveryKey: string } | DesktopError> | null>;
  /** Asks which business file to open; the window then reloads. */
  open(): Promise<void>;
  unlock(secret: UnlockSecret): Promise<DesktopReply<null | DesktopError>>;
  lock(): Promise<void>;
  /** Writes text to the clipboard; the window's own clipboard access is refused. */
  copyText(text: string): Promise<void>;
  /** Another window unlocked the business file. */
  onStateChanged(callback: () => void): () => void;
  /** Records changed: a save in any window, or by an agent. */
  onChanged(callback: () => void): () => void;
};

export const desktop = (globalThis as { korvinDesktop?: KorvinDesktop }).korvinDesktop;

/** Copies text to the clipboard, through the shell in the desktop app. */
export const copyText = (text: string) => (desktop ? desktop.copyText(text) : navigator.clipboard.writeText(text));
