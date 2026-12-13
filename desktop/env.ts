// Every KLEAF_* variable the shell reads, and which of them only a test build
// honours; then the ones only the e2e harness and the CI spike read. The
// harness and the spike set and read them by these names. No Electron import:
// the harness imports the names. (The connector's, KLEAF_CONNECTOR_DIR and
// KLEAF_GRANT, are named in src/shared/connector.ts.)

import { CONNECTOR_ENV } from "../src/shared/connector";

export const SHELL_ENV = {
  /** The user-data folder (the CI spike's installed packages and the e2e runs each get their own). */
  userDataDir: "KLEAF_USER_DATA_DIR",
  /** The local connector's folder, which the service and the MCP bridge read too (service/src/local/connector.ts). */
  connectorDir: CONNECTOR_ENV.dir,
  /** Test only: a fake release feed on this computer's loopback (desktop/e2e/updates.spec.ts). */
  updateFeed: "KLEAF_UPDATE_FEED",
  /** Test only: "custom" draws the app's own window buttons on macOS too. */
  windowControls: "KLEAF_WINDOW_CONTROLS",
  /** Test only: "1" keeps every window hidden and never takes the focus or notifies, so a run leaves the screen alone. */
  backgroundWindows: "KLEAF_BACKGROUND_WINDOWS",
} as const;

export type ShellEnv = {
  /** A test build (unpackaged, or with the inspector on): the test knobs below are honoured. */
  testBuild: boolean;
  userDataDir?: string;
  connectorDir?: string;
  updateFeed?: string;
  customWindowControls: boolean;
  backgroundWindows: boolean;
};

/** The shell's knobs from `env`; the test knobs are ignored unless this is a test build. */
export function readShellEnv(env: NodeJS.ProcessEnv, testBuild: boolean): ShellEnv {
  const test = (name: keyof typeof SHELL_ENV) => (testBuild ? env[SHELL_ENV[name]] : undefined);
  return {
    testBuild,
    userDataDir: env[SHELL_ENV.userDataDir] || undefined,
    connectorDir: env[SHELL_ENV.connectorDir] || undefined,
    updateFeed: test("updateFeed") || undefined,
    customWindowControls: test("windowControls") === "custom",
    backgroundWindows: test("backgroundWindows") === "1",
  };
}

/** The argument the main process forks the service process with in a test build, so the service's test-only operations answer. */
export const SERVICE_TEST_BUILD_ARG = "--kleaf-test-build";

/** What the e2e harness and the CI spike read; the app never does. desktop.yml sets most of them. */
export const HARNESS_ENV = {
  /** An installed package's executable: the e2e suite drives it instead of this checkout's build. */
  app: "KLEAF_APP",
  /** Another checkout's main.cjs for the unpackaged app, e.g. an older version. */
  main: "KLEAF_MAIN",
  /** "1" shows the app's windows (they are hidden by default, so a run leaves the screen alone). */
  foreground: "KLEAF_FOREGROUND",
  /** Chromium switches for the test machine, space-separated. */
  testSwitches: "KLEAF_TEST_SWITCHES",
  /** A printer queue the print test may use. */
  testPrinter: "KLEAF_TEST_PRINTER",
  /** Where packaged.spec.ts exports its milestone backups, and where it restores another computer's from. */
  exportBackup: "KLEAF_EXPORT_BACKUP",
  foreignBackups: "KLEAF_FOREIGN_BACKUPS",
  /** The install-over test's shared folder and its phase ("older", then "newer"). */
  upgradeDir: "KLEAF_UPGRADE_DIR",
  upgradePhase: "KLEAF_UPGRADE_PHASE",
  /** Linux: a label for the keyring the run has (measurements only), and whether GNOME Keyring runs. */
  keyring: "KLEAF_KEYRING",
  e2eKeyring: "KLEAF_E2E_KEYRING",
  /** The spike's label for an offline run in its egress record. */
  egressLabel: "KLEAF_EGRESS_LABEL",
} as const;

/** Reads a harness knob; unset and empty are both undefined. */
export const harnessEnv = (name: keyof typeof HARNESS_ENV) => process.env[HARNESS_ENV[name]] || undefined;
