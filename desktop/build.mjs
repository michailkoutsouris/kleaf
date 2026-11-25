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

const app = process.argv[2];
const root = app ?? ".";
const common = { bundle: true, platform: "node", target: "node22", logLevel: "warning" };

if (app) await rm(app, { recursive: true, force: true });

await Promise.all([
  build({ ...common, entryPoints: ["desktop/main.ts"], outfile: join(root, "desktop/build/main.cjs"), format: "cjs", external: ["electron"] }),
  build({ ...common, entryPoints: ["desktop/preload.ts"], outfile: join(root, "desktop/build/preload.cjs"), format: "cjs", external: ["electron"] }),
  // Two levels under worker/, like worker/src/local/service.ts: its migrations
  // folder (../../drizzle-local) and its packages then resolve as from worker/.
  // The SQLite addon is never bundled; a staged app bundles everything else.
  build({
    ...common,
    entryPoints: ["desktop/service-process.ts"],
    outfile: join(root, "worker/build/desktop/service.mjs"),
    format: "esm",
    ...(app
      ? {
          external: ["better-sqlite3"],
          // Bundled CommonJS packages still require Node's built-in modules.
          banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
        }
      : { packages: "external" }),
  }),
]);

// The local connector's native parts (worker/native/build.ts): the bridge an
// agent's client starts, lmk-mcp, and the peer-check addon the service loads.
// macOS builds both architectures, Linux its own; Windows has none yet (#60).
const nativeArches = { darwin: ["arm64", "x64"], linux: [process.arch] }[process.platform] ?? [];
for (const arch of nativeArches) execFileSync("bun", ["worker/native/build.ts", "--arch", arch], { stdio: "inherit" });

if (app) {
  await cp("dist", join(app, "dist"), { recursive: true });
  // Beside the service bundle, as in the repository: electron-builder keeps the target's and
  // unpacks it from the ASAR archive. The bridge goes into the package's resources from
  // worker/build/native (electron-builder.config.ts).
  for (const arch of nativeArches) {
    const target = `worker/build/native/${process.platform}-${arch}`;
    await mkdir(join(app, target), { recursive: true });
    await cp(join(target, "peer-user.node"), join(app, target, "peer-user.node"));
  }
  await cp("worker/drizzle-local", join(app, "worker/drizzle-local"), { recursive: true });

  // SQLite3 Multiple Ciphers, installed under the better-sqlite3 alias: its
  // JavaScript and its Node-API prebuilds, never a local compile. The builder
  // configuration keeps only the target's own prebuild.
  const from = "worker/node_modules/better-sqlite3";
  const to = join(app, "node_modules/better-sqlite3");
  const sqlite = JSON.parse(await readFile(join(from, "package.json"), "utf8"));
  await mkdir(to, { recursive: true });
  await Promise.all(["lib", "prebuilds", "LICENSE"].map((entry) => cp(join(from, entry), join(to, entry), { recursive: true })));
  // Its one dependency (node-addon-api) only serves a compile from source.
  const { name, version, license, main, exports } = sqlite;
  await writeFile(join(to, "package.json"), JSON.stringify({ name, version, license, main, exports }, null, 2));

  const { license: appLicense } = JSON.parse(await readFile("package.json", "utf8"));
  await writeFile(
    join(app, "package.json"),
    JSON.stringify(
      {
        name: "lm-korvin",
        productName: "LM Korvin",
        version: process.env.APP_VERSION || "0.1.0",
        description: "An offline desktop ERP for small businesses",
        author: "LM Korvin contributors",
        homepage: "https://github.com/michailkoutsouris/lm-korvin",
        license: appLicense,
        main: "desktop/build/main.cjs",
        dependencies: { "better-sqlite3": `npm:${name}@${version}` },
      },
      null,
      2,
    ),
  );
}
