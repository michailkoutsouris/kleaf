// electron-builder packages the staged app (desktop/build/app, from
// `node desktop/build.mjs desktop/build/app`) into unsigned installers for
// the current OS: dmg on macOS, NSIS and the Microsoft Store's appx on Windows,
// AppImage, deb and rpm on Linux, for x64 or arm64 (`bun run desktop:package --x64`, `--arm64`, or both).
// Beside them it writes the update metadata electron-updater reads from the
// project's GitHub Releases (latest-mac.yml, latest.yml, latest-linux*.yml).
import type { Configuration } from "electron-builder";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import electronChecksums from "electron/checksums.json";

import { devDependencies } from "../package.json";
import { PROJECT_URL } from "../src/shared/project-links";
import { BUSINESS_FILE_EXTENSION } from "../src/shared/business-file";
import { FALLBACK_LANGUAGE, LANGUAGE_CODES } from "../src/shared/i18n-core";
import { darkBackgroundHex } from "../src/shared/shell-chrome";
import { fuseProblems, isMacBundle, RELEASE_FUSES } from "./fuses";
import { APP_ID, APP_NAME, BUILD, BUSINESS_FILE_TYPE_NAME, BUSINESS_FILE_UTI, bridgeFile, packagedApp, peerCheckFile, STORE } from "./layout.mjs";

const [owner, repo] = new URL(PROJECT_URL).pathname.slice(1).split("/");
// The app's description and author, here alone: the packaged package.json gets them through extraMetadata.
const DESCRIPTION = "An offline desktop ERP for small businesses";
const AUTHOR = "kleaf contributors";

// The local connector's native parts for the package's target (electron-builder's macros).
const NATIVE = `${BUILD.native}/\${platform}-\${arch}`;
// The MCP bridge an agent's client starts (docs/adr/0005-mcp-bridge-native-relay.md), built by
// desktop/build.mjs, in every package's resources.
const bridge = (platform: NodeJS.Platform) => ({ from: `${NATIVE}/${bridgeFile(platform)}`, to: bridgeFile(platform) });
const PEER_CHECKS = ["darwin", "win32"].map((platform) => `${NATIVE}/${peerCheckFile(platform)}`);

/**
 * The Windows packages: the NSIS installer for the download page, and the Microsoft Store's
 * package, which only Windows can build. The project signs neither, so no Windows copy installs
 * an update itself (desktop/updates.ts): the Store updates its package, a person the other.
 */
export const windowsTargets = (host: NodeJS.Platform = process.platform) => (host === "win32" ? ["nsis", "appx"] : ["nsis"]);

