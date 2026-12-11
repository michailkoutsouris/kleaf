// The desktop shell's esbuild bundles, defined once: desktop/build.mjs builds
// them and tools/third-party-notices.mjs lists the packages they ship.
import { join } from "node:path";

import { BUILD } from "./layout.mjs";

const common = { bundle: true, platform: "node", target: "node22", logLevel: "warning" };

/**
 * The main process, the preload and the local service, written under `root`.
 * From source (`staged` false) the service loads every package at run time;
 * a staged app bundles everything but the SQLite addon.
 */
export const desktopBundles = (root, staged) => [
  { ...common, entryPoints: ["desktop/main.ts"], outfile: join(root, BUILD.main), format: "cjs", external: ["electron"] },
  { ...common, entryPoints: ["desktop/preload.ts"], outfile: join(root, BUILD.preload), format: "cjs", external: ["electron"] },
  {
    ...common,
    entryPoints: ["desktop/service-process.ts"],
    outfile: join(root, BUILD.service),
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
