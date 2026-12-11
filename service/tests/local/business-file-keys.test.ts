// Seam 1: the key lifecycle operations of the local service on real business
// files: change passphrase, reissue the recovery key and reveal the data key.
// Each only rewraps one slot of the key envelope; the database is untouched.
import { execFileSync } from "node:child_process";
import { copyFile, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { FOLDER_LOOK_FILE } from "../../src/local/folder-look";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService, type LocalService } from "../../src/local/service";
import { fingerprint, freshBusinessFile, PASSPHRASE, tempFolder } from "./helpers";

// Pass-through, so a test can make the step that puts a new key envelope in place fail.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

const NEW_PASSPHRASE = "a brand new passphrase";

const readEnvelope = async (path: string) => JSON.parse(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));

const names = async (service: LocalService) =>
  ((await service.dispatch("customers.listCustomers", {}, "desktop")) as Array<{ fullName: string }>).map(
    (c) => c.fullName,
  );

const saveCustomer = (service: LocalService, fullName: string) =>
  service.dispatch("customers.upsertCustomer", { fullName, country: "GR", clientMutationId: crypto.randomUUID() }, "desktop");

/** A new service on the same business file, as after a restart: proves what is on disk. */
async function reopened(path: string) {
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  await service.open(path);
  return service;
}

describe("changing the passphrase", () => {
  it("opens the file with the new passphrase and no longer with the old one", async () => {
    const { service, path } = await freshBusinessFile();
    await saveCustomer(service, "Before The Change");

    await service.changePassphrase({ passphrase: PASSPHRASE }, NEW_PASSPHRASE);

    const restarted = await reopened(path);
    await expect(restarted.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    await restarted.unlock({ passphrase: NEW_PASSPHRASE });
    expect(await names(restarted)).toEqual(["Before The Change"]);
    await restarted.lock();
  });

  it("can be proven with the recovery key when the passphrase is forgotten, and the recovery key keeps working", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    await service.lock();
    await service.unlock({ recoveryKey });

    await service.changePassphrase({ recoveryKey }, NEW_PASSPHRASE);

    for (const secret of [{ passphrase: NEW_PASSPHRASE }, { recoveryKey }]) {
      const restarted = await reopened(path);
      await restarted.unlock(secret);
      expect(restarted.status().locked).toBe(false);
      await restarted.lock();
    }
  });

  it("refuses a wrong current passphrase or recovery key with its own message and changes nothing", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    const other = await freshBusinessFile();
    const before = await readEnvelope(path);

    await expect(service.changePassphrase({ passphrase: "not the passphrase" }, NEW_PASSPHRASE)).rejects.toMatchObject({
      code: "WRONG_PASSPHRASE",
      message: "The passphrase is not correct.",
    });
    await expect(service.changePassphrase({ recoveryKey: other.recoveryKey }, NEW_PASSPHRASE)).rejects.toMatchObject({
      code: "WRONG_RECOVERY_KEY",
      message: "This recovery key does not open this business file.",
    });
    await expect(service.changePassphrase({ passphrase: PASSPHRASE }, "")).rejects.toMatchObject({
      code: "PASSPHRASE_REQUIRED",
    });
    // The window's rule, enforced here too: a script can't set a shorter passphrase.
    await expect(service.changePassphrase({ passphrase: PASSPHRASE }, "short")).rejects.toMatchObject({
      code: "PASSPHRASE_TOO_SHORT",
    });
    expect(await readEnvelope(path)).toEqual(before);

    await service.lock();
    await service.unlock({ passphrase: PASSPHRASE });
    await service.lock();
    await service.unlock({ recoveryKey });
  });

  it("does not re-encrypt the database: its bytes and the data key stay the same", async () => {
    const { service, path } = await freshBusinessFile();
    await saveCustomer(service, "Kept As Is");
    await service.lock();
    const database = (await fingerprint(path))[BUSINESS_FILE.database];
    const dataKey = await service.revealKey(PASSPHRASE);

    await service.unlock({ passphrase: PASSPHRASE });
    await service.changePassphrase({ passphrase: PASSPHRASE }, NEW_PASSPHRASE);
    await service.lock();

    expect((await fingerprint(path))[BUSINESS_FILE.database]).toBe(database);
    expect(await service.revealKey(NEW_PASSPHRASE)).toEqual(dataKey);
  });
});

const RECOVERY_KEY_TEXT = /^[A-Z2-7]{4}(-[A-Z2-7]{4}){13}$/;

