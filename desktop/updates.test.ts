// The desktop shell's automatic updates (ADR-0004): when the release feed is
// checked, what turning the check off stops, and what Restart to update does
// first. electron-updater and the local service are test doubles here; the
// packaged app against a local fake release feed is desktop/e2e/updates.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UpdateChannel } from "../src/shared/desktop-contract";
import { createUpdates, updateChannel, type UpdateError, type UpdateSettings, type Updater } from "./updates";

const DAY = 24 * 60 * 60 * 1000;

/** electron-updater as the shell drives it: each check answers with `next()`. */
function fakeUpdater(next: () => ReturnType<Updater["checkForUpdates"]> = async () => noUpdate) {
  const listeners: Array<(error: Error) => void> = [];
  return {
    checkForUpdates: vi.fn(next),
    quitAndInstall: vi.fn(),
    on: vi.fn((_event: "error", listener: (error: Error) => void) => void listeners.push(listener)),
    fail: (error: Error) => listeners.forEach((listener) => listener(error)),
  };
}

const noUpdate = { isUpdateAvailable: false, updateInfo: { version: "1.0.0" } };

/** A check that finds `version` and downloads it; the download settles when the test says. */
function updateFound(version: string) {
  let settle!: { resolve: () => void; reject: (error: Error) => void };
  const downloadPromise = new Promise<void>((resolve, reject) => (settle = { resolve, reject }));
  const cancellationToken = { cancel: vi.fn() };
  return { result: { isUpdateAvailable: true, updateInfo: { version }, downloadPromise, cancellationToken }, settle, cancellationToken };
}

