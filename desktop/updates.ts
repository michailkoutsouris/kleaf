// Automatic updates from the project's GitHub Releases (ADR-0004, spec story
// 140). With the setting on (the default) the main process checks the release
// feed at launch and once a day, and nowhere else; electron-updater downloads
// a newer version in the background and checks it (its SHA-512, and the code
// signature on macOS and Windows). "Restart to update" first backs up and locks
// the open business file, so the update never runs mid-transaction and the new
// version opens a business file only after its backup. Turning the setting off
// stops all update traffic at once. The update session's network policy
// (network-policy.ts) lets electron-updater reach the update host and nothing else.
//
// Only a copy that can check what it downloads updates itself (`channel`): on
// Windows the installer is unsigned, so nothing proves who published an update,
// and a copy from the Microsoft Store is updated by the Store. Those copies ask
// the release feed nothing and install nothing.
import { refuse, type Reply } from "./reply";

const DAY = 24 * 60 * 60 * 1000;

/** The last check of the release feed: when it ran, and whether it (and any download) succeeded. */
export type LastCheck = { at: string; ok: boolean };
/** Who installs updates: this app from GitHub Releases, the Microsoft Store, or the person by hand. */
export type UpdateChannel = "github" | "store" | "manual";
/** The channel of this copy: the Store's package, an unsigned Windows installer, or a copy that updates itself. */
export const updateChannel = (platform: NodeJS.Platform, windowsStore: boolean): UpdateChannel =>
  windowsStore ? "store" : platform === "win32" ? "manual" : "github";
/** `ready` is the downloaded version waiting for a restart. */
export type UpdateState = { on: boolean; lastCheck: LastCheck | null; ready: string | null; channel: UpdateChannel };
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
  settings,
  prepare,
  stopTraffic,
  changed,
  installFailed,
  channel = "github",
  now = () => new Date(),
}: {
  updater: Updater;
  settings: { read(): Promise<UpdateSettings>; save(change: UpdateSettings): Promise<void> };
  /** Backs up and locks the open business file; an error when the update must wait. */
  prepare(): Promise<UpdateError | null>;
  /** Closes the update session's open connections. */
  stopTraffic(): void;
  /** Tells every window. */
  changed(state: UpdateState): void;
  /** An install that failed after Restart to update began. */
  installFailed(message: string): void;
  /** Anything but "github": this copy never checks, downloads or installs. */
  channel?: UpdateChannel;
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

  const selfUpdating = channel === "github";
  const isOn = async () => selfUpdating && (await settings.read()).updateCheck !== false;

  async function state(): Promise<UpdateState> {
    if (!selfUpdating) return { on: false, lastCheck: null, ready: null, channel };
    const saved = await settings.read();
    return { on: saved.updateCheck !== false, lastCheck: saved.lastUpdateCheck ?? null, ready, channel };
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
      if (!selfUpdating) return;
      on = value;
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
    async restart(): Promise<Reply> {
      if (!ready) return refuse(409, "NO_UPDATE_READY", "No update has been downloaded.");
      const refused = await prepare();
      if (refused) return refuse(409, refused.code, refused.message);
      installing = true;
      updater.quitAndInstall(true, true); // silently on Windows, then the new version starts
      return { status: 200, body: null };
    },
  };
}
