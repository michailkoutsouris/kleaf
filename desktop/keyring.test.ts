// The desktop shell's side of "Remember on this computer" (Linux): when it is
// offered, where the keyring slot's secret is kept, and how the unlock screen
// falls back to the passphrase. Electron's safeStorage and the local service
// are test doubles here; Seam 1 (service/tests/local/keyring-slot.test.ts)
// covers the slot itself.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PASSPHRASE } from "../service/tests/passphrase";
import { createRemember, type SafeStorageApi } from "./keyring";
import type { ServiceCall } from "./reply";

const BUSINESS_FILE = "/home/owner/My business.kleaf";

/**
 * Chromium tags each ciphertext with the key that made it: "v11" the Secret
 * Service (GNOME Keyring, KWallet), "v12" the Secret portal, "v10" its
 * fallback's hard-coded key. This double encrypts reversibly behind that tag.
 */
function fakeSafeStorage({ backend = "gnome_libsecret", tag = "v11", broken = false } = {}) {
  return {
    getSelectedStorageBackend: vi.fn(() => backend as ReturnType<SafeStorageApi["getSelectedStorageBackend"]>),
    encryptStringAsync: vi.fn(async (text: string) => {
      if (broken) throw new Error("Error while encrypting the text provided to safeStorage.encryptStringAsync.");
      return Buffer.from(tag + Buffer.from(text).toString("base64"));
    }),
    decryptStringAsync: vi.fn(async (encrypted: Buffer) => {
      const text = encrypted.toString();
      if (broken || !text.startsWith(tag)) {
        throw new Error("Error while decrypting the ciphertext provided to safeStorage.decryptStringAsync.");
      }
      return { result: Buffer.from(text.slice(3), "base64").toString(), shouldReEncrypt: false };
    }),
  };
}

/** The local service as the shell's utility process answers it, holding one business file. */
function fakeService() {
  const state = { keyringSecret: null as string | null, locked: true, issued: 0 };
  const call = vi.fn(async (request: Record<string, any>) => {
    switch (request.op) {
      case "status":
        return { status: 200, body: { path: BUSINESS_FILE, locked: state.locked, keyringSlot: state.keyringSecret !== null } };
      case "addKeyringSlot":
        if (request.passphrase !== PASSPHRASE) {
          return { status: 401, body: { code: "WRONG_PASSPHRASE", message: "The passphrase is not correct." } };
        }
        state.keyringSecret = `secret ${++state.issued}`;
        return { status: 200, body: { keyringSecret: state.keyringSecret } };
      case "removeKeyringSlot":
        state.keyringSecret = null;
        return { status: 200, body: null };
      case "unlock":
        if (state.keyringSecret === null || request.secret.keyringSecret !== state.keyringSecret) {
          return {
            status: 401,
            body: { code: "WRONG_KEYRING_SECRET", message: "The keyring no longer opens this business file." },
          };
        }
        state.locked = false;
        return { status: 200, body: null };
      default:
        throw new Error(`unexpected ${request.op}`);
    }
  });
  return { call, state };
}

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "kleaf-keyring-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

/** One run of the app: a fresh shell over the same user-data folder. */
function shell(service: ReturnType<typeof fakeService>, safeStorage = fakeSafeStorage(), platform: NodeJS.Platform = "linux") {
  return createRemember({ call: service.call as unknown as ServiceCall, safeStorage, platform, file: join(folder, "keyring.json") });
}

