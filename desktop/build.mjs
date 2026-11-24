// Bundles the desktop shell for running from source (`bun run desktop`).
// Packaging comes later; until then the main process loads dist/ and the
// service bundle from the repository.
import { build } from "esbuild";

const common = { bundle: true, platform: "node", target: "node22", logLevel: "warning" };

await Promise.all([
  build({ ...common, entryPoints: ["desktop/main.ts"], outfile: "desktop/build/main.cjs", format: "cjs", external: ["electron"] }),
  build({ ...common, entryPoints: ["desktop/preload.ts"], outfile: "desktop/build/preload.cjs", format: "cjs", external: ["electron"] }),
  // Two levels under worker/, like worker/src/local/service.ts: its migrations
  // folder (../../drizzle-local) and its packages (the SQLite addon included,
  // which must not be bundled) then resolve from worker/ unchanged.
  build({
    ...common,
    entryPoints: ["desktop/service-process.ts"],
    outfile: "worker/build/desktop/service.mjs",
    format: "esm",
    packages: "external",
  }),
]);
