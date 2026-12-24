import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { openBackup, TEMP_FOLDER } from "../../src/local/backup";
import { openConnection } from "../../src/local/database";
import { ARGON2_FLOOR, parseEnvelope, unwrapWithPassphrase } from "../../src/local/envelope";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService } from "../../src/local/service";
import { fingerprint, freshBusinessFile, inspect, PASSPHRASE, SETUP, tempFolder, saveCustomer, readEnvelope } from "./helpers";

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

const listCustomers = (service: Service) =>
  service.dispatch("customers.listCustomers", {}, "desktop") as Promise<Array<{ publicId: string; fullName: string }>>;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Every row of every table, so a restore can be compared with its source. */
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
  db.run("INSERT INTO files (id, created_at, mime_type, data) VALUES ('ATT-1', 0, 'application/octet-stream', ?)", Buffer.from(bytes));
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
  const [row] = db.all("SELECT data FROM files WHERE id = 'ATT-1'");
  db.close();
  return sha256(row.data);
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

/** Whether `work` holds more than `limit` bytes of file contents at once: buffers a garbage collection leaves. */
async function holdsMoreThan(limit: number, work: () => Promise<unknown>) {
  setFlagsFromString("--expose-gc");
  const collect = runInNewContext("gc") as () => void;
  collect();
  const before = process.memoryUsage().arrayBuffers;
  const held = () => process.memoryUsage().arrayBuffers - before > limit;
  let more = false;
  const watch = setInterval(() => {
    if (more || !held()) return;
    collect();
    more = held();
  }, 1);
  try {
    await work();
  } finally {
    clearInterval(watch);
  }
  return more;
}

describe("a business file full of photos", () => {
  it("is backed up and restored a piece at a time, never whole in memory", async () => {
    const MB = 1024 * 1024;
    const { service, path } = await freshBusinessFile();
    const db = await inspect(path, { writable: true });
    const checksums: string[] = [];
    for (let i = 0; i < 16; i++) {
      const bytes = randomBytes(4 * MB);
      checksums.push(sha256(bytes));
      db.run("INSERT INTO files (id, created_at, mime_type, data) VALUES (?, 0, 'image/jpeg', ?)", `PHOTO-${String(i).padStart(2, "0")}`, bytes);
    }
    db.close();
    await service.setBackupFolder(await tempFolder());

    let backup!: Awaited<ReturnType<typeof service.backUp>>;
    expect(await holdsMoreThan(16 * MB, async () => (backup = await service.backUp()))).toBe(false);
    const restored = join(await tempFolder(), "Restored.kleaf");
    expect(await holdsMoreThan(16 * MB, () => service.restore(backup.path!, { passphrase: PASSPHRASE }, restored))).toBe(false);

    const copy = await inspect(restored);
    expect(copy.all("SELECT id FROM files ORDER BY id").map(({ id }) => sha256(copy.all("SELECT data FROM files WHERE id = ?", id)[0].data))).toEqual(checksums);
  });
});

