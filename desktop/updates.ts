// Automatic updates from the project's GitHub Releases (ADR-0004, spec story
// 140). With the setting on (the default) the main process checks the release
// feed at launch and once a day, and nowhere else; electron-updater downloads
// a newer version in the background and checks it (its SHA-512, and the code
// signature on macOS and Windows). "Restart to update" first backs up and locks
// the open business file, so the update never runs mid-transaction and the new
// version opens a business file only after its backup. Turning the setting off
// stops all update traffic at once. The update session's network policy
// (network-policy.ts) lets electron-updater reach the update host and nothing else.
const DAY = 24 * 60 * 60 * 1000;

/** The last check of the release feed: when it ran, and whether it (and any download) succeeded. */
export type LastCheck = { at: string; ok: boolean };
/**
 * `supported` is false for a copy installed from the MSI package (a newer MSI
 * package updates it); `ready` is the downloaded version waiting for a restart.
 */
export type UpdateState = { supported: boolean; on: boolean; lastCheck: LastCheck | null; ready: string | null };
/** What desktop-settings.json keeps about updates. */
export type UpdateSettings = { updateCheck?: boolean; lastUpdateCheck?: LastCheck };
export type UpdateError = { code: string; message: string };

/** The part of electron-updater's AppUpdater the shell uses. */
export type Updater = {
  checkForUpdates(): Promise<{
    isUpdateAvailable: boolean;
    updateInfo: { version: string };
    downloadPromise?: Promise<unknown> | null;
    cancellationToken?: { cancel(): void };
  } | null>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: "error", listener: (error: Error) => void): unknown;
};

export function createUpdates({
  updater,
  supported,
  settings,
  prepare,
  stopTraffic,
  changed,
  installFailed,
  now = () => new Date(),
}: {
  updater: Updater;
  supported: boolean;
  settings: { read(): Promise<UpdateSettings>; save(change: UpdateSettings): Promise<void> };
  /** Backs up and locks the open business file; an error when the update must wait. */
  prepare(): Promise<UpdateError | null>;
  /** Closes the update session's open connections. */
  stopTraffic(): void;
  /** Tells every window. */
  changed(state: UpdateState): void;
  /** An install that failed after Restart to update began. */
  installFailed(message: string): void;
  now?: () => Date;
}) {
  let daily: ReturnType<typeof setInterval> | undefined;
  let download: { cancel(): void } | undefined;
  let ready: string | null = null;
  let installing = false;
  /** The setting as last read or set; the update session carries nothing until launch reads it. */
  let on = false;

  // electron-updater emits every failure as "error" (and throws without a listener).
  updater.on("error", (error) => {
    if (!installing) return; // a check or a download: check() records it
    installing = false;
    installFailed(error.message);
  });

  const isOn = async () => supported && (await settings.read()).updateCheck !== false;

  async function state(): Promise<UpdateState> {
    const saved = await settings.read();
    return { supported, on: supported && saved.updateCheck !== false, lastCheck: saved.lastUpdateCheck ?? null, ready };
  }

  async function record(ok: boolean) {
    await settings.save({ lastUpdateCheck: { at: now().toISOString(), ok } });
    changed(await state());
  }

  /** Checks the release feed; a found update downloads in the background. */
  async function check() {
    let found: Awaited<ReturnType<Updater["checkForUpdates"]>>;
    try {
      found = await updater.checkForUpdates();
    } catch {
      return record(false);
    }
    if (!found) return; // electron-updater is inactive: an unpackaged run with no test feed
    await record(true);
    if (found.isUpdateAvailable && found.downloadPromise) void downloaded(found);
  }

  async function downloaded(found: NonNullable<Awaited<ReturnType<Updater["checkForUpdates"]>>>) {
    download = found.cancellationToken;
    try {
      await found.downloadPromise;
      ready = found.updateInfo.version;
      changed(await state());
    } catch {
      if (on) await record(false); // not when turning the check off cancelled it
    } finally {
      download = undefined;
    }
  }

  function scheduleDaily() {
    clearInterval(daily);
    daily = setInterval(() => void check(), DAY);
  }

  return {
    /** At launch: checks now and then daily, when the setting is on. */
    async start() {
      on = await isOn();
      if (!on) return;
      scheduleDaily();
      await check();
    },

    state,

    /** Whether the update session may carry a request now. */
    allowsTraffic: () => on,

    /** Turning it on starts the daily check; turning it off stops all update traffic at once. */
    async setOn(value: boolean) {
      on = value && supported;
      await settings.save({ updateCheck: value });
      if (on) scheduleDaily();
      else {
        clearInterval(daily);
        download?.cancel();
        stopTraffic();
      }
      changed(await state());
    },

    /** Backs up and locks the open business file, then installs the downloaded update and restarts. */
    async restart(): Promise<{ status: number; body: UpdateError | null }> {
      if (!ready) return { status: 409, body: { code: "NO_UPDATE_READY", message: "No update has been downloaded." } };
      const refused = await prepare();
      if (refused) return { status: 409, body: refused };
      installing = true;
      updater.quitAndInstall(true, true); // silently on Windows, then the new version starts
      return { status: 200, body: null };
    },
  };
}