describe("when Remember on this computer is offered", () => {
  it.each([
    ["gnome_libsecret", "v11"],
    ["kwallet", "v11"],
    ["kwallet5", "v11"],
    ["kwallet6", "v11"],
    ["gnome_libsecret", "v12"],
  ])("is offered on Linux with %s keeping its key (%s)", async (backend, tag) => {
    const remember = shell(fakeService(), fakeSafeStorage({ backend, tag }));
    expect(await remember.settings()).toEqual({ offered: true, on: false });
  });

  it.each([
    ["the basic-text backend", { backend: "basic_text" }],
    ["an unidentified backend", { backend: "unknown" }],
    ["an unrecognised backend", { backend: "kwallet7" }],
    ["Chromium's hard-coded fallback key (no keyring running)", { tag: "v10" }],
    ["a keyring that fails to encrypt", { broken: true }],
  ])("is hidden with %s", async (_, options) => {
    const remember = shell(fakeService(), fakeSafeStorage(options));
    expect(await remember.settings()).toEqual({ offered: false, on: false });
  });

  it.each(["darwin", "win32"] as const)("is hidden on %s, without touching safeStorage", async (platform) => {
    const safeStorage = fakeSafeStorage();
    const remember = shell(fakeService(), safeStorage, platform);
    expect(await remember.settings()).toEqual({ offered: false, on: false });
    expect(safeStorage.getSelectedStorageBackend).not.toHaveBeenCalled();
    expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled();
  });

  it("refuses to turn on without a real keyring, and adds no slot", async () => {
    const service = fakeService();
    const reply = await shell(service, fakeSafeStorage({ tag: "v10" })).turnOn(PASSPHRASE);
    expect(reply).toMatchObject({ status: 409, body: { code: "KEYRING_UNAVAILABLE" } });
    expect(service.call).not.toHaveBeenCalledWith(expect.objectContaining({ op: "addKeyringSlot" }));
  });
});

describe("turning it on and off", () => {
  it("keeps the secret only encrypted by the keyring, and unlocks without the passphrase after a restart", async () => {
    const service = fakeService();
    expect(await shell(service).turnOn(PASSPHRASE)).toEqual({ status: 200, body: null });
    expect(await shell(service).settings()).toEqual({ offered: true, on: true });
    expect(await readFile(join(folder, "keyring.json"), "utf8")).not.toContain(service.state.keyringSecret!);

    const restarted = shell(service);
    expect(restarted.offersUnlock(true)).toBe(true);
    expect(await restarted.unlock()).toEqual({ status: 200, body: null });
    expect(service.call).toHaveBeenLastCalledWith({ op: "unlock", secret: { keyringSecret: "secret 1" } });
    expect(service.state.locked).toBe(false);
  });

  it("needs the passphrase to turn on: a wrong one keeps nothing", async () => {
    const service = fakeService();
    const remember = shell(service);
    expect(await remember.turnOn("not it")).toMatchObject({ status: 401, body: { code: "WRONG_PASSPHRASE" } });
    expect(await remember.settings()).toEqual({ offered: true, on: false });
  });

  it("removes the slot again when the secret can't be kept", async () => {
    const service = fakeService();
    const remember = createRemember({
      call: service.call as unknown as ServiceCall,
      safeStorage: fakeSafeStorage(),
      platform: "linux",
      file: join(folder, "missing folder", "keyring.json"),
    });
    expect(await remember.turnOn(PASSPHRASE)).toMatchObject({ status: 500, body: { code: "KEYRING_UNAVAILABLE" } });
    expect(service.call).toHaveBeenLastCalledWith({ op: "removeKeyringSlot" });
    expect(service.state.keyringSecret).toBeNull();
  });

  it("turning off removes the slot and deletes the keyring entry", async () => {
    const service = fakeService();
    await shell(service).turnOn(PASSPHRASE);

    expect(await shell(service).turnOff()).toEqual({ status: 200, body: null });
    expect(service.state.keyringSecret).toBeNull();
    expect(JSON.parse(await readFile(join(folder, "keyring.json"), "utf8"))).toEqual({});
    expect(await shell(service).settings()).toEqual({ offered: true, on: false });
  });
});

