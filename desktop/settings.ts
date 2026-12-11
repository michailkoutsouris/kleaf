// desktop-settings.json, the shell's settings on this computer (no records):
// its one schema and the defaults each setting falls back to. main.ts,
// updates.ts, the e2e harness and the CI spike all read or seed it through here.
import { join } from "node:path";

import { DEFAULT_IDLE_PERIOD_MINUTES, IDLE_PERIOD_MINUTES } from "../src/lib/idle-periods";
import type { LastCheck } from "../src/shared/desktop-contract";
import { createJsonFile } from "../service/src/lib/state-file";

export const SETTINGS_FILE_NAME = "desktop-settings.json";

export type DesktopSettings = {
  lastBusinessFile?: string;
  idlePeriodMinutes?: number;
  /** The local connector, off by default. */
  localConnector?: boolean;
  /** The interface language the window last reported, for dialogs shown before a window has. */
  language?: string;
  /** The automatic update check, on unless the person turned it off (ADR-0004). */
  updateCheck?: boolean;
  lastUpdateCheck?: LastCheck;
};

export const isIdlePeriod = (minutes: unknown): minutes is number => (IDLE_PERIOD_MINUTES as readonly unknown[]).includes(minutes);

/** The saved idle period; the default when none (or an unknown one) is saved. */
export const idlePeriodOf = ({ idlePeriodMinutes }: DesktopSettings) =>
  isIdlePeriod(idlePeriodMinutes) ? idlePeriodMinutes : DEFAULT_IDLE_PERIOD_MINUTES;
export const updateCheckOf = ({ updateCheck }: DesktopSettings) => updateCheck !== false;
export const localConnectorOf = ({ localConnector }: DesktopSettings) => localConnector === true;

/** The settings file in the user-data folder `userData`. */
export function desktopSettings(userData: string) {
  const file = join(userData, SETTINGS_FILE_NAME);
  return { file, ...createJsonFile<DesktopSettings>(file) };
}
