import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createLocalService } from "../../src/local/service";
import { fingerprint, freshBusinessFile, PASSPHRASE } from "./helpers";

const list = (service: { dispatch: Function }) =>
  service.dispatch("customers.listCustomers", {}, "desktop") as Promise<Array<{ fullName: string }>>;

const saveCustomer = (service: { dispatch: Function }, fullName: string, extra: Record<string, unknown> = {}) =>
  service.dispatch(
    "customers.upsertCustomer",
    { fullName, country: "GR", clientMutationId: crypto.randomUUID(), ...extra },
    "desktop",
  ) as Promise<{ publicId: string; version: number }>;

describe("business file lifecycle", () => {
  it("creates a business file, locks it and unlocks it with the passphrase", async () => {
    const { service } = await freshBusinessFile();
    expect(service.status().locked).toBe(false);
    expect(await list(service)).toEqual([]);

    await service.lock();
    expect(service.status().locked).toBe(true);

    await service.unlock({ passphrase: PASSPHRASE });
    expect(service.status().locked).toBe(false);
    expect(await list(service)).toEqual([]);
  });

  it("unlocks with the recovery key", async () => {
    const { service, recoveryKey } = await freshBusinessFile();
    await saveCustomer(service, "Eleni Papadopoulou");
    await service.lock();

    await service.unlock({ recoveryKey });
    expect((await list(service)).map((c) => c.fullName)).toEqual(["Eleni Papadopoulou"]);
  });

  it("reopens the business file in a new service, as after a restart", async () => {
    const { service, path } = await freshBusinessFile();
    await saveCustomer(service, "Nikos Georgiou");
    await service.lock();

    const restarted = createLocalService({ argon2: ARGON2_FLOOR });
    await restarted.open(path);
    expect(restarted.status()).toMatchObject({ path, locked: true });
    await restarted.unlock({ passphrase: PASSPHRASE });
    expect((await list(restarted)).map((c) => c.fullName)).toEqual(["Nikos Georgiou"]);
    await restarted.lock();
  });

  it("refuses a wrong passphrase with its own error and leaves the file unchanged and openable", async () => {
    const { service, path } = await freshBusinessFile();
    await saveCustomer(service, "Maria Ioannou");
    await service.lock();
    const before = await fingerprint(path);

    await expect(service.unlock({ passphrase: "not the passphrase" })).rejects.toMatchObject({
      code: "WRONG_PASSPHRASE",
    });
    expect(service.status().locked).toBe(true);
    expect(await fingerprint(path)).toEqual(before);

    await service.unlock({ passphrase: PASSPHRASE });
    expect((await list(service)).map((c) => c.fullName)).toEqual(["Maria Ioannou"]);
  });

  it("refuses a recovery key that does not belong to the file or is mistyped", async () => {
    const { service, recoveryKey } = await freshBusinessFile();
    const other = await freshBusinessFile();
    await service.lock();

    await expect(service.unlock({ recoveryKey: other.recoveryKey })).rejects.toMatchObject({
      code: "WRONG_RECOVERY_KEY",
      message: expect.stringContaining("does not open"),
    });
    const mistyped = (recoveryKey[0] === "A" ? "B" : "A") + recoveryKey.slice(1);
    await expect(service.unlock({ recoveryKey: mistyped })).rejects.toMatchObject({
      code: "WRONG_RECOVERY_KEY",
      message: expect.stringContaining("typing mistakes"),
    });
    // Spaces, dashes and lower case are what people type from a printout.
    await service.unlock({ recoveryKey: recoveryKey.toLowerCase().replace(/-/g, " ") });
    expect(service.status().locked).toBe(false);
  });
});

describe("database connections", () => {
  it("run with WAL, full sync, memory-only temp storage, foreign keys and the SQLCipher v4 format", async () => {
    const { service } = await freshBusinessFile();
    const { writer, reader } = service.status().connections!;

    for (const connection of [writer, reader]) {
      expect(connection).toMatchObject({
        journalMode: "wal",
        synchronous: 2, // FULL
        tempStore: 2, // MEMORY
        foreignKeys: 1,
        cipher: "sqlcipher",
        legacy: "4", // SQLCipher v4: 4096-byte pages, HMAC-SHA512, PBKDF2-HMAC-SHA512
        pageSize: "4096",
        hmacAlgorithm: "2",
        kdfAlgorithm: "2",
      });
      const [major, minor, patch] = connection.sqlite3mcVersion
        .replace("SQLite3 Multiple Ciphers ", "")
        .split(".")
        .map(Number);
      expect(major * 10_000 + minor * 100 + patch).toBeGreaterThanOrEqual(2_07_01);
    }
    expect(writer.queryOnly).toBe(0);
    expect(reader.queryOnly).toBe(1);
  });
});

describe("while locked", () => {
  it("holds no open database and refuses every dispatch call", async () => {
    const { service, path } = await freshBusinessFile();
    await saveCustomer(service, "Kostas Dimitriou");
    await service.lock();

    expect(service.status()).toMatchObject({ locked: true, connections: null });
    // SQLite removes the WAL files when the last connection closes.
    expect(existsSync(join(path, "business.db-wal"))).toBe(false);
    expect(existsSync(join(path, "business.db-shm"))).toBe(false);
    for (const [name, args] of [
      ["customers.listCustomers", {}],
      ["customers.upsertCustomer", { fullName: "X", country: "GR", clientMutationId: "c1" }],
      ["no.suchRpc", {}],
    ] as const) {
      await expect(service.dispatch(name, args, "desktop")).rejects.toMatchObject({ code: "LOCKED", status: 423 });
    }
  });
});
