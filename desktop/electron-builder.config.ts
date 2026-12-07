// electron-builder packages the staged app (desktop/build/app, from
// `node desktop/build.mjs desktop/build/app`) into unsigned installers for
// the current OS: dmg on macOS, NSIS and the Microsoft Store's appx on Windows,
// AppImage, deb and rpm on Linux, for x64 or arm64 (`bun run desktop:package --x64`, `--arm64`, or both).
// Beside them it writes the update metadata electron-updater reads from the
// project's GitHub Releases (latest-mac.yml, latest.yml, latest-linux*.yml).
import type { Configuration } from "electron-builder";
import { join } from "node:path";

import electronChecksums from "electron/checksums.json";

import { devDependencies } from "../package.json";
import { PROJECT_URL } from "../src/lib/project-links";
import { fuseProblems, isMacBundle, RELEASE_FUSES } from "./fuses";

const [owner, repo] = new URL(PROJECT_URL).pathname.slice(1).split("/");
// The app's description and author, here alone: the packaged package.json gets them through extraMetadata.
const DESCRIPTION = "An offline desktop ERP for small businesses";
const AUTHOR = "kleaf contributors";

// The MCP bridge an agent's client starts (docs/adr/0005-mcp-bridge-native-relay.md), built by
// desktop/build.mjs, in every package's resources.
const BRIDGE = { from: "worker/build/native/${platform}-${arch}/kleaf-mcp", to: "kleaf-mcp" };
const WINDOWS_BRIDGE = { from: `${BRIDGE.from}.exe`, to: "kleaf-mcp.exe" };

/**
 * The package's identity in the Microsoft Store, from Partner Center (Product identity). Not
 * secrets: the Store refuses a package whose identity is not the one it reserved.
 */
const STORE_IDENTITY = {
  identityName: "LM12Development.kleaf",
  publisher: "CN=23C4DC68-88CE-4CBD-9A4B-3101B47E2ECA",
  publisherDisplayName: "LM12 Development",
};

/**
 * The Windows packages: the NSIS installer for the download page, and the Microsoft Store's
 * package, which only Windows can build. The project signs neither, so no Windows copy installs
 * an update itself (desktop/updates.ts): the Store updates its package, a person the other.
 */
export const windowsTargets = (host: NodeJS.Platform = process.platform) => (host === "win32" ? ["nsis", "appx"] : ["nsis"]);

