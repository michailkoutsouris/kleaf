import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService } from "../../src/local/service";
import { fingerprint, freshBusinessFile, inspect, PASSPHRASE, SETUP, tempFolder } from "./helpers";

// The file system is the boundary an interrupted backup is simulated at:
// `rename` can be held back or made to fail, `rm` made to fail; by default they are the real ones.
const fsHooks = vi.hoisted(() => ({
  rename: null as null | ((from: string, to: string) => Promise<void>),
  rm: null as null | ((path: string) => Promise<void> | undefined),
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rename: (from: string, to: string) => (fsHooks.rename ?? actual.rename)(from, to),
    rm: (path: string, options?: Parameters<typeof actual.rm>[1]) => fsHooks.rm?.(path) ?? actual.rm(path, options),
  };
});

type Service = Awaited<ReturnType<typeof freshBusinessFile>>["service"];

const saveCustomer = (service: Service, fullName: string, extra: Record<string, unknown> = {}) =>
  service.dispatch(
    "customers.upsertCustomer",
    { fullName, country: "GR", clientMutationId: crypto.randomUUID(), ...extra },
    "desktop",
  ) as Promise<{ publicId: string; version: number }>;

const listCustomers = (service: Service) =>
  service.dispatch("customers.listCustomers", {}, "desktop") as Promise<Array<{ publicId: string; fullName: string }>>;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/**
 * Every row of every table, so a restore can be compared with its source.
 * shortcut: attachments are not stored in the business file yet (#10), so
 * tests add their own BLOB table; the real attachments table is then covered
 * by this same dump.
 */
async function dump(path: string) {
  const db = await inspect(path);
  const tables = db.all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((t) => t.name);
  const rows = Object.fromEntries(tables.map((name) => [name, db.all(`SELECT * FROM "${name}" ORDER BY rowid`)]));
  db.close();
  return rows;
}

/** A business file with two customers and a 1 MiB attachment row, and its backup folder. */
async function businessWithRecords() {
  const business = await freshBusinessFile();
  const ids = [
    (await saveCustomer(business.service, "Eleni Papadopoulou")).publicId,
    (await saveCustomer(business.service, "Nikos Georgiou")).publicId,
  ];
  const bytes = new Uint8Array(1 << 20);
  for (let i = 0; i < bytes.length; i += 65_536) crypto.getRandomValues(bytes.subarray(i, i + 65_536));
  const db = await inspect(business.path, { writable: true });
  db.run("CREATE TABLE test_attachments (id TEXT PRIMARY KEY, bytes BLOB NOT NULL)");
  db.run("INSERT INTO test_attachments VALUES ('ATT-1', ?)", Buffer.from(bytes));
  db.close();
  const folder = await tempFolder();
  await business.service.setBackupFolder(folder);
  return { ...business, ids, attachmentChecksum: sha256(bytes), folder };
}

/**
 * The backup file's documented layout: 13-byte magic, uint32 format version,
 * uint32 header length, JSON header, encrypted snapshot, SHA-256 of the rest.
 */
function layout(bytes: Buffer) {
  const headerEnd = 21 + bytes.readUInt32BE(17);
  return {
    magic: bytes.subarray(0, 13).toString("latin1"),
    version: bytes.readUInt32BE(13),
    header: JSON.parse(bytes.subarray(21, headerEnd).toString("utf8")),
    snapshot: bytes.subarray(headerEnd, bytes.length - 32),
    checksum: bytes.subarray(bytes.length - 32).toString("hex"),
    headerEnd,
  };
}

async function attachmentChecksum(path: string) {
  const db = await inspect(path);
  const [row] = db.all("SELECT bytes FROM test_attachments WHERE id = 'ATT-1'");
  db.close();
  return sha256(row.bytes);
}

