// The desktop shell's preload API (desktop/preload.ts), present only when the
// app runs in the Electron window. Lifecycle calls answer like the API: a
// status and a JSON body, the body of an error being the RpcError's JSON.
import { t } from "@/lib/i18n";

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
  /** Rewraps only the passphrase slot; the current passphrase or the recovery key proves it. */
  changePassphrase(current: UnlockSecret, newPassphrase: string): Promise<DesktopReply<null | DesktopError>>;
  /** Shows a new recovery key; the old one works until `confirmRecoveryKey`. */
  reissueRecoveryKey(passphrase: string): Promise<DesktopReply<{ recoveryKey: string } | DesktopError>>;
  confirmRecoveryKey(recoveryKey: string): Promise<DesktopReply<null | DesktopError>>;
  /** The raw database key as hex, for standard SQLCipher tools. Never store it. */
  revealKey(passphrase: string): Promise<DesktopReply<{ databaseKey: string } | DesktopError>>;
  /** Another window unlocked the business file. */
  onStateChanged(callback: () => void): () => void;
};

export const desktop = (globalThis as { korvinDesktop?: KorvinDesktop }).korvinDesktop;

export const MIN_PASSPHRASE_LENGTH = 8;

/** What to tell the person when a lifecycle call fails. */
export function desktopErrorText(body: unknown) {
  const { code, message } = (body ?? {}) as DesktopError;
  if (code === "WRONG_PASSPHRASE") return t("The passphrase is not correct. Check it and try again.");
  return t(message || "Something went wrong. Please try again.");
}
