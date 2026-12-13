// The desktop app's identity and build layout, defined once. The main process,
// the bundles (build.mjs, bundles.mjs), the builder configuration, the CI spike
// and the e2e harness all read these, so a name or a path changes here alone.
// Plain JavaScript with no Node imports so node runs build.mjs without a
// TypeScript step and browser bundles (src/shared/connector.ts) can import
// APP_NAME directly; desktop/tsconfig.json (allowJs) infers its types.
// installer.nsh and resources/appx-extensions.xml can't import it and spell the
// names themselves.

/** The app's name: its user-data folder, process and executable, window title and packages. */
export const APP_NAME = "kleaf";
/** The installers' app id; on Windows also the AUMID its notifications need. */
export const APP_ID = "app.kleaf.desktop";
/** The macOS document type of a business file (a package folder ending in .kleaf). */
export const BUSINESS_FILE_UTI = "app.kleaf.business-file";
/** The OS-visible type name of a business file folder (macOS Info.plist, Windows desktop.ini, Linux .directory). */
export const BUSINESS_FILE_TYPE_NAME = `${APP_NAME} business file`;
/** The Linux `.directory` contents for a business file folder (icon matches linux.executableName). */
export const LINUX_DIRECTORY_ENTRY = `[Desktop Entry]\nIcon=${APP_NAME}\nComment=${BUSINESS_FILE_TYPE_NAME}\n`;

/** The internal protocol the window loads from: app://kleaf/ (its host is the app name). */
export const APP_SCHEME = "app";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_NAME}`;

/** Where the build writes each part, relative to the repository (or to the staged app, which keeps the same layout). */
export const BUILD = {
  dist: "dist",
  main: "desktop/build/main.cjs",
  preload: "desktop/build/preload.cjs",
  /** Two levels under service/, like service/src/local/service.ts: its migrations folder and packages resolve as from there. */
  service: "service/build/desktop/service.mjs",
  /** The local connector's native parts, one folder per `<platform>-<arch>`. */
  native: "service/build/native",
  migrations: "service/drizzle",
  /** The app electron-builder packages, and where it writes the packages. */
  staged: "desktop/build/app",
  release: "desktop/build/release",
  resources: "desktop/resources",
};

/** The MCP bridge an agent's client starts (ADR-0005), in every package's resources. */
export const bridgeFile = (platform) => (platform === "win32" ? "kleaf-mcp.exe" : "kleaf-mcp");
/** What checks a connecting peer's user for the service: an addon, or on Windows a program. */
export const peerCheckFile = (platform) => (platform === "win32" ? "agent-pipe.exe" : "peer-user.node");

/**
 * Where the local connector listens (ADR-0005), as the service, the bridge (whose C reads
 * them from the header service/native/build.ts writes) and the tests name it: the folder
 * under the user's home holding the socket on macOS and Linux, and the Windows pipe's
 * prefix. Its environment variables are in src/shared/connector.ts, which the window reads.
 */
export const CONNECTOR = {
  folder: `.${APP_NAME}`,
  socket: "agent.sock",
  pipePrefix: `${APP_NAME}-agent.`,
};

/** The packaged executable for `platform` in an unpacked package's folder: the .app bundle on macOS. */
export const packagedApp = (platform) => ({ darwin: `${APP_NAME}.app`, win32: `${APP_NAME}.exe` })[platform] ?? APP_NAME;

/**
 * The package's identity in the Microsoft Store, from Partner Center (Product identity). Not
 * secrets: the Store refuses a package whose identity is not the one it reserved.
 */
export const STORE = {
  identityName: "LM12Development.kleaf",
  publisher: "CN=23C4DC68-88CE-4CBD-9A4B-3101B47E2ECA",
  publisherDisplayName: "LM12 Development",
  applicationId: APP_NAME,
  /** The installed package's family name: the identity name and the publisher's hash. */
  family: "LM12Development.kleaf_snpbe9k8dp022",
};

/**
 * The Store package's bridge, by the command it declares (resources/appx-extensions.xml): the
 * package's own folder moves with every update, so an agent's client is given this path.
 */
export const storeBridgePath = (localAppData) =>
  [localAppData.replace(/[\\/]+$/, ""), "Microsoft", "WindowsApps", bridgeFile("win32")].filter(Boolean).join("\\");