const config: Configuration = {
  appId: "com.lmkorvin.desktop",
  productName: "kleaf",
  copyright: `${AUTHOR}, AGPL-3.0-or-later`,
  extraMetadata: { productName: "kleaf", description: DESCRIPTION, author: AUTHOR, homepage: PROJECT_URL },
  electronVersion: devDependencies.electron,
  // The Electron zips' SHA-256 sums as the electron package ships them, so a zip in Electron's
  // download cache is verified without fetching SHASUMS256.txt: packaging works offline.
  electronDownload: { checksums: electronChecksums },
  // electron-builder converts desktop/resources/icon.png for Windows and Linux, and icon-mac.png for macOS.
  directories: { app: "desktop/build/app", output: "desktop/build/release", buildResources: "desktop/resources" },
  artifactName: "kleaf-${version}-${os}-${arch}.${ext}",
  // Updates come from the project's GitHub Releases (ADR-0004): every package
  // carries app-update.yml naming them, and every build writes the metadata.
  publish: [{ provider: "github", owner, repo }],

  // SQLite3 Multiple Ciphers ships Node-API prebuilds for every target: nothing
  // is rebuilt, the addon sits outside the ASAR archive, and each target keeps
  // only its own prebuild.
  npmRebuild: false,
  nodeGypRebuild: false,
  buildDependenciesFromSource: false,
  // Only the .node file is unpacked: the module's JavaScript stays inside the
  // archive that ASAR integrity covers.
  asar: { smartUnpack: false },
  asarUnpack: ["node_modules/better-sqlite3/prebuilds/*.node", "worker/build/native/*/peer-user.node", "worker/build/native/*/agent-pipe.exe"],
  files: [
    "**/*",
    "!node_modules/better-sqlite3/prebuilds/*",
    "node_modules/better-sqlite3/prebuilds/${platform}-${arch}.node",
    // The local connector's peer check (worker/native/build.ts), the target's only: an addon,
    // or on Windows the program that owns the connector's named pipe.
    "!worker/build/native/**",
    "worker/build/native/${platform}-${arch}/peer-user.node",
    "worker/build/native/${platform}-${arch}/agent-pipe.exe",
  ],

  // The release fuses, flipped here rather than through `electronFuses` so they
  // are checked before anything is signed or turned into an installer.
  afterPack: async (context) => {
    const { appOutDir, electronPlatformName: platform, packager } = context;
    const name = platform === "linux" ? (packager as unknown as { executableName: string }).executableName : packager.appInfo.productFilename;
    const app = join(appOutDir, `${name}${{ darwin: ".app", win32: ".exe" }[platform as "darwin"] ?? ""}`);
    await packager.addElectronFuses(context, { ...RELEASE_FUSES, resetAdHocDarwinSignature: isMacBundle(app) });
    const problems = await fuseProblems(app, { platform: platform as NodeJS.Platform });
    if (problems.length) throw new Error(`The release fuses are wrong in ${app}:\n${problems.join("\n")}`);
  },

  mac: {
    // electron-updater installs an update on macOS from the zip.
    target: ["dmg", "zip"],
    // The MCP bridge (ADR-0005): a second binary, signed and notarized with the app (#66).
    extraResources: [BRIDGE],
    binaries: ["Contents/Resources/kleaf-mcp"],
    // Apple's padding: macOS sets an icon without its own rounded square on one (desktop/resources/README.md).
    icon: "icon-mac.png",
    category: "public.app-category.business",
    minimumSystemVersion: "13.0",
    identity: null, // unsigned for now (ad-hoc on arm64)
    // A business file is a folder, `<name>.korvin`, that Finder shows as one item (story 18).
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: "kleaf business file",
          CFBundleTypeRole: "Editor",
          LSHandlerRank: "Owner",
          LSTypeIsPackage: true,
          LSItemContentTypes: ["com.lmkorvin.business-file"],
        },
      ],
      UTExportedTypeDeclarations: [
        {
          UTTypeIdentifier: "com.lmkorvin.business-file",
          UTTypeDescription: "kleaf business file",
          UTTypeConformsTo: ["com.apple.package", "public.composite-content"],
          UTTypeTagSpecification: { "public.filename-extension": ["korvin"] },
        },
      ],
    },
  },
  win: { target: windowsTargets(), extraResources: [WINDOWS_BRIDGE] },
  // The Microsoft Store's package (docs/microsoft-store.md). It goes to the Store unsigned: the
  // Store signs it with Microsoft's certificate and delivers its updates.
  appx: {
    ...STORE_IDENTITY,
    applicationId: "kleaf",
    displayName: "kleaf",
    backgroundColor: "#08090a",
    // The interface languages; the first is the package's default.
    languages: ["en-US", "el-GR", "de-DE", "fr-FR", "es-ES", "it-IT"],
    // The MCP bridge as the command kleaf-mcp.exe (desktop/resources/appx-extensions.xml); the path is
    // read from the staged app's folder. The alias needs Windows 10 1709; 1809 is the oldest Windows 10 still serviced.
    customExtensionsPath: "../../resources/appx-extensions.xml",
    minVersion: "10.0.17763.0",
  },
  // Story 18 on Windows: a business file is a folder ending in .korvin, and Explorer gives file types
  // to files only, so the installer gives those folders an "Open in kleaf" verb (installer.nsh).
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, include: "desktop/resources/installer.nsh" },
  linux: {
    executableName: "lm-korvin",
    // The MCP bridge (ADR-0005); Linux packages are covered by checksums and attestations.
    extraResources: [BRIDGE],
    target: ["AppImage", "deb", "rpm"],
    category: "Office",
    maintainer: AUTHOR,
    synopsis: DESCRIPTION,
    // Story 18: a business file is a folder, and GIO and KIO give folders no type of their own, so the
    // desktop entry offers the app for folders ("Open With kleaf"); the app refuses one that is
    // not a business file. The deb and rpm install the entry and remove it on uninstall.
    mimeTypes: ["inode/directory"],
  },
};

export default config;
