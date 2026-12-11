// Seam 1: "Remember on this computer" (Linux, spec stories 23 to 25 and 44) at
// the local service. The service adds a keyring slot whose secret the desktop
// shell keeps in the desktop keyring; here a Map stands in for that keyring.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { readBackup } from "../../src/local/backup";
import { ARGON2_FLOOR } from "../../src/local/envelope";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService } from "../../src/local/service";
import { freshBusinessFile, PASSPHRASE, tempFolder } from "./helpers";

type Service = ReturnType<typeof createLocalService>;

/** The desktop keyring's test double: one secret per business file. */
const keyring = () => new Map<string, string>();

const readEnvelope = async (path: string) => JSON.parse(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));

const saveCustomer = (service: Service, fullName: string) =>
  service.dispatch("customers.upsertCustomer", { fullName, country: "GR", clientMutationId: crypto.randomUUID() }, "desktop");

const names = async (service: Service) =>
  ((await service.dispatch("customers.listCustomers", {}, "desktop")) as Array<{ fullName: string }>).map((c) => c.fullName);

/** A new service on the same business file, as after a restart: proves what is on disk. */
async function restarted(path: string) {
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  await service.open(path);
  return service;
}

/** Turns "Remember on this computer" on: the keyring keeps the slot's secret. */
async function remember(service: Service, path: string, store: Map<string, string>) {
  const { keyringSecret } = await service.addKeyringSlot(PASSPHRASE);
  store.set(path, keyringSecret);
}

describe("remember on this computer", () => {
  it("unlocks the business file after a restart with the keyring's secret, no passphrase typed", async () => {
    const { service, path } = await freshBusinessFile();
    const store = keyring();
    await saveCustomer(service, "Remembered Customer");

    await remember(service, path, store);
    expect(service.status().keyringSlot).toBe(true);
    await service.lock();

    const next = await restarted(path);
    expect(next.status()).toMatchObject({ locked: true, keyringSlot: true });
    await next.unlock({ keyringSecret: store.get(path)! });
    expect(await names(next)).toEqual(["Remembered Customer"]);
    await next.lock();
  });

  it("is off by default, and only the passphrase turns it on", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    expect(service.status().keyringSlot).toBe(false);
    const before = await readEnvelope(path);

    await expect(service.addKeyringSlot("not the passphrase")).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    await expect(service.addKeyringSlot(recoveryKey)).rejects.toMatchObject({ code: "WRONG_PASSPHRASE" });
    expect(await readEnvelope(path)).toEqual(before);
    expect(service.status().keyringSlot).toBe(false);
  });

  it("turning it off removes the slot: the kept secret no longer opens the file, the passphrase still does", async () => {
    const { service, path } = await freshBusinessFile();
    const store = keyring();
    await remember(service, path, store);

    await service.removeKeyringSlot();
    expect(service.status().keyringSlot).toBe(false);
    expect((await readEnvelope(path)).slots.keyring).toBeUndefined();
    await service.lock();

    const next = await restarted(path);
    await expect(next.unlock({ keyringSecret: store.get(path)! })).rejects.toMatchObject({
      code: "WRONG_KEYRING_SECRET",
      message: "The keyring no longer opens this business file.",
    });
    expect(next.status().locked).toBe(true);
    await next.unlock({ passphrase: PASSPHRASE });
    expect(next.status().locked).toBe(false);
    await next.lock();
  });

  it("falls back to the passphrase when the kept secret is missing, damaged or from an earlier turn-on", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    const store = keyring();
    await remember(service, path, store);
    const earlier = store.get(path)!;
    await remember(service, path, store); // turned on again: a new secret replaces the slot
    await service.lock();

    const next = await restarted(path);
    for (const keyringSecret of [earlier, "", "not base64 at all!", btoa("too short")]) {
      await expect(next.unlock({ keyringSecret })).rejects.toMatchObject({ code: "WRONG_KEYRING_SECRET" });
      expect(next.status().locked).toBe(true);
    }
    await next.unlock({ recoveryKey });
    await next.lock();
    await next.unlock({ passphrase: PASSPHRASE });
    await next.lock();
    await next.unlock({ keyringSecret: store.get(path)! });
    await next.lock();
  });

  it("keeps working when the passphrase changes or a new recovery key is issued", async () => {
    const { service, path } = await freshBusinessFile();
    const store = keyring();
    await remember(service, path, store);

    await service.changePassphrase({ passphrase: PASSPHRASE }, "a brand new passphrase");
    const { recoveryKey } = await service.reissueRecoveryKey("a brand new passphrase");
    await service.confirmRecoveryKey(recoveryKey);
    await service.lock();

    const next = await restarted(path);
    await next.unlock({ keyringSecret: store.get(path)! });
    expect(next.status().locked).toBe(false);
    await next.lock();
  });
});

describe("backups and the keyring slot", () => {
  it("never carry it: a restored backup opens only with the passphrase or the recovery key", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    const store = keyring();
    await saveCustomer(service, "Backed Up Customer");
    await remember(service, path, store);
    const slot = (await readEnvelope(path)).slots.keyring;
    await service.setBackupFolder(await tempFolder());

    const backup = await service.backUp();
    const bytes = await readFile(backup.path!);
    expect(Object.keys((await readBackup(backup.path!)).envelope.slots).sort()).toEqual(["passphrase", "recovery"]);
    expect(bytes.includes(slot.wrappedKey)).toBe(false);
    expect(bytes.includes(slot.salt)).toBe(false);

    for (const secret of [{ passphrase: PASSPHRASE }, { recoveryKey }]) {
      const restoredPath = join(await tempFolder(), "Restored.kleaf");
      await service.restore(backup.path!, secret, restoredPath);
      expect(service.status()).toMatchObject({ path: restoredPath, locked: false, keyringSlot: false });
      expect(await names(service)).toEqual(["Backed Up Customer"]);
      await service.lock();
      await expect(service.unlock({ keyringSecret: store.get(path)! })).rejects.toMatchObject({
        code: "WRONG_KEYRING_SECRET",
      });
      expect(service.status().locked).toBe(true);
    }
  });
});
