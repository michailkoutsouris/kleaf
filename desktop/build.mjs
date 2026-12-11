// Bundles the desktop shell.
//
//   node desktop/build.mjs        for running from source (`bun run desktop`): the
//                                 main process loads dist/ and the service bundle
//                                 from the repository.
//   node desktop/build.mjs <app>  stages the app electron-builder packages
//                                 (`bun run desktop:package`) in <app>, with the
//                                 same layout, so main.ts finds everything as from
//                                 the repository.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { desktopBundles } from "./bundles.mjs";
import { APP_NAME, BUILD, peerCheckFile } from "./layout.mjs";

const app = process.argv[2];
const root = app ?? ".";
if (app) await rm(app, { recursive: true, force: true });

await Promise.all(desktopBundles(root, Boolean(app)).map((options) => build(options)));

// The local connector's native parts (service/native/build.ts): the bridge an
// agent's client starts, kleaf-mcp, and what checks a connecting peer's user for
// the service: an addon it loads, or on Windows a program it starts.
// macOS builds both architectures, Linux and Windows their own.
const nativeArches = { darwin: ["arm64", "x64"] }[process.platform] ?? [process.arch];
const peerCheck = peerCheckFile(process.platform);
for (const arch of nativeArches) execFileSync("bun", ["service/native/build.ts", "--arch", arch], { stdio: "inherit" });

if (app) {
  await cp(BUILD.dist, join(app, BUILD.dist), { recursive: true });
  // Beside the service bundle, as in the repository: electron-builder keeps the target's and
  // unpacks it from the ASAR archive. The bridge goes into the package's resources from
  // service/build/native (electron-builder.config.ts).
  for (const arch of nativeArches) {
    const target = `${BUILD.native}/${process.platform}-${arch}`;
    await mkdir(join(app, target), { recursive: true });
    await cp(join(target, peerCheck), join(app, target, peerCheck));
  }
  await cp(BUILD.migrations, join(app, BUILD.migrations), { recursive: true });

  // SQLite3 Multiple Ciphers, installed under the better-sqlite3 alias: its
  // JavaScript and its Node-API prebuilds, never a local compile. The builder
  // configuration keeps only the target's own prebuild.
  const from = "service/node_modules/better-sqlite3";
  const to = join(app, "node_modules/better-sqlite3");
  const sqlite = JSON.parse(await readFile(join(from, "package.json"), "utf8"));
  await mkdir(to, { recursive: true });
  await Promise.all(["lib", "prebuilds", "LICENSE"].map((entry) => cp(join(from, entry), join(to, entry), { recursive: true })));
  // Its one dependency (node-addon-api) only serves a compile from source.
  const { name, version, license, main, exports } = sqlite;
  await writeFile(join(to, "package.json"), JSON.stringify({ name, version, license, main, exports }, null, 2));

  // The version: package.json's, unless a build sets APP_VERSION (CI's older-version builds).
  const { license: appLicense, version: appVersion } = JSON.parse(await readFile("package.json", "utf8"));
  await writeFile(
    join(app, "package.json"),
    JSON.stringify(
      {
        name: APP_NAME,
        version: process.env.APP_VERSION || appVersion,
        // Product name, description, author and homepage: electron-builder.config.ts (extraMetadata).
        license: appLicense,
        main: BUILD.main,
        dependencies: { "better-sqlite3": `npm:${name}@${version}` },
      },
      null,
      2,
    ),
  );
}
