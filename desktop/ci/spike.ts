// The packaged-app spike's CI steps (#12), on the runner's own OS and arch:
//
//   bun desktop/ci/spike.ts install     checks the update metadata, installs every package in
//                                       desktop/build/release with the network disconnected, checks
//                                       the installed release fuses, launches each one offline (the
//                                       kept one also with the update check off), and keeps one
//                                       installed; records installer sizes; prints the kept
//                                       executable (for KLEAF_APP)
//   bun desktop/ci/spike.ts install-over
//                                       installs this build's kept package type over an installed
//                                       older version with the network disconnected, as a person
//                                       updating by hand would; prints the executable (for KLEAF_APP)
//   bun desktop/ci/spike.ts test-build  turns the kept install into the test build (inspector on)
//   bun desktop/ci/spike.ts offline -- <command...>
//                                       runs <command> with all outbound traffic blocked and
//                                       monitored, after proving the monitor sees a control attempt;
//                                       fails on any outbound attempt (the suite runs with the update
//                                       check off, or against a fake release feed on loopback)
//   bun desktop/ci/spike.ts glibc       records the minimum glibc of Electron and of the SQLite module
//   bun desktop/ci/spike.ts uninstall   uninstalls the kept package (Windows, Linux) and checks that
//                                       "Open in kleaf" went with it
//   bun desktop/ci/spike.ts store       Windows: registers the Microsoft Store's package, checks its
//                                       identity, and launches it offline: it must run as a packaged
//                                       app and make no outbound attempt (the Store updates it)
//
// Each command lives in its own module over the shared steps (steps.ts); offline.ts holds the
// three egress monitors.
import { existsSync, readFileSync } from "node:fs";

import { HARNESS_ENV } from "../env";
import { glibc } from "./glibc";
import { install, installOver, testBuild, uninstall } from "./install";
import { offlineChecked } from "./offline";
import { KEPT } from "./steps";
import { store } from "./store";

const commands: Record<string, (rest: string[]) => Promise<void>> = {
  install,
  "install-over": installOver,
  "test-build": testBuild,
  glibc,
  uninstall,
  store,
  offline: async (rest) => {
    if (rest[0] !== "--") return usage();
    const exe = existsSync(KEPT) ? readFileSync(KEPT, "utf8") : undefined;
    await offlineChecked(rest.slice(1), process.env[HARNESS_ENV.egressLabel] || "packaged suite", { app: exe });
  },
};

function usage(): never {
  console.error("usage: bun desktop/ci/spike.ts install | install-over | test-build | glibc | uninstall | store | offline -- <command...>");
  process.exit(2);
}

const [command, ...rest] = process.argv.slice(2);
const step = Object.hasOwn(commands, command ?? "") ? commands[command] : usage();
await step(rest);