describe("a backup file", () => {
  it("is one file with a format version, the passphrase and recovery slots, no device slot and a checksum", async () => {
    const { service, path } = await businessWithRecords();
    // A device slot in the envelope (macOS, Windows and Linux add one later) must stay on this computer.
    await service.lock();
    const envelope = await readEnvelope(path);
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

/** `work` once, when a restore has checked the backup and unwrapped its key, before it copies the database. */
function beforeTheCopy(work: () => Promise<unknown>) {
  fsHooks.rm = (path) => {
    if (!path.endsWith(".restoring")) return undefined;
    fsHooks.rm = null;
    return work().then(() => undefined);
  };
  onTestFinished(() => void (fsHooks.rm = null));
}

describe("a backup that changes while it is restored", () => {
  it("is restored whole when a lock prunes it meanwhile", async () => {
    const { service, path, ids, folder } = await businessWithRecords();
    const today = await service.lock();
    await service.unlock({ passphrase: PASSPHRASE });
    await saveCustomer(service, "Saved After The Backup");

    // The idle lock comes: its automatic backup replaces the day's, the one being restored.
    let atLock: Awaited<ReturnType<Service["lock"]>> = null;
    beforeTheCopy(async () => (atLock = await service.lock()));
    const restored = join(await tempFolder(), "Restored.kleaf");
    await service.restore(today!.path!, { passphrase: PASSPHRASE }, restored);

    expect(atLock).toMatchObject({ ok: true, automatic: true });
    expect(await readdir(folder)).toEqual([basename(atLock!.path!)]);
    expect(service.status()).toMatchObject({ path: restored, locked: false });
    expect((await listCustomers(service)).map((c) => c.publicId).sort()).toEqual([...ids].sort());
    await service.lock();
    expect((await dump(path)).customers).toHaveLength(3);
  });

  it("is refused when its bytes are no longer the checked ones, however few are left", async () => {
    const { service, path } = await businessWithRecords();
    const { path: backup } = await service.backUp();
    const bytes = await readFile(backup!);
    const oneByte = Buffer.from(bytes);
    oneByte[bytes.length - 5000]! ^= 0xff;
    const target = await tempFolder();
    for (const [name, left] of Object.entries({ "one byte": oneByte, half: bytes.subarray(0, bytes.length / 2), short: "short", empty: "" })) {
      await writeFile(backup!, bytes);
      beforeTheCopy(() => writeFile(backup!, left));
      await expect(service.restore(backup!, { passphrase: PASSPHRASE }, join(target, "Restored.kleaf")), name).rejects.toMatchObject({ code: "BACKUP_DAMAGED" });
      expect(fsHooks.rm, name).toBeNull(); // the backup did change
      expect(await readdir(target), name).toEqual([]);
      expect(service.status(), name).toMatchObject({ path, locked: false });
    }
  });
});

describe("a backup whose drive goes while it is copied", () => {
  it("is refused as one that can't be read", async () => {
    const { service } = await businessWithRecords();
    const backup = await openBackup((await service.backUp()).path!);
    await backup.close(); // every read fails from here on
    await expect(backup.copyDatabase(join(await tempFolder(), "copy.db"))).rejects.toMatchObject({ code: "BACKUP_NOT_FOUND" });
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
    const { service, path } = await businessWithRecords();
    const backup = await service.backUp();
    const bytes = await readFile(backup.path!);
    const { headerEnd } = layout(bytes);
    const crafted = await tempFolder();
    const target = await tempFolder();
    // A sound database under the business file's own key, with no business file in it.
    const blank = join(crafted, "blank.db");
    const { raw } = openConnection(blank, await unwrapWithPassphrase(parseEnvelope(JSON.stringify(await readEnvelope(path))), PASSPHRASE));
    raw.exec("CREATE TABLE things (id text)");
    raw.close();

    const cases = [
      {
        name: "no business file",
        bytes: craft(Buffer.concat([bytes.subarray(0, headerEnd), await readFile(blank), Buffer.alloc(32)]), () => undefined),
        error: { code: "BACKUP_DAMAGED" },
      },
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
    other.run("INSERT INTO files (id, created_at, mime_type, data) VALUES ('ATT-UNCOMMITTED', 0, 'application/octet-stream', x'00')");
    const duringWrite = await service.backUp();
    other.run("COMMIT");
    other.close();

    // Saves running through the service while the backup is taken.
    const saves = Array.from({ length: 20 }, (_, i) => saveCustomer(service, `Concurrent ${i}`));
    const duringSaves = await service.backUp();
    await Promise.all(saves);

    const first = await restoreInto(duringWrite.path!);
    expect(first.all("SELECT id FROM files ORDER BY id")).toEqual([{ id: "ATT-1" }]);
    first.close();

    await service.open(path);
    await service.unlock({ recoveryKey });
    const second = await restoreInto(duringSaves.path!);
    const customers = second.all("SELECT public_id FROM customers");
    expect(customers.length).toBeGreaterThanOrEqual(2);
    expect(customers.length).toBeLessThanOrEqual(22);
    for (const { public_id } of customers) {
      expect(second.all("SELECT 1 FROM activity_log WHERE entity_id = ? AND action = 'create'", public_id)).toHaveLength(1);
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

/** The folders this process's backups keep their copy of the database in. */
const copies = async () => (await readdir(TEMP_FOLDER)).filter((name) => name.startsWith(`kleaf-backup-${process.pid}-`));

describe("backups asked for at once", () => {
  it("are written one after another, each whole under its own name", async () => {
    const at = new Date(2026, 10, 2, 10, 0, 0);
    const { service, path } = await freshBusinessFile({ now: () => at });
    const db = await inspect(path, { writable: true });
    db.run("INSERT INTO files (id, created_at, mime_type, data) VALUES ('ATT-1', 0, 'image/jpeg', ?)", randomBytes(4 << 20));
    db.close();
    const folder = await tempFolder();
    await service.setBackupFolder(folder);

    await Promise.all([service.backUp(), service.backUp(), service.backUp()]);
    const name = "Test business 2026-11-02 100000";
    expect((await readdir(folder)).sort()).toEqual([`${name} (2).kleaf-backup`, `${name} (3).kleaf-backup`, `${name}.kleaf-backup`]);
    for (const backup of await readdir(folder)) await (await openBackup(join(folder, backup))).close(); // each passes its checksum
  });
});

describe("a backup under way when the business file is locked", () => {
  it("is finished first, whoever locks, and leaves nothing behind", async () => {
    const { service, folder } = await businessWithRecords();
    await service.lock(); // the day's automatic backup: the next lock owes none
    await service.unlock({ passphrase: PASSPHRASE });
    const [automatic] = await readdir(folder);

    const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    let release!: () => void;
    const reachedRename = new Promise<void>((reached) => {
      fsHooks.rename = async (from, to) => {
        if (!to.endsWith(".kleaf-backup")) return actual.rename(from, to);
        reached();
        await new Promise<void>((resolve) => (release = resolve));
        return actual.rename(from, to);
      };
    });
    onTestFinished(() => void (fsHooks.rename = null));
    const backup = service.backUp();
    await reachedRename;
    expect(await copies()).toHaveLength(1);

    // The idle lock, then quitting, which ends the process once its own lock has settled.
    const settled: string[] = [];
    const locks = ["idle", "quit"].map((who) => service.lock().then(() => settled.push(who)));
    expect(service.status().locked).toBe(true); // the records are closed off at once
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(settled).toEqual([]);
    release();
    await Promise.all(locks);
    expect((await readdir(folder)).sort()).toEqual([automatic, basename((await backup).path!)].sort());
    expect(await copies()).toEqual([]);
  });
});

describe("a backup cut short by a crash", () => {
  it("leaves a copy that the next backup removes, and only that", async () => {
    const { service } = await businessWithRecords();
    const { pid: ended } = spawnSync(process.execPath, ["-e", ""]);
    const old = `kleaf-backup-${ended}-aB3dE6`;
    // Another kleaf still at its backup, and a folder a person made.
    const others = [`kleaf-backup-${process.ppid}-aB3dE6`, `kleaf-backup-${ended}`];
    for (const name of [old, ...others]) {
      await mkdir(join(TEMP_FOLDER, name));
      onTestFinished(() => rm(join(TEMP_FOLDER, name), { recursive: true, force: true }));
      await writeFile(join(TEMP_FOLDER, name, "snapshot.db"), "a copy");
    }
    await service.backUp();
    expect((await readdir(TEMP_FOLDER)).filter((name) => [old, ...others].includes(name)).sort()).toEqual([...others].sort());
  });
});

describe("automatic backups", () => {
  it("are written on close at most once a day, and only the 14 newest are kept, touching nothing else", async () => {
    let today = new Date(2026, 10, 1, 9, 0, 0);
    const path = join(await tempFolder(), "Daily.kleaf");
    const service = createLocalService({ argon2: ARGON2_FLOOR, now: () => today });
    const { recoveryKey } = await service.create(path, PASSPHRASE, SETUP);
    onTestFinished(async () => void (await service.lock()));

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
    onTestFinished(async () => void (await service.lock()));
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
    onTestFinished(async () => void (await service.lock()));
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
    db.run("INSERT INTO files (id, created_at, mime_type, data) VALUES ('ATT-2', 0, 'text/plain', ?)", Buffer.from(`attachment ${marker}`));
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
