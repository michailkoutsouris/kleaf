// electron-builder packages the staged app (desktop/build/app, from
// `node desktop/build.mjs desktop/build/app`) into unsigned installers for
// the current OS: dmg on macOS, NSIS and MSI on Windows, AppImage, deb and rpm
// on Linux, for x64 or arm64 (`bun run desktop:package --x64`, `--arm64`, or both).
import type { Configuration } from "electron-builder";
import { join } from "node:path";

import { devDependencies } from "../package.json";
import { fuseProblems, isMacBundle, RELEASE_FUSES } from "./fuses";

const config: Configuration = {
  appId: "com.lmkorvin.desktop",
  productName: "LM Korvin",
  copyright: "LM Korvin contributors, AGPL-3.0-or-later",
  electronVersion: devDependencies.electron,
  // icon.png is public/favicon.svg (the project's own mark) rendered at 1024 px.
  directories: { app: "desktop/build/app", output: "desktop/build/release", buildResources: "desktop/resources" },
  artifactName: "LM-Korvin-${version}-${os}-${arch}.${ext}",

  // SQLite3 Multiple Ciphers ships Node-API prebuilds for every target: nothing
  // is rebuilt, the addon sits outside the ASAR archive, and each target keeps
  // only its own prebuild.
  npmRebuild: false,
  nodeGypRebuild: false,
  buildDependenciesFromSource: false,
  // Only the .node file is unpacked: the module's JavaScript stays inside the
  // archive that ASAR integrity covers.
  asar: { smartUnpack: false },
  asarUnpack: ["node_modules/better-sqlite3/prebuilds/*.node"],
  files: ["**/*", "!node_modules/better-sqlite3/prebuilds/*", "node_modules/better-sqlite3/prebuilds/${platform}-${arch}.node"],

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
    target: ["dmg"],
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
    // Explorer applies file types to files only; the packaged test records whether a folder shows as one item.
    fileAssociations: [{ ext: "korvin", name: "LM Korvin business file", role: "Editor" }],
  },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true },
  linux: {
    executableName: "lm-korvin",
    target: ["AppImage", "deb", "rpm"],
    category: "Office",
    maintainer: "LM Korvin contributors",
    synopsis: "An offline desktop ERP for small businesses",
    fileAssociations: [{ ext: "korvin", name: "LM Korvin business file", mimeType: "application/x-lmkorvin-business-file" }],
  },
};

export default config;