const config: Configuration = {
  appId: APP_ID,
  productName: APP_NAME,
  copyright: `${AUTHOR}, AGPL-3.0-or-later`,
  extraMetadata: { productName: APP_NAME, description: DESCRIPTION, author: AUTHOR, homepage: PROJECT_URL },
  electronVersion: devDependencies.electron,
  // The Electron zips' SHA-256 sums as the electron package ships them, so a zip in Electron's
  // download cache is verified without fetching SHASUMS256.txt: packaging works offline.
  electronDownload: { checksums: electronChecksums },
  // electron-builder converts desktop/resources/icon.png for Windows and Linux, and icon-mac.png for macOS.
  directories: { app: BUILD.staged, output: BUILD.release, buildResources: BUILD.resources },
  artifactName: `${APP_NAME}-\${version}-\${os}-\${arch}.\${ext}`,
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
  asarUnpack: ["node_modules/better-sqlite3/prebuilds/*.node", ...["darwin", "win32"].map((platform) => `${BUILD.native}/*/${peerCheckFile(platform)}`)],
  files: [
    "**/*",
    "!node_modules/better-sqlite3/prebuilds/*",
    "node_modules/better-sqlite3/prebuilds/${platform}-${arch}.node",
    // The local connector's peer check (service/native/build.ts), the target's only: an addon,
    // or on Windows the program that owns the connector's named pipe.
    `!${BUILD.native}/**`,
    ...PEER_CHECKS,
  ],

  // The release fuses, flipped here rather than through `electronFuses` so they
  // are checked before anything is signed or turned into an installer.
  afterPack: async (context) => {
    const { appOutDir, electronPlatformName: platform, packager } = context;
    const app = join(appOutDir, packagedApp(platform));
    await packager.addElectronFuses(context, { ...RELEASE_FUSES, resetAdHocDarwinSignature: isMacBundle(app) });
    const problems = await fuseProblems(app, { platform: platform as NodeJS.Platform });
    if (problems.length) throw new Error(`The release fuses are wrong in ${app}:\n${problems.join("\n")}`);
  },

  mac: {
    // electron-updater installs an update on macOS from the zip.
    target: ["dmg", "zip"],
    // The MCP bridge (ADR-0005): a second binary, signed and notarized with the app (#66).
    extraResources: [bridge("darwin")],
    binaries: [`Contents/Resources/${bridgeFile("darwin")}`],
    // Apple's padding: macOS sets an icon without its own rounded square on one (desktop/resources/README.md).
    icon: "icon-mac.png",
    category: "public.app-category.business",
    minimumSystemVersion: "13.0",
    identity: null, // unsigned for now (ad-hoc on arm64)
    // A business file is a folder, `<name>.kleaf`, that Finder shows as one item (story 18).
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: BUSINESS_FILE_TYPE_NAME,
          CFBundleTypeRole: "Editor",
          LSHandlerRank: "Owner",
          LSTypeIsPackage: true,
          LSItemContentTypes: [BUSINESS_FILE_UTI],
        },
      ],
      UTExportedTypeDeclarations: [
        {
          UTTypeIdentifier: BUSINESS_FILE_UTI,
          UTTypeDescription: BUSINESS_FILE_TYPE_NAME,
          UTTypeConformsTo: ["com.apple.package", "public.composite-content"],
          UTTypeTagSpecification: { "public.filename-extension": [BUSINESS_FILE_EXTENSION.slice(1)] },
        },
      ],
    },
  },
  win: { target: windowsTargets(), extraResources: [bridge("win32")] },
  // The Microsoft Store's package (docs/microsoft-store.md). It goes to the Store unsigned: the
  // Store signs it with Microsoft's certificate and delivers its updates.
  appx: {
    identityName: STORE.identityName,
    publisher: STORE.publisher,
    publisherDisplayName: STORE.publisherDisplayName,
    applicationId: STORE.applicationId,
    displayName: APP_NAME,
    // What paints before the app does: the dark theme's background.
    backgroundColor: darkBackgroundHex(readFileSync("src/index.css", "utf8")),
    // The interface languages with their likeliest region (en-US, el-GR, ...); the first, English, is the package's default.
    languages: [FALLBACK_LANGUAGE, ...LANGUAGE_CODES.filter((code) => code !== FALLBACK_LANGUAGE)].map(
      (code) => `${code}-${new Intl.Locale(code).maximize().region}`,
    ),
    // The MCP bridge as the command kleaf-mcp.exe (desktop/resources/appx-extensions.xml); the path is
    // read from the staged app's folder. The alias needs Windows 10 1709; 1809 is the oldest Windows 10 still serviced.
    customExtensionsPath: "../../resources/appx-extensions.xml",
    minVersion: "10.0.17763.0",
  },
  // Story 18 on Windows: a business file is a folder ending in .kleaf, and Explorer gives file types
  // to files only, so the installer gives those folders an "Open in kleaf" verb (installer.nsh).
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, include: `${BUILD.resources}/installer.nsh` },
  linux: {
    executableName: APP_NAME,
    // The MCP bridge (ADR-0005); Linux packages are covered by checksums and attestations.
    extraResources: [bridge("linux")],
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