function setUp({
  saved = {} as UpdateSettings,
  updater = fakeUpdater(),
  prepare = async () => null as null | UpdateError,
  channel = "github" as UpdateChannel,
} = {}) {
  const settings = { ...saved };
  const options = {
    updater,
    channel,
    settings: {
      read: vi.fn(async () => ({ ...settings })),
      save: vi.fn(async (change: UpdateSettings) => void Object.assign(settings, change)),
    },
    prepare: vi.fn(prepare),
    stopTraffic: vi.fn(),
    changed: vi.fn(),
    installFailed: vi.fn(),
    now: () => new Date(Date.now()),
  };
  return { ...options, updates: createUpdates(options), stored: settings };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-25T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("when kleaf checks for updates", () => {
  it("checks at launch and once a day, the check being on by default", async () => {
    const { updates, updater } = setUp();
    await updates.start();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(DAY);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(3);
  });

  it("never checks while the setting is off", async () => {
    const { updates, updater } = setUp({ saved: { updateCheck: false } });
    await updates.start();
    await vi.advanceTimersByTimeAsync(3 * DAY);

    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect((await updates.state()).on).toBe(false);
  });

  it("has no copy that can't check: every package updates itself (SPE-24)", async () => {
    const { updates } = setUp();
    expect(await updates.state()).toEqual({ on: true, lastCheck: null, ready: null, channel: "github" });
  });

  it("records when the last check ran and whether it reached the release feed", async () => {
    let reachable = true;
    const { updates, stored } = setUp({
      updater: fakeUpdater(async () => {
        if (!reachable) throw new Error("net::ERR_INTERNET_DISCONNECTED");
        return noUpdate;
      }),
    });
    expect((await updates.state()).lastCheck).toBeNull();

    await updates.start();
    expect((await updates.state()).lastCheck).toEqual({ at: "2026-11-25T09:00:00.000Z", ok: true });

    reachable = false;
    await vi.advanceTimersByTimeAsync(DAY);
    expect((await updates.state()).lastCheck).toEqual({ at: "2026-11-26T09:00:00.000Z", ok: false });
    expect(stored.lastUpdateCheck).toEqual({ at: "2026-11-26T09:00:00.000Z", ok: false }); // kept for About across restarts
  });
});

describe("turning the update check off and on", () => {
  it("off cancels a download under way, closes the update connections and stops the daily check", async () => {
    const found = updateFound("2.0.0");
    const { updates, updater, stopTraffic, stored } = setUp({ updater: fakeUpdater(async () => found.result) });
    await updates.start();

    await updates.setOn(false);

    expect(found.cancellationToken.cancel).toHaveBeenCalled();
    expect(stopTraffic).toHaveBeenCalled();
    expect(stored.updateCheck).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * DAY);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("lets the update session carry traffic only while the check is on", async () => {
    const { updates } = setUp();
    expect(updates.allowsTraffic()).toBe(false); // before launch has read the setting
    await updates.start();
    expect(updates.allowsTraffic()).toBe(true);

    await updates.setOn(false);
    expect(updates.allowsTraffic()).toBe(false);
  });

  it("on starts the daily check without checking at once: the check runs at launch and daily only", async () => {
    const { updates, updater, stored } = setUp({ saved: { updateCheck: false } });
    await updates.start();

    await updates.setOn(true);
    expect(stored.updateCheck).toBe(true);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(DAY);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });
});

describe("Restart to update", () => {
  it("offers a downloaded update to every window, by its version", async () => {
    const found = updateFound("2.0.0");
    const { updates, changed } = setUp({ updater: fakeUpdater(async () => found.result) });
    await updates.start();
    expect((await updates.state()).ready).toBeNull();

    found.settle.resolve();
    await vi.waitFor(() => expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ ready: "2.0.0" })));
    expect((await updates.state()).ready).toBe("2.0.0");
  });

  it("does not offer an update whose download failed, and records the check as failed", async () => {
    const found = updateFound("2.0.0");
    const { updates } = setUp({ updater: fakeUpdater(async () => found.result) });
    await updates.start();

    found.settle.reject(new Error("New version 2.0.0 is not signed by the application owner"));
    await vi.waitFor(async () => expect((await updates.state()).lastCheck?.ok).toBe(false));
    expect((await updates.state()).ready).toBeNull();
  });

  it("backs up and locks the open business file first, then installs and restarts", async () => {
    const found = updateFound("2.0.0");
    const updater = fakeUpdater(async () => found.result);
    const { updates, prepare } = setUp({ updater });
    await updates.start();
    found.settle.resolve();
    await vi.waitFor(async () => expect((await updates.state()).ready).toBe("2.0.0"));

    expect(await updates.restart()).toEqual({ status: 200, body: null });

    expect(prepare).toHaveBeenCalledTimes(1);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true); // silently, then the new version starts
    expect(prepare.mock.invocationCallOrder[0]).toBeLessThan(updater.quitAndInstall.mock.invocationCallOrder[0]);
  });

  it("waits, installing nothing, while the backup can't be written", async () => {
    const found = updateFound("2.0.0");
    const updater = fakeUpdater(async () => found.result);
    const refusal = { code: "NO_BACKUP_FOLDER" as const, message: "Choose a backup folder first." };
    const { updates } = setUp({ updater, prepare: async () => refusal });
    await updates.start();
    found.settle.resolve();
    await vi.waitFor(async () => expect((await updates.state()).ready).toBe("2.0.0"));

    // The same error reply as every other preload call: its status, code and message.
    expect(await updates.restart()).toEqual({ status: 409, body: { status: 409, ...refusal } });
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect((await updates.state()).ready).toBe("2.0.0");
  });

  it("reports an install that fails after the restart began, and keeps offering the update", async () => {
    const found = updateFound("2.0.0");
    const updater = fakeUpdater(async () => found.result);
    const { updates, installFailed } = setUp({ updater });
    await updates.start();
    found.settle.resolve();
    await vi.waitFor(async () => expect((await updates.state()).ready).toBe("2.0.0"));

    await updates.restart();
    updater.fail(new Error("Code signature at URL file:///update.app did not pass validation"));

    expect(installFailed).toHaveBeenCalledWith("Code signature at URL file:///update.app did not pass validation");
    expect((await updates.state()).ready).toBe("2.0.0");
  });

  it("does nothing when no update has been downloaded", async () => {
    const { updates, updater, prepare } = setUp();
    await updates.start();

    expect((await updates.restart()).status).toBe(409);
    expect(prepare).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });
});

describe("a copy that does not update itself", () => {
  it("is the Microsoft Store's package and every other Windows copy, whose installer is unsigned", () => {
    expect(updateChannel("win32", true)).toBe("store");
    expect(updateChannel("win32", false)).toBe("manual");
    expect(updateChannel("darwin", false)).toBe("github");
    expect(updateChannel("linux", false)).toBe("github");
  });

  it.each(["store", "manual"] as const)("from %s never checks, carries no update traffic and cannot be turned on", async (channel) => {
    const found = updateFound("2.0.0");
    const { updates, updater, stored } = setUp({ channel, updater: fakeUpdater(async () => found.result) });
    await updates.start();
    await updates.setOn(true);
    await vi.advanceTimersByTimeAsync(2 * DAY);

    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(updates.allowsTraffic()).toBe(false);
    expect(stored).toEqual({});
    expect(await updates.state()).toEqual({ on: false, lastCheck: null, ready: null, channel });
    expect((await updates.restart()).status).toBe(409);
  });
});