describe("issuing a new recovery key", () => {
  it("takes effect once the person confirms it: the old key stops opening the file, the passphrase still does", async () => {
    const { service, path, recoveryKey: oldKey } = await freshBusinessFile();

    const { recoveryKey: newKey } = await service.reissueRecoveryKey(PASSPHRASE);
    expect(newKey).toMatch(RECOVERY_KEY_TEXT);
    expect(newKey).not.toBe(oldKey);

    // Shown but not confirmed yet: the business file still has the old key.
    const before = await reopened(path);
    await expect(before.unlock({ recoveryKey: newKey })).rejects.toMatchObject({ code: "WRONG_RECOVERY_KEY" });
    await before.unlock({ recoveryKey: oldKey });
    await before.lock();

    await service.confirmRecoveryKey(newKey);

    const after = await reopened(path);
    await expect(after.unlock({ recoveryKey: oldKey })).rejects.toMatchObject({
      code: "WRONG_RECOVERY_KEY",
      message: "This recovery key does not open this business file.",
    });
    await after.unlock({ recoveryKey: newKey });
    await after.lock();
    await after.unlock({ passphrase: PASSPHRASE });
    await after.lock();
  });

  it("asks for the passphrase: a wrong one, or the recovery key in its place, issues nothing", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    const before = await readEnvelope(path);

    await expect(service.reissueRecoveryKey("not the passphrase")).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    await expect(service.reissueRecoveryKey(recoveryKey)).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    await expect(service.confirmRecoveryKey(recoveryKey)).rejects.toMatchObject({ code: "RECOVERY_KEY_NOT_ISSUED" });
    expect(await readEnvelope(path)).toEqual(before);
  });

  it("stores only the key on screen, and forgets an unconfirmed key when the file locks", async () => {
    const { service, path, recoveryKey: oldKey } = await freshBusinessFile();
    const before = await readEnvelope(path);

    // Two windows each issue a key; the first one's is no longer the issued one.
    const first = await service.reissueRecoveryKey(PASSPHRASE);
    const second = await service.reissueRecoveryKey(PASSPHRASE);
    await expect(service.confirmRecoveryKey(first.recoveryKey)).rejects.toMatchObject({ code: "RECOVERY_KEY_NOT_ISSUED" });

    // The idle lock fires while the key is on screen: the key is gone, so nothing is stored.
    await service.lock();
    await expect(service.confirmRecoveryKey(second.recoveryKey)).rejects.toMatchObject({
      code: "RECOVERY_KEY_NOT_ISSUED",
    });
    expect(await readEnvelope(path)).toEqual(before);
    await service.unlock({ recoveryKey: oldKey });
  });
});

describe("backups around a key change", () => {
  it("keep the secrets they were made with, and the next backup takes the new passphrase", async () => {
    const { service } = await freshBusinessFile();
    await service.setBackupFolder(await tempFolder());
    const before = (await service.backUp()).path!;
    await service.changePassphrase({ passphrase: PASSPHRASE }, NEW_PASSPHRASE);
    const after = (await service.backUp()).path!;

    const restorer = createLocalService({ argon2: ARGON2_FLOOR });
    onTestFinished(() => restorer.lock());
    const target = async () => join(await tempFolder(), "Restored.kleaf");
    await restorer.restore(before, { passphrase: PASSPHRASE }, await target());
    await expect(restorer.restore(after, { passphrase: PASSPHRASE }, await target())).rejects.toMatchObject({
      code: "WRONG_PASSPHRASE",
    });
    await restorer.restore(after, { passphrase: NEW_PASSPHRASE }, await target());
    expect(restorer.status().locked).toBe(false);
  });
});

