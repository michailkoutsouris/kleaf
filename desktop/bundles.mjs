// The desktop shell's esbuild bundles, defined once: desktop/build.mjs builds
// them and tools/third-party-notices.mjs lists the packages they ship.
import { join } from "node:path";

const common = { bundle: true, platform: "node", target: "node22", logLevel: "warning" };

/**
 * The main process, the preload and the local service, written under `root`.
 * From source (`staged` false) the service loads every package at run time;
 * a staged app bundles everything but the SQLite addon.
 */
export const desktopBundles = (root, staged) => [
  { ...common, entryPoints: ["desktop/main.ts"], outfile: join(root, "desktop/build/main.cjs"), format: "cjs", external: ["electron"] },
  { ...common, entryPoints: ["desktop/preload.ts"], outfile: join(root, "desktop/build/preload.cjs"), format: "cjs", external: ["electron"] },
  // Two levels under service/, like service/src/local/service.ts: its migrations
  // folder (../../drizzle-local) and its packages then resolve as from service/.
  {
    ...common,
    entryPoints: ["desktop/service-process.ts"],
    outfile: join(root, "service/build/desktop/service.mjs"),
    format: "esm",
    ...(staged
      ? {
          external: ["better-sqlite3"],
          // Bundled CommonJS packages still require Node's built-in modules.
          banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
        }
      : { packages: "external" }),
  },
];
