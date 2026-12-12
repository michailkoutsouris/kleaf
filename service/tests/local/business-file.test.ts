import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ARGON2_FLOOR, calibrateArgon2 } from "../../src/local/envelope";
import { FOLDER_LOOK_FILE } from "../../src/local/folder-look";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService, type LocalService } from "../../src/local/service";
import { fingerprint, freshBusinessFile, PASSPHRASE, SETUP, tempFolder } from "./helpers";

const list = (service: Pick<LocalService, "dispatch">) =>
  service.dispatch("customers.listCustomers", {}, "desktop") as Promise<Array<{ fullName: string }>>;

const saveCustomer = (service: Pick<LocalService, "dispatch">, fullName: string, extra: Record<string, unknown> = {}) =>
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

describe("a lock during an unlock", () => {
  it("wins: the business file stays locked once the unlock finishes deriving the key", async () => {
    const { service } = await freshBusinessFile();
    await service.lock();

    const unlocking = service.unlock({ passphrase: PASSPHRASE });
    await service.lock(); // File > Lock while the passphrase is still being checked
    await expect(unlocking).rejects.toMatchObject({ code: "LOCKED" });
    expect(service.status()).toMatchObject({ locked: true, connections: null });

    await service.unlock({ passphrase: PASSPHRASE });
    expect(service.status().locked).toBe(false);
  });
});

describe("while locked", () => {
  it("holds no open database and refuses every dispatch call, from the window and from an agent", async () => {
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
      for (const source of ["desktop", "mcp:Test agent"] as const) {
        await expect(service.dispatch(name, args, source)).rejects.toMatchObject({ code: "LOCKED", status: 423 });
      }
    }
  });
});

describe("at rest", () => {
  it("keeps a plaintext marker saved in a customer out of every file in the folder after lock", async () => {
    const { service, path } = await freshBusinessFile();
    const marker = `PLAINTEXT_MARKER_${crypto.randomUUID()}`;
    await saveCustomer(service, marker, { notes: marker, email: `${marker}@example.com` });
    await service.lock();

    const files = await readdir(path, { recursive: true });
    expect(files.sort()).toEqual([BUSINESS_FILE.database, BUSINESS_FILE.envelope, FOLDER_LOOK_FILE].filter(Boolean).sort());
    for (const name of files) {
      const bytes = await readFile(join(path, name));
      expect(bytes.includes(marker, 0, "utf8"), name).toBe(false);
      expect(bytes.includes(marker, 0, "utf16le"), name).toBe(false);
    }
  });
});

describe("passphrase slot cost", () => {
  it("calibrates Argon2id to about 0.75 s from how long the RFC 9106 floor takes here", () => {
    // Worked examples: memory doubles up to 256 MiB first, then iterations grow.
    expect(calibrateArgon2(100)).toEqual({ memoryKiB: 262_144, iterations: 5, parallelism: 4 });
    expect(calibrateArgon2(300)).toEqual({ memoryKiB: 131_072, iterations: 3, parallelism: 4 });
    expect(calibrateArgon2(10)).toEqual({ memoryKiB: 262_144, iterations: 56, parallelism: 4 });
    // A computer slower than the target keeps the floor.
    expect(calibrateArgon2(2_000)).toEqual(ARGON2_FLOOR);
  });

  it("is calibrated on this computer when none is pinned, never below the floor", async () => {
    const path = join(await tempFolder(), "Calibrated.kleaf");
    const service = createLocalService();
    await service.create(path, PASSPHRASE, SETUP);
    await service.lock();

    const envelope = JSON.parse(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));
    const slot = envelope.slots.passphrase;
    expect(slot.kdf).toBe("argon2id");
    expect(slot.memoryKiB).toBeGreaterThanOrEqual(ARGON2_FLOOR.memoryKiB);
    expect(slot.iterations).toBeGreaterThanOrEqual(ARGON2_FLOOR.iterations);
    expect(slot.parallelism).toBe(ARGON2_FLOOR.parallelism);
    await service.unlock({ passphrase: PASSPHRASE });
    expect(service.status().locked).toBe(false);
    await service.lock();
  });
});