describe("the key envelope", () => {
  it("keeps every other slot, such as a device slot, through both changes", async () => {
    const { service, path } = await freshBusinessFile();
    await service.lock();
    // A device slot as a later version writes it: opaque to these operations.
    const device = { kdf: "secure-enclave", keyTag: "test-tag", iv: "aXY=", wrappedKey: "d3JhcHBlZA==" };
    const envelope = await readEnvelope(path);
    await writeFile(join(path, BUSINESS_FILE.envelope), JSON.stringify({ ...envelope, slots: { ...envelope.slots, device } }));
    await service.open(path);

    await service.changePassphrase({ passphrase: PASSPHRASE }, NEW_PASSPHRASE);
    const { recoveryKey } = await service.reissueRecoveryKey(NEW_PASSPHRASE);
    await service.confirmRecoveryKey(recoveryKey);

    expect((await readEnvelope(path)).slots.device).toEqual(device);
  });

  it("is replaced atomically: an interruption leaves the old secrets working and no stray file", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    await service.lock();
    const before = await readEnvelope(path);

    vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error("power cut"), { code: "EIO" }));
    await expect(service.changePassphrase({ passphrase: PASSPHRASE }, NEW_PASSPHRASE)).rejects.toThrow("power cut");
    const issued = await service.reissueRecoveryKey(PASSPHRASE);
    vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error("power cut"), { code: "EIO" }));
    await expect(service.confirmRecoveryKey(issued.recoveryKey)).rejects.toThrow("power cut");

    expect(await readEnvelope(path)).toEqual(before);
    expect((await readdir(path)).sort()).toEqual([BUSINESS_FILE.database, BUSINESS_FILE.envelope, FOLDER_LOOK_FILE].filter(Boolean).sort());
    const restarted = await reopened(path);
    await expect(restarted.unlock({ passphrase: NEW_PASSPHRASE })).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    await restarted.unlock({ passphrase: PASSPHRASE });
    await restarted.lock();
    await restarted.unlock({ recoveryKey });
    await restarted.lock();

    // The service still holds the old envelope and the issued key, so trying again works.
    await service.changePassphrase({ passphrase: PASSPHRASE }, NEW_PASSPHRASE);
    await service.confirmRecoveryKey(issued.recoveryKey);
    const retried = await reopened(path);
    await retried.unlock({ passphrase: NEW_PASSPHRASE });
    await retried.lock();
    await retried.unlock({ recoveryKey: issued.recoveryKey });
    await retried.lock();
  });
});

/** The standard SQLCipher command-line tool, when this computer has one (SQLCIPHER or `sqlcipher` on PATH). */
function sqlcipherTool() {
  const candidate = process.env.SQLCIPHER || "sqlcipher";
  try {
    execFileSync(candidate, ["-version"], { stdio: "ignore" });
    return candidate;
  } catch {
    return null;
  }
}

describe("checking the passphrase of the open business file", () => {
  it("accepts the passphrase alone, and changes nothing", async () => {
    const { service, recoveryKey } = await freshBusinessFile();

    await expect(service.checkPassphrase("not the passphrase")).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    await expect(service.checkPassphrase(recoveryKey)).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    expect(await service.checkPassphrase(PASSPHRASE)).toEqual({ ok: true });
    expect(service.status()).toMatchObject({ locked: false });
  });
});

describe("revealing the database key", () => {
  it("needs the passphrase itself: a wrong one or the recovery key is refused", async () => {
    const { service, recoveryKey } = await freshBusinessFile();

    await expect(service.revealKey("not the passphrase")).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    await expect(service.revealKey(recoveryKey)).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    expect((await service.revealKey(PASSPHRASE)).databaseKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it("never writes the key to the business file's folder or to the logs", async () => {
    const { service, path } = await freshBusinessFile();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logged.push(...args));
    }

    const { databaseKey } = await service.revealKey(PASSPHRASE);
    await service.changePassphrase({ passphrase: PASSPHRASE }, NEW_PASSPHRASE);
    await service.lock();
    vi.restoreAllMocks();

    expect(JSON.stringify(logged)).not.toContain(databaseKey);
    for (const name of await readdir(path)) {
      const bytes = await readFile(join(path, name));
      expect(bytes.includes(databaseKey, 0, "utf8"), name).toBe(false);
      expect(bytes.includes(databaseKey.toUpperCase(), 0, "utf8"), name).toBe(false);
      expect(bytes.includes(Buffer.from(databaseKey, "hex")), name).toBe(false);
    }
  });

  const sqlcipher = sqlcipherTool();
  it.skipIf(!sqlcipher)("opens the business file in the standard SQLCipher command-line tool as documented", async () => {
    const { service, path } = await freshBusinessFile();
    await saveCustomer(service, "Read By SQLCipher");
    await service.lock();
    const { databaseKey } = await service.revealKey(PASSPHRASE);
    // docs/open-with-sqlcipher.md: work on a copy, key it first, SQLCipher 4 defaults.
    const copy = join(await tempFolder(), "business-copy.db");
    await copyFile(join(path, BUSINESS_FILE.database), copy);

    const output = execFileSync(sqlcipher!, [copy], {
      input: `PRAGMA key = "x'${databaseKey}'";\nPRAGMA cipher_compatibility = 4;\nSELECT full_name FROM customers;\n`,
      encoding: "utf8",
    });
    expect(output).toContain("Read By SQLCipher");
  });
});

