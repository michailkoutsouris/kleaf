// The desktop shell's preload API (desktop/preload.ts), present only when the
// app runs in the Electron window. Lifecycle calls answer like the API: a
// status and a JSON body, the body of an error being the RpcError's JSON.

export type DesktopReply<T = unknown> = { status: number; body: T };
export type DesktopError = { code?: string; message?: string };
export type BusinessFileStatus = { path: string | null; locked: boolean };
export type UnlockSecret = { passphrase: string } | { recoveryKey: string };

/** The idle periods, in minutes, that settings offer; the main process accepts only these. */
export const IDLE_PERIOD_MINUTES = [1, 5, 10, 15, 30, 60] as const;
export const DEFAULT_IDLE_PERIOD_MINUTES = 15;

export type KorvinDesktop = {
  status(): Promise<DesktopReply<BusinessFileStatus>>;
  /** Asks where to save the new business file; null when the person cancels. */
  create(passphrase: string): Promise<DesktopReply<{ recoveryKey: string } | DesktopError> | null>;
  /** Asks which business file to open; the window then reloads. */
  open(): Promise<void>;
  unlock(secret: UnlockSecret): Promise<DesktopReply<null | DesktopError>>;
  lock(): Promise<void>;
  /** Minutes with no input before the business file locks, saved on this computer. */
  idlePeriod(): Promise<number>;
  /** Saves one of IDLE_PERIOD_MINUTES; it applies at once. */
  setIdlePeriod(minutes: number): Promise<DesktopReply<null | DesktopError>>;
  /** Another window unlocked the business file. */
  onStateChanged(callback: () => void): () => void;
};

export const desktop = (globalThis as { korvinDesktop?: KorvinDesktop }).korvinDesktop;
