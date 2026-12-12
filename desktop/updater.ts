// electron-updater's internals, confined to this adapter. electron-updater is
// pinned to an exact version (package.json) and updater.test.ts checks that the
// internals relied on here are still there, so an upgrade that moves them fails
// a test instead of an update.
import { autoUpdater, DebUpdater, RpmUpdater } from "electron-updater";
import type { ClientRequest } from "electron";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { APP_NAME } from "./layout.mjs";
import type { Updater } from "./updates";

/** electron-updater's request factory, which it keeps on the updater (not public API). */
type HttpExecutor = { createRequest(...args: unknown[]): ClientRequest };

/**
 * The app's updater: downloads on its own, installs only on Restart to update.
 * `feed` is a test's local fake release feed; `abortRequests` stops every
 * request it has running.
 */
export function createElectronUpdater({ feed, packaged, userData }: { feed: string | null; packaged: boolean; userData: string }) {
  // The system package manager installs a downloaded deb or rpm from the file
  // alone: never apt-get or dnf, which would fetch from the distribution's mirrors.
  DebUpdater.installWithCommandRunner = (_manager, file, run) => run(["dpkg", "-i", file]);
  RpmUpdater.installWithCommandRunner = (_manager, file, run) => run(["rpm", "-U", file]);

  const updater = autoUpdater;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = false; // only Restart to update installs, after its backup
  if (feed) {
    updater.forceDevUpdateConfig = true;
    // An unpackaged run has no app-update.yml, where the download cache is named.
    if (!packaged) {
      const config = join(userData, "dev-app-update.yml");
      writeFileSync(config, `updaterCacheDirName: ${APP_NAME}-updater-test\n`);
      updater.updateConfigPath = config; // before the feed: setting it forgets one
    }
    updater.setFeedURL({ provider: "generic", url: feed });
  }

  // electron-updater's cancel leaves its request running, and closing the
  // session's connections spares active ones: its requests are kept here, so
  // turning the check off can abort them.
  const executor = (updater as unknown as { httpExecutor: HttpExecutor }).httpExecutor;
  const inFlight = new Set<ClientRequest>();
  const createRequest = executor.createRequest.bind(executor);
  executor.createRequest = (...args) => {
    const request = createRequest(...args);
    const done = () => inFlight.delete(request);
    inFlight.add(request);
    request.on("response", (response) => response.on("end", done).on("aborted", done).on("error", done));
    request.on("abort", done).on("error", done);
    return request;
  };

  return {
    updater: updater as Updater,
    abortRequests() {
      for (const request of inFlight) request.abort();
    },
  };
}