describe("backup and restore", () => {
  it("restores a backup into a new business file with the passphrase and with the recovery key", async () => {
    const { service, path, recoveryKey, ids, attachmentChecksum: checksum } = await businessWithRecords();
    const backup = await service.backUp();
    expect(backup).toMatchObject({ ok: true, automatic: false });
    const source = await dump(path);

    const target = await tempFolder();
    for (const [name, secret] of [
      ["With passphrase.kleaf", { passphrase: PASSPHRASE }],
      ["With recovery key.kleaf", { recoveryKey }],
    ] as const) {
      const restored = join(target, name);
      await service.restore(backup.path!, secret, restored);

      expect(service.status()).toMatchObject({ path: restored, locked: false });
      expect((await listCustomers(service)).map((c) => c.publicId).sort()).toEqual([...ids].sort());
      await service.lock();
      expect(await attachmentChecksum(restored)).toBe(checksum);
      expect(await dump(restored)).toEqual(source);
    }
  });
});

describe("a backup file", () => {
  it("is one file with a format version, the passphrase and recovery slots, no device slot and a checksum", async () => {
    const { service, path, folder } = await businessWithRecords();
    // A device slot in the envelope (macOS, Windows and Linux add one later) must stay on this computer.
    await service.lock();
    const envelope = JSON.parse(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));
    envelope.slots.device = { kdf: "device", salt: "DEVICE-SLOT-SALT", iv: "x", wrappedKey: "DEVICE-SLOT-KEY" };
    await writeFile(join(path, BUSINESS_FILE.envelope), JSON.stringify(envelope));
    await service.open(path);
    await service.unlock({ passphrase: PASSPHRASE });

    const backup = await service.backUp();
    const bytes = await readFile(backup.path!);
    const file = layout(bytes);
    expect(file.magic).toBe("KLEAF-BACKUP\n");
    expect(file.version).toBe(1);
    expect(Object.keys(file.header.envelope.slots).sort()).toEqual(["passphrase", "recovery"]);
    expect(file.header.envelope.slots.passphrase).toEqual(envelope.slots.passphrase);
    expect(file.header.envelope.slots.recovery).toEqual(envelope.slots.recovery);
    expect(bytes.includes("DEVICE-SLOT")).toBe(false);
    expect(file.checksum).toBe(sha256(bytes.subarray(0, bytes.length - 32)));
  });

  it("opens only with the passphrase or the recovery key", async () => {
    const { service } = await businessWithRecords();
    const backup = await service.backUp();
    const other = await freshBusinessFile();
    const target = await tempFolder();

    await expect(service.restore(backup.path!, { passphrase: "not the passphrase" }, join(target, "A.kleaf"))).rejects.toMatchObject({
      code: "WRONG_PASSPHRASE",
    });
    await expect(service.restore(backup.path!, { recoveryKey: other.recoveryKey }, join(target, "B.kleaf"))).rejects.toMatchObject({
      code: "WRONG_RECOVERY_KEY",
    });
    expect(await readdir(target)).toEqual([]);

    // The snapshot inside is no SQLite database without the data key, which the backup does not hold.
    const snapshotFile = join(target, "snapshot.db");
    await writeFile(snapshotFile, layout(await readFile(backup.path!)).snapshot);
    const plain = new Database(snapshotFile);
    expect(() => plain.prepare("SELECT count(*) FROM sqlite_master").get()).toThrow(/not a database/);
    plain.close();
  });
});

