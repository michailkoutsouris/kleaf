// Every KLEAF_* variable the shell reads, in one place, and which of them only
// a test build honours. The e2e harness and the CI spike set them by these names.
// No Electron import: the harness imports the names.

export const SHELL_ENV = {
  /** The user-data folder (the CI spike's installed packages and the e2e runs each get their own). */
  userDataDir: "KLEAF_USER_DATA_DIR",
  /** The local connector's folder, which the service and the MCP bridge read too (service/src/local/connector.ts). */
  connectorDir: "KLEAF_CONNECTOR_DIR",
  /** Test only: a fake release feed on this computer's loopback (desktop/e2e/updates.spec.ts). */
  updateFeed: "KLEAF_UPDATE_FEED",
  /** Test only: "custom" draws the app's own window buttons on macOS too. */
  windowControls: "KLEAF_WINDOW_CONTROLS",
  /** Test only: "1" keeps every window hidden and never takes the focus or notifies, so a run leaves the screen alone. */
  backgroundWindows: "KLEAF_BACKGROUND_WINDOWS",
} as const;

export type ShellEnv = {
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
    userDataDir: env[SHELL_ENV.userDataDir] || undefined,
    connectorDir: env[SHELL_ENV.connectorDir] || undefined,
    updateFeed: test("updateFeed") || undefined,
    customWindowControls: test("windowControls") === "custom",
    backgroundWindows: test("backgroundWindows") === "1",
  };
}
