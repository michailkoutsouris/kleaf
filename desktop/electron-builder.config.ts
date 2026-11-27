// electron-builder packages the staged app (desktop/build/app, from
// `node desktop/build.mjs desktop/build/app`) into unsigned installers for
// the current OS: dmg on macOS, NSIS and MSI on Windows, AppImage, deb and rpm
// on Linux, for x64 or arm64 (`bun run desktop:package --x64`, `--arm64`, or both).
// Beside them it writes the update metadata electron-updater reads from the
// project's GitHub Releases (latest-mac.yml, latest.yml, latest-linux*.yml).
import type { Configuration } from "electron-builder";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import electronChecksums from "electron/checksums.json";

import { devDependencies } from "../package.json";
import { PROJECT_URL } from "../src/lib/project-links";
import { fuseProblems, isMacBundle, RELEASE_FUSES } from "./fuses";

// Story 18 on Windows: a business file is a folder ending in .korvin, and Explorer gives file
// types to files only, so those folders get an "Open in LM Korvin" verb. The NSIS installer
// writes it in desktop/resources/installer.nsh; this is the MSI's component for the same keys
// (HKMU: the current user's for a per-user install), removed on uninstall.
const OPEN_IN_LM_KORVIN_MSI = `
      <Component Id="openInLmKorvin" Guid="F594F00F-D4CF-4CB0-9988-857E7D919E32">
        <RegistryKey Root="HKMU" Key="Software\\Classes\\Directory\\shell\\LMKorvin.Open" ForceDeleteOnUninstall="yes">
          <RegistryValue Type="string" Value="Open in LM Korvin" KeyPath="yes"/>
          <RegistryValue Name="Icon" Type="string" Value="[#mainExecutable],0"/>
          <RegistryValue Name="AppliesTo" Type="string" Value="System.FileName:&quot;*.korvin&quot;"/>
          <RegistryValue Key="command" Type="string" Value="&quot;[#mainExecutable]&quot; &quot;%1&quot;"/>
        </RegistryKey>
      </Component>
    `;

const [owner, repo] = new URL(PROJECT_URL).pathname.slice(1).split("/");
// The app's description and author, here alone: the packaged package.json gets them through extraMetadata.
const DESCRIPTION = "An offline desktop ERP for small businesses";
const AUTHOR = "LM Korvin contributors";

// The MCP bridge an agent's client starts (docs/adr/0005-mcp-bridge-native-relay.md), built by
// desktop/build.mjs. Windows packages get it with the named pipe and its peer checks (#60).
const BRIDGE = { from: "worker/build/native/${platform}-${arch}/lmk-mcp", to: "lmk-mcp" };

const config: Configuration = {
  appId: "com.lmkorvin.desktop",
  productName: "LM Korvin",
  copyright: `${AUTHOR}, AGPL-3.0-or-later`,
  extraMetadata: { productName: "LM Korvin", description: DESCRIPTION, author: AUTHOR, homepage: PROJECT_URL },
  electronVersion: devDependencies.electron,
  // The Electron zips' SHA-256 sums as the electron package ships them, so a zip in Electron's
  // download cache is verified without fetching SHASUMS256.txt: packaging works offline.
  electronDownload: { checksums: electronChecksums },
  // icon.png is public/favicon.svg (the project's own mark) rendered at 1024 px.
  directories: { app: "desktop/build/app", output: "desktop/build/release", buildResources: "desktop/resources" },
  artifactName: "LM-Korvin-${version}-${os}-${arch}.${ext}",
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
  asarUnpack: ["node_modules/better-sqlite3/prebuilds/*.node", "worker/build/native/*/peer-user.node"],
  files: [
    "**/*",
    "!node_modules/better-sqlite3/prebuilds/*",
    "node_modules/better-sqlite3/prebuilds/${platform}-${arch}.node",
    // The local connector's peer-check addon (worker/native/build.ts), the target's only.
    "!worker/build/native/**",
    "worker/build/native/${platform}-${arch}/peer-user.node",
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
    binaries: ["Contents/Resources/lmk-mcp"],
    category: "public.app-category.business",
    minimumSystemVersion: "13.0",
    identity: null, // unsigned for now (ad-hoc on arm64)
    // A business file is a folder, `<name>.korvin`, that Finder shows as one item (story 18).
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: "LM Korvin business file",
          CFBundleTypeRole: "Editor",
          LSHandlerRank: "Owner",
          LSTypeIsPackage: true,
          LSItemContentTypes: ["com.lmkorvin.business-file"],
        },
      ],
      UTExportedTypeDeclarations: [
        {
          UTTypeIdentifier: "com.lmkorvin.business-file",
          UTTypeDescription: "LM Korvin business file",
          UTTypeConformsTo: ["com.apple.package", "public.composite-content"],
          UTTypeTagSpecification: { "public.filename-extension": ["korvin"] },
        },
      ],
    },
  },
  win: {
    target: ["nsis", "msi"],
    // electron-updater installs an update only when its installer's signature
    // names this publisher, the SignPath Foundation certificate (#66): until
    // releases are signed, every downloaded update is refused.
    signtoolOptions: { publisherName: ["SignPath Foundation"] },
  },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, include: "desktop/resources/installer.nsh" },
  msiProjectCreated: async (project) => {
    const wxs = await readFile(project, "utf8");
    if (!wxs.includes("</ComponentGroup>")) throw new Error(`No component group to add "Open in LM Korvin" to in ${project}`);
    await writeFile(project, wxs.replace("</ComponentGroup>", `${OPEN_IN_LM_KORVIN_MSI}</ComponentGroup>`));
  },
  linux: {
    executableName: "lm-korvin",
    // The MCP bridge (ADR-0005); Linux packages are covered by checksums and attestations.
    extraResources: [BRIDGE],
    target: ["AppImage", "deb", "rpm"],
    category: "Office",
    maintainer: AUTHOR,
    synopsis: DESCRIPTION,
    // Story 18: a business file is a folder, and GIO and KIO give folders no type of their own, so the
    // desktop entry offers the app for folders ("Open With LM Korvin"); the app refuses one that is
    // not a business file. The deb and rpm install the entry and remove it on uninstall.
    mimeTypes: ["inode/directory"],
  },
};

export default config;