describe("unlocking with the keyring", () => {
  async function remembered(service = fakeService()) {
    await shell(service).turnOn(PASSPHRASE);
    service.call.mockClear();
    return service;
  }
  const askedToUnlock = (service: ReturnType<typeof fakeService>) =>
    service.call.mock.calls.some(([request]) => request.op === "unlock");

  it("falls back to the passphrase when the keyring entry is missing", async () => {
    const service = fakeService();
    service.state.keyringSecret = "a slot made on another computer";
    expect(await shell(service).unlock()).toMatchObject({
      status: 409,
      body: { code: "KEYRING_ENTRY_MISSING", message: "The keyring entry for this business file is missing on this computer." },
    });
    expect(askedToUnlock(service)).toBe(false);
  });

  it.each([
    ["locked or not running (Chromium falls back to its hard-coded key)", { tag: "v10" }],
    ["unable to decrypt", { broken: true }],
  ])("falls back to the passphrase when the keyring is %s", async (_, options) => {
    const service = await remembered();
    expect(await shell(service, fakeSafeStorage(options)).unlock()).toMatchObject({
      status: 409,
      body: { code: "KEYRING_UNAVAILABLE", message: "Your desktop keyring is locked or not available." },
    });
    expect(askedToUnlock(service)).toBe(false);
  });

  it("falls back to the passphrase when the keyring backend has changed", async () => {
    const service = await remembered();
    expect(await shell(service, fakeSafeStorage({ backend: "kwallet6" })).unlock()).toMatchObject({
      status: 409,
      body: {
        code: "KEYRING_CHANGED",
        message: "Your desktop keyring has changed since you turned on Remember on this computer.",
      },
    });
    expect(askedToUnlock(service)).toBe(false);
    // Shown as off, so turning it on again starts over with this keyring.
    expect(await shell(service, fakeSafeStorage({ backend: "kwallet6" })).settings()).toEqual({ offered: true, on: false });
  });

  it("passes on the service's refusal when the entry no longer opens the business file", async () => {
    const service = await remembered();
    service.state.keyringSecret = "a newer slot";
    expect(await shell(service).unlock()).toMatchObject({ status: 401, body: { code: "WRONG_KEYRING_SECRET" } });
    expect(service.state.locked).toBe(true);
  });

  it("falls back to the passphrase when keyring.json is damaged, and turning it off and on again repairs it", async () => {
    const service = await remembered();
    await writeFile(join(folder, "keyring.json"), "{ not json");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(await shell(service).unlock()).toMatchObject({ status: 409, body: { code: "KEYRING_FILE_DAMAGED" } });
    expect(askedToUnlock(service)).toBe(false);
    // Shown as on while the slot exists, so it can be turned off.
    expect(await shell(service).settings()).toEqual({ offered: true, on: true });

    expect(await shell(service).turnOff()).toEqual({ status: 200, body: null });
    expect(JSON.parse(await readFile(join(folder, "keyring.json"), "utf8"))).toEqual({});
    expect(await shell(service).turnOn(PASSPHRASE)).toEqual({ status: 200, body: null });
    expect(await shell(service).unlock()).toEqual({ status: 200, body: null });
    quiet.mockRestore();
  });

  it("is used only when the app starts: after a lock, the passphrase is needed until a restart", async () => {
    const service = await remembered();
    const remember = shell(service);
    expect(remember.offersUnlock(true)).toBe(true);
    expect(remember.offersUnlock(false)).toBe(false);

    remember.locked();
    expect(remember.offersUnlock(true)).toBe(false);
    expect(await remember.unlock()).toMatchObject({ status: 423, body: { code: "KEYRING_AFTER_LOCK" } });
    expect(askedToUnlock(service)).toBe(false);

    expect(shell(service).offersUnlock(true)).toBe(true);
  });

  it("does not unlock when a lock comes while the keyring answers", async () => {
    const service = await remembered();
    const safeStorage = fakeSafeStorage();
    const remember = shell(service, safeStorage);
    const decrypt = safeStorage.decryptStringAsync.getMockImplementation()!;
    safeStorage.decryptStringAsync.mockImplementationOnce(async (encrypted) => {
      remember.locked();
      return decrypt(encrypted);
    });

    expect(await remember.unlock()).toMatchObject({ status: 423, body: { code: "KEYRING_AFTER_LOCK" } });
    expect(askedToUnlock(service)).toBe(false);
  });

  it("is never tried off Linux", async () => {
    const service = await remembered();
    const remember = shell(service, fakeSafeStorage(), "darwin");
    expect(remember.offersUnlock(true)).toBe(false);
    expect(await remember.unlock()).toMatchObject({ status: 409, body: { code: "KEYRING_UNAVAILABLE" } });
  });
});
