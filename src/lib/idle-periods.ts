// No imports: the desktop main process bundles this file too.

/** The idle periods, in minutes, that settings offer; the main process accepts only these. */
export const IDLE_PERIOD_MINUTES = [1, 5, 10, 15, 30, 60] as const;
export const DEFAULT_IDLE_PERIOD_MINUTES = 15;