describe("restore refuses a bad backup", () => {
  /** A copy of `bytes` with `change` applied, its checksum recomputed unless `keepChecksum`. */
  function craft(bytes: Buffer, change: (copy: Buffer) => void, { keepChecksum = false } = {}) {
    const copy = Buffer.from(bytes);
    change(copy);
    if (!keepChecksum) {
      createHash("sha256").update(copy.subarray(0, copy.length - 32)).digest().copy(copy, copy.length - 32);
    }
    return copy;
  }

  it("with a clear error and without creating anything, for unknown versions, bad checksums and failed integrity checks", async () => {
    const { service, path, folder } = await businessWithRecords();
    const backup = await service.backUp();
    const bytes = await readFile(backup.path!);
    const { headerEnd } = layout(bytes);
    const crafted = await tempFolder();
    const target = await tempFolder();

    const cases = [
      {
        name: "newer format",
        bytes: craft(bytes, (b) => b.writeUInt32BE(2, 13)),
        error: { code: "BACKUP_VERSION_UNSUPPORTED", message: expect.stringMatching(/format this version of kleaf can't read/) },
      },
      {
        name: "unknown format",
        bytes: craft(bytes, (b) => b.writeUInt32BE(0, 13)),
        error: { code: "BACKUP_VERSION_UNSUPPORTED" },
      },
      {
        name: "bad checksum",
        bytes: craft(bytes, (b) => (b[headerEnd + 5000] ^= 0xff), { keepChecksum: true }),
        error: { code: "BACKUP_DAMAGED", message: expect.stringMatching(/damaged/) },
      },
      {
        name: "truncated",
        bytes: bytes.subarray(0, bytes.length - 4096),
        error: { code: "BACKUP_DAMAGED" },
      },
      {
        // The checksum matches, but a database page inside was changed: only the integrity check sees it.
        name: "failed integrity check",
        bytes: craft(bytes, (b) => (b[headerEnd + 4096 * 40 + 100] ^= 0xff)),
        error: { code: "BACKUP_DAMAGED", message: expect.stringMatching(/damaged/) },
      },
      {
        name: "not a backup",
        bytes: Buffer.from("Name,Email\r\nEleni,eleni@example.com\r\n"),
        error: { code: "NOT_A_BACKUP", message: "This file is not a kleaf backup." },
      },
    ];
    for (const { name, bytes: content, error } of cases) {
      const file = join(crafted, `${name}.kleaf-backup`);
      await writeFile(file, content);
      await expect(service.restore(file, { passphrase: PASSPHRASE }, join(target, `${name}.kleaf`)), name).rejects.toMatchObject(error);
      expect(await readdir(target), name).toEqual([]);
      expect(service.status(), name).toMatchObject({ path, locked: false });
    }
  });
});

describe("restore never touches the open business file", () => {
  it("writes a new business file where the person picks, refuses an existing one and leaves the open one as it was", async () => {
    const { service, path, folder } = await businessWithRecords();
    const backup = await service.backUp();
    const after = await saveCustomer(service, "Saved After The Backup");
    await service.lock();
    await service.open(path);
    const before = await fingerprint(path);

    // Into the open business file itself, or any folder with something in it: refused.
    await expect(service.restore(backup.path!, { passphrase: PASSPHRASE }, path)).rejects.toMatchObject({
      code: "BUSINESS_FILE_EXISTS",
    });
    await expect(service.restore(backup.path!, { passphrase: PASSPHRASE }, folder)).rejects.toMatchObject({
      code: "BUSINESS_FILE_EXISTS",
    });
    expect(service.status()).toMatchObject({ path, locked: true });

    // Into an empty folder the person picked: a new business file, opened in its place.
    const restored = await tempFolder();
    await service.restore(backup.path!, { passphrase: PASSPHRASE }, restored);
    expect(service.status()).toMatchObject({ path: restored, locked: false });
    expect((await listCustomers(service)).map((c) => c.fullName)).not.toContain("Saved After The Backup");
    await service.lock();
    expect(await fingerprint(path)).toEqual(before);

    await service.open(path);
    await service.unlock({ passphrase: PASSPHRASE });
    expect((await listCustomers(service)).map((c) => c.publicId)).toContain(after.publicId);
  });

  it("closes the open business file as closing does, and returns how its automatic backup went", async () => {
    const { service, folder } = await businessWithRecords();
    const backup = await service.backUp();
    const copy = join(await tempFolder(), "Copied.kleaf-backup");
    await copyFile(backup.path!, copy);
    await rm(folder, { recursive: true }); // the backup drive is gone

    const restored = join(await tempFolder(), "Restored.kleaf");
    expect(await service.restore(copy, { passphrase: PASSPHRASE }, restored)).toMatchObject({
      ok: false,
      automatic: true,
      message: expect.stringMatching(/can't be found/),
    });
    expect(service.status()).toMatchObject({ path: restored, locked: false });
  });
});

describe("a backup taken while the app is writing", () => {
  it("holds only committed changes, and each change whole", async () => {
    const { service, path, recoveryKey } = await businessWithRecords();
    const restoreInto = async (backupPath: string) => {
      const restored = join(await tempFolder(), "Restored.kleaf");
      await service.restore(backupPath, { recoveryKey }, restored);
      await service.lock();
      const db = await inspect(restored);
      return db;
    };

    // A write transaction still open on another connection stays out of the backup.
    const other = await inspect(path, { writable: true });
    other.run("BEGIN IMMEDIATE");
    other.run("INSERT INTO test_attachments VALUES ('ATT-UNCOMMITTED', x'00')");
    const duringWrite = await service.backUp();
    other.run("COMMIT");
    other.close();

    // Saves running through the service while the backup is taken.
    const saves = Array.from({ length: 20 }, (_, i) => saveCustomer(service, `Concurrent ${i}`));
    const duringSaves = await service.backUp();
    await Promise.all(saves);

    const first = await restoreInto(duringWrite.path!);
    expect(first.all("SELECT id FROM test_attachments ORDER BY id")).toEqual([{ id: "ATT-1" }]);
    first.close();

    await service.open(path);
    await service.unlock({ recoveryKey });
    const second = await restoreInto(duringSaves.path!);
    const customers = second.all("SELECT public_id FROM customers");
    expect(customers.length).toBeGreaterThanOrEqual(2);
    expect(customers.length).toBeLessThanOrEqual(22);
    for (const { public_id } of customers) {
      expect(second.all("SELECT 1 FROM activity_log WHERE entity_public_id = ? AND action = 'create'", public_id)).toHaveLength(1);
    }
    expect(second.all("SELECT count(*) AS n FROM mutation_receipts")).toEqual([{ n: customers.length }]);
  });
});

describe("an interrupted backup", () => {
  it("never leaves a partial file under the final name, and says it failed", async () => {
    const { service, folder } = await businessWithRecords();
    let release!: () => void;
    let renamed!: (paths: { from: string; to: string }) => void;
    const reachedRename = new Promise<{ from: string; to: string }>((resolve) => (renamed = resolve));
    const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    fsHooks.rename = async (from, to) => {
      renamed({ from, to });
      await new Promise<void>((resolve) => (release = resolve));
      return actual.rename(from, to);
    };

    // Stopped just before the rename: the whole file is written, but only under a temporary name.
    const running = service.backUp();
    const { from, to } = await reachedRename;
    expect(await readdir(folder)).toEqual([from.slice(folder.length + 1)]);
    expect(from.endsWith(".partial")).toBe(true);
    expect(to.endsWith(".kleaf-backup")).toBe(true);
    release();
    fsHooks.rename = null;
    expect((await running).path).toBe(to);
    expect(await readdir(folder)).toEqual([to.slice(folder.length + 1)]);

    // Failing at that point (a drive unplugged) leaves nothing behind.
    fsHooks.rename = async () => {
      throw Object.assign(new Error("EIO: i/o error, rename"), { code: "EIO" });
    };
    await expect(service.backUp()).rejects.toMatchObject({ code: "BACKUP_FAILED", message: expect.stringMatching(/could not be written/) });
    fsHooks.rename = null;
    expect(await readdir(folder)).toEqual([to.slice(folder.length + 1)]);
    expect(service.status().backup?.last).toMatchObject({ ok: false, automatic: false });
  });
});

describe("automatic backups", () => {
  it("are written on close at most once a day, and only the 14 newest are kept, touching nothing else", async () => {
    let today = new Date(2026, 10, 1, 9, 0, 0);
    const path = join(await tempFolder(), "Daily.kleaf");
    const service = createLocalService({ argon2: ARGON2_FLOOR, now: () => today });
    const { recoveryKey } = await service.create(path, PASSPHRASE, SETUP);
    onTestFinished(() => service.lock());

    // Without a backup folder, closing writes nothing.
    expect(await service.lock()).toBeNull();
    await service.unlock({ recoveryKey });

    const folder = await tempFolder();
    const others = ["Other business 2026-10-01 090000 automatic.kleaf-backup", "notes.txt"];
    for (const name of others) await writeFile(join(folder, name), "not ours");
    await service.setBackupFolder(folder);
    const manual = await service.backUp();

    expect(await service.lock()).toMatchObject({ ok: true, automatic: true });
    await service.unlock({ recoveryKey });
    today = new Date(2026, 10, 1, 23, 59, 0);
    expect(await service.lock()).toBeNull(); // one already written today

    for (let day = 2; day <= 16; day++) {
      today = new Date(2026, 10, day, 18, 30, 0);
      await service.unlock({ recoveryKey });
      expect(await service.lock(), `day ${day}`).toMatchObject({ ok: true, automatic: true });
    }

    const files = await readdir(folder);
    const automatic = files.filter((name) => name.startsWith("Daily ") && name.includes("automatic")).sort();
    expect(automatic).toHaveLength(14);
    expect(automatic[0]).toBe("Daily 2026-11-03 183000 automatic.kleaf-backup");
    expect(automatic.at(-1)).toBe("Daily 2026-11-16 183000 automatic.kleaf-backup");
    expect(files).toEqual(expect.arrayContaining([...others, basename(manual.path!)]));
    expect(files).toHaveLength(14 + others.length + 1);
  });

  it("keep pruning past an old backup that can't be removed, and retry it on the next backup", async () => {
    let today = new Date(2026, 10, 1, 18, 30, 0);
    const path = join(await tempFolder(), "Stuck.kleaf");
    const service = createLocalService({ argon2: ARGON2_FLOOR, now: () => today });
    const { recoveryKey } = await service.create(path, PASSPHRASE, SETUP);
    onTestFinished(() => service.lock());
    const folder = await tempFolder();
    await service.setBackupFolder(folder);
    const automatic = async () => (await readdir(folder)).filter((name) => name.includes("automatic")).sort();
    const first = "Stuck 2026-11-01 183000 automatic.kleaf-backup";
    // The oldest backup is held open by another program (EPERM on Windows).
    fsHooks.rm = (target) => (basename(target) === first ? Promise.reject(new Error("EPERM")) : undefined);
    onTestFinished(() => void (fsHooks.rm = null));

    expect(await service.lock()).toMatchObject({ ok: true, automatic: true });
    for (let day = 2; day <= 17; day++) {
      today = new Date(2026, 10, day, 18, 30, 0);
      await service.unlock({ recoveryKey });
      expect(await service.lock(), `day ${day}`).toMatchObject({ ok: true, automatic: true });
    }
    // The stuck one stays, but the newer excess ones (days 2 and 3) are still pruned.
    const kept = await automatic();
    expect(kept).toHaveLength(15);
    expect(kept.slice(0, 2)).toEqual([first, "Stuck 2026-11-04 183000 automatic.kleaf-backup"]);

    // Once it can be removed, the next backup removes it.
    fsHooks.rm = null;
    today = new Date(2026, 10, 18, 18, 30, 0);
    await service.unlock({ recoveryKey });
    await service.lock();
    const after = await automatic();
    expect(after).toHaveLength(14);
    expect(after[0]).toBe("Stuck 2026-11-05 183000 automatic.kleaf-backup");
  });

  it("hold what was entered after the day's first lock: a later lock with changes replaces the day's backup (SPE-1)", async () => {
    let today = new Date(2026, 10, 2, 10, 0, 0);
    const path = join(await tempFolder(), "Workday.kleaf");
    const service = createLocalService({ argon2: ARGON2_FLOOR, now: () => today });
    const { recoveryKey } = await service.create(path, PASSPHRASE, SETUP);
    onTestFinished(() => service.lock());
    const folder = await tempFolder();
    await service.setBackupFolder(folder);
    const automatic = async () => (await readdir(folder)).filter((name) => name.includes("automatic"));

    // The idle lock at 10:00 writes the day's backup.
    const morning = await service.lock();
    expect(morning).toMatchObject({ ok: true, automatic: true });

    // Work after it, then the app closes at 18:00: the day's backup now holds that work, and is still the only one.
    await service.unlock({ recoveryKey });
    const afternoon = await saveCustomer(service, "Entered In The Afternoon");
    today = new Date(2026, 10, 2, 18, 0, 0);
    const evening = await service.lock();
    expect(evening).toMatchObject({ ok: true, automatic: true });
    expect(await automatic()).toEqual([basename(evening!.path!)]);
    const restored = join(await tempFolder(), "Restored.kleaf");
    await service.restore(evening!.path!, { recoveryKey }, restored);
    expect((await listCustomers(service)).map((c) => c.publicId)).toEqual([afternoon.publicId]);
    await service.open(path);

    // A lock with nothing new since writes nothing, and tells nothing.
    await service.unlock({ recoveryKey });
    today = new Date(2026, 10, 2, 19, 0, 0);
    expect(await service.lock()).toBeNull();
    expect(await automatic()).toEqual([basename(evening!.path!)]);
  });

  it("show in the status when they fail, and the next close tries again", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    const folder = join(await tempFolder(), "External drive");
    await mkdir(folder);
    await service.setBackupFolder(folder);
    expect(service.status().backup).toEqual({ folder, last: null });
    await rm(folder, { recursive: true });

    // The drive is gone when the app closes.
    expect(await service.lock()).toMatchObject({ ok: false, automatic: true, message: expect.stringMatching(/can't be found/) });
    await service.unlock({ recoveryKey });
    expect(service.status().backup?.last).toMatchObject({ ok: false, automatic: true });

    await mkdir(folder);
    const written = await service.lock();
    expect(written).toMatchObject({ ok: true, automatic: true });
    await service.unlock({ recoveryKey });
    expect(service.status().backup).toEqual({ folder, last: written });

    // The folder and the last attempt survive a restart.
    await service.lock();
    const restarted = createLocalService({ argon2: ARGON2_FLOOR });
    await restarted.open(path);
    expect(restarted.status().backup).toEqual({ folder, last: written });
  });
});

describe("at rest", () => {
  it("keeps a plaintext marker in the records and an attachment out of the backup file", async () => {
    const { service, path, folder } = await businessWithRecords();
    const marker = `PLAINTEXT_MARKER_${crypto.randomUUID()}`;
    await saveCustomer(service, marker, { notes: marker, email: `${marker}@example.com` });
    const db = await inspect(path, { writable: true });
    db.run("INSERT INTO test_attachments VALUES ('ATT-2', ?)", Buffer.from(`attachment ${marker}`));
    db.close();

    const backup = await service.backUp();
    expect(await readdir(folder)).toEqual([basename(backup.path!)]);
    const bytes = await readFile(backup.path!);
    expect(bytes.includes(marker, 0, "utf8")).toBe(false);
    expect(bytes.includes(marker, 0, "utf16le")).toBe(false);
  });
});

describe("damaged backup settings", () => {
  it("refuse to open the business file instead of forgetting the backup folder", async () => {
    const { service, path } = await businessWithRecords();
    await service.lock();
    await writeFile(join(path, BUSINESS_FILE.backups), '{"folder": ');
    await expect(service.open(path)).rejects.toMatchObject({ code: "BACKUP_SETTINGS_DAMAGED" });

    // Only a file that is not there reads as no backup settings.
    await rm(join(path, BUSINESS_FILE.backups));
    await expect(service.open(path)).resolves.toBeUndefined();
  });
});
