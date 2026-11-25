// The release artifact's Electron fuses (spec: Desktop shell), and the one
// test build Playwright drives, which differs from it only in the inspector.
//
//   bun desktop/fuses.ts check <app>        fails unless <app> has the release fuses
//   bun desktop/fuses.ts test-build <app>   turns <app> (a copy) into the test build
//
// <app> is the packaged executable or, on macOS, the .app bundle.
import { flipFuses, FuseState, FuseV1Options, FuseVersion, getCurrentFuseWire } from "@electron/fuses";

/** The release fuses, which the packaging flips on every target (the rest keep Electron's defaults). */
export const RELEASE_FUSES = {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
} as const;

/** Each checked fuse and whether the release has it on. */
const CHECKED = Object.entries(RELEASE_FUSES).flatMap(([fuse, on]) =>
  typeof on === "boolean" ? [[Number(fuse) as FuseV1Options, on] as const] : [],
);

/** Playwright's Electron launcher passes --inspect=0, which only this fuse allows. */
const DEBUGGING = FuseV1Options.EnableNodeCliInspectArguments;

/**
 * Every way the fuses of `app` differ from the release (or, with `testBuild`,
 * from the test build). Electron validates ASAR integrity on macOS and Windows
 * only, so Linux is not asked for it.
 */
export async function fuseProblems(app: string, { platform = process.platform, testBuild = false } = {}) {
  const wire = await getCurrentFuseWire(app);
  const build = testBuild ? "the test build" : "the release";
  const problems: string[] = [];
  for (const [fuse, releaseOn] of CHECKED) {
    if (fuse === FuseV1Options.EnableEmbeddedAsarIntegrityValidation && platform === "linux") continue;
    const wanted = testBuild && fuse === DEBUGGING ? true : releaseOn;
    const on = wire[fuse] === FuseState.ENABLE;
    if (on !== wanted) problems.push(`${FuseV1Options[fuse]} is ${on ? "on" : "off"}; ${build} needs it ${wanted ? "on" : "off"}`);
  }
  return problems;
}

/** Turns a copy of the release `app` into the test build: the inspector on, nothing else changed. */
export async function makeTestBuild(app: string) {
  await flipFuses(app, { version: FuseVersion.V1, resetAdHocDarwinSignature: isMacBundle(app), [DEBUGGING]: true });
}

/** An arm64 Mac runs only signed code: a bundle whose fuses changed needs a fresh ad-hoc signature. */
export const isMacBundle = (app: string) => app.endsWith(".app");

if (import.meta.main) {
  const [command, app] = process.argv.slice(2);
  if (!app || (command !== "check" && command !== "test-build")) {
    console.error("usage: bun desktop/fuses.ts check|test-build <app>");
    process.exit(2);
  }
  if (command === "test-build") await makeTestBuild(app);
  const problems = await fuseProblems(app, { testBuild: command === "test-build" });
  for (const problem of problems) console.error(`${app}: ${problem}`);
  if (problems.length) process.exit(1);
  console.log(`${app}: ${command === "check" ? "release" : "test build"} fuses are set`);
}
