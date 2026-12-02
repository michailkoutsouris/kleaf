// Seam 1: upgrading business files written by older versions of LM Korvin
// (spec stories 19, 141 and 142). An older version is its migration chain: the
// first migrations of worker/drizzle-local, which only ever grows at the end.
import { createHash } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { handleApiRequest } from "../../src/local/http-adapter";
import { BUSINESS_FILE, createLocalService, type LocalService } from "../../src/local/service";
import { fingerprint, inspect, PASSPHRASE, tempFolder } from "./helpers";

// The file system is where a backup is held back mid-write: `rename` can wait; by default it is the real one.
const fsHooks = vi.hoisted(() => ({ rename: null as null | ((from: string, to: string) => Promise<void>) }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, rename: (from: string, to: string) => (fsHooks.rename ?? actual.rename)(from, to) };
});

// A version whose chain predates the settings table made no settings row and read no business time zone.
vi.mock("../../src/routes/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/routes/settings")>();
  const { hasTable } = await import("../../src/local/deleteGuard");
  return {
    ...actual,
    createSettings: async (db: Parameters<typeof actual.createSettings>[0], organizationId: string) => {
      if (hasTable(db, "settings")) await actual.createSettings(db, organizationId);
    },
    readBusinessTimeZone: async (db: Parameters<typeof actual.readBusinessTimeZone>[0], organizationId: string) =>
      hasTable(db, "settings") ? actual.readBusinessTimeZone(db, organizationId) : "UTC",
  };
});

const CHAIN = fileURLToPath(new URL("../../drizzle-local", import.meta.url));
const journal = JSON.parse(await readFile(join(CHAIN, "meta/_journal.json"), "utf8")) as {
  entries: Array<{ idx: number; when: number; tag: string }>;
};
/** The schema version this build writes: how many migrations its chain has. */
const LATEST = journal.entries.length;

/**
 * A migrations folder holding the first `count` migrations of the shipped chain
 * (what an older version shipped), then `extra` ones written for the test.
 */
async function migrationChain(count: number, extra: Array<{ tag: string; sql: string }> = []) {
  const folder = join(await tempFolder(), "drizzle-local");
  await mkdir(join(folder, "meta"), { recursive: true });
  const entries = journal.entries.slice(0, count);
  for (const entry of entries) {
    await writeFile(join(folder, `${entry.tag}.sql`), await readFile(join(CHAIN, `${entry.tag}.sql`)));
  }
  let when = journal.entries.at(-1)!.when;
  for (const migration of extra) {
    await writeFile(join(folder, `${migration.tag}.sql`), migration.sql);
    entries.push({ idx: entries.length, when: ++when, tag: migration.tag, version: "6", breakpoints: true } as never);
  }
  await writeFile(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  return folder;
}

/** A service as `migrationsFolder`'s version of LM Korvin runs it (the shipped chain by default). */
function service(migrationsFolder?: string) {
  const created = createLocalService({ argon2: ARGON2_FLOOR, migrationsFolder });
  onTestFinished(() => created.lock());
  return created;
}

const call = (svc: LocalService, name: string, args: Record<string, unknown> = {}) =>
  svc.dispatch(name, args, "desktop") as Promise<any>;

/**
 * A business file as the version with schema `version` left it: created by that
 * version's chain, with records written by raw SQL into the tables it had
 * (that version's handlers are not this build's). Returns what it holds.
 */
async function olderBusinessFile(version: number) {
  const path = join(await tempFolder(), `Version ${version}.korvin`);
  const older = service(await migrationChain(version));
  await older.create(path, PASSPHRASE);
  await older.lock();

  const db = await inspect(path, { writable: true });
  const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name));
  const row = (table: string, values: Record<string, unknown>) => {
    const all = { id: crypto.randomUUID(), organization_id: "local", created_at: 1_790_000_000_000, ...values };
    const columns = Object.keys(all);
    db.run(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...Object.values(all));
  };
  row("customers", { public_id: "CUS-UPGRADE1", full_name: "Eleni Upgrade", country: "GR" });
  row("customers", { public_id: "CUS-UPGRADE2", full_name: "Nikos Upgrade", country: "GR" });
  row("activity_log", {
    change_source: "desktop",
    action: "create",
    entity_type: "customer",
    entity_public_id: "CUS-UPGRADE1",
    entity_label: "Eleni Upgrade",
    after: JSON.stringify({ fullName: "Eleni Upgrade" }),
  });
  if (tables.has("vehicles")) {
    row("vehicles", { public_id: "VEH-UPGRADE1", ownership: "customer", customer_id: "CUS-UPGRADE1", customer_public_id: "CUS-UPGRADE1", make: "Fiat", model: "Panda" });
    row("repair_orders", { public_id: "ROR-UPGRADE1", vehicle_id: "VEH-UPGRADE1", customer_id: "CUS-UPGRADE1", status: "open" });
  }
  if (tables.has("business_profile")) row("business_profile", { company_name: "Upgrade Workshop" });
  db.close();
  return { path, tables };
}

/** The customers' names in a business file, by SQL: this build's handlers read columns an older chain lacks. */
const customerNames = async (path: string) =>
  (await inspect(path)).all("SELECT full_name FROM customers ORDER BY full_name").map((row) => row.full_name);

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The business file's database and key envelope, byte for byte: what an upgrade may change (its backup record aside). */
async function records(path: string) {
  const { [BUSINESS_FILE.backups]: _backupRecord, ...rest } = await fingerprint(path);
  return rest;
}

/** A business file this build wrote, with records, an attachment and History, made through dispatch. */
async function currentBusinessFile() {
  const path = join(await tempFolder(), "Current.korvin");
  const svc = service();
  await svc.create(path, PASSPHRASE);
  const save = (fullName: string) =>
    call(svc, "customers.upsertCustomer", { fullName, country: "GR", clientMutationId: crypto.randomUUID() });
  const [eleni, nikos] = [await save("Eleni Current"), await save("Nikos Current")];
  const avatar = crypto.getRandomValues(new Uint8Array(30_000));
  const { avatarUrl } = await call(svc, "customers.updateCustomerAvatar", {
    id: eleni.publicId,
    file: { mimeType: "image/png", data: Buffer.from(avatar).toString("base64") },
    clientMutationId: crypto.randomUUID(),
  });
  const history = (await call(svc, "activity.list")).entries.map((e: { id: string }) => e.id);
  await svc.lock();
  return { path, ids: [eleni.publicId, nikos.publicId].sort(), avatarUrl, checksum: sha256(avatar), history };
}

const readFileBytes = async (svc: LocalService, url: string) =>
  (await handleApiRequest(svc, { method: "GET", path: url, body: "" })).body as Uint8Array;

describe("opening a business file from an older version", () => {
  const older = Array.from({ length: LATEST - 1 }, (_, i) => i + 1);

  it.each(older)("upgrades schema version %i through every migration, keeping its records and History", async (version) => {
    const { path, tables } = await olderBusinessFile(version);
    const svc = service();
    await svc.open(path);
    await svc.unlock({ passphrase: PASSPHRASE });

    expect(svc.status().schemaVersion).toBe(LATEST);
    const customers = await call(svc, "customers.listCustomers");
    expect(customers.map((c: { publicId: string }) => c.publicId).sort()).toEqual(["CUS-UPGRADE1", "CUS-UPGRADE2"]);
    const { entries } = await call(svc, "activity.list");
    expect(entries).toEqual([expect.objectContaining({ action: "create", entityPublicId: "CUS-UPGRADE1" })]);
    if (tables.has("vehicles")) {
      const analysis = await call(svc, "entities.deleteAnalyze", { entityType: "customer", id: "CUS-UPGRADE1" });
      expect(analysis.blockers.map(({ key, count }: { key: string; count: number }) => [key, count])).toEqual([
        ["linked_vehicles", 1],
        ["open_ros", 1],
      ]);
    }
    if (tables.has("business_profile")) {
      expect(await call(svc, "businessProfile.getBusinessProfile")).toMatchObject({ companyName: "Upgrade Workshop" });
    }
  });

  it("keeps records, attachments and History through migrations that rebuild a table other records point at", async () => {
    const before = await currentBusinessFile();
    // What a later version might ship: a reference to attachments, then the attachments table rebuilt.
    const later = await migrationChain(LATEST, [
      {
        tag: "0100_customer_file_reference",
        sql: [
          "ALTER TABLE `customers` ADD `avatar_file` text REFERENCES files(id) ON DELETE CASCADE;",
          "UPDATE `customers` SET `avatar_file` = `avatar_key`;",
        ].join("\n--> statement-breakpoint\n"),
      },
      {
        tag: "0101_rebuild_files",
        sql: [
          "PRAGMA foreign_keys=OFF;",
          "CREATE TABLE `__new_files` (`id` text PRIMARY KEY NOT NULL, `organization_id` text NOT NULL, `created_at` integer NOT NULL, `mime_type` text NOT NULL, `data` blob NOT NULL, `name` text);",
          "INSERT INTO `__new_files`(`id`, `organization_id`, `created_at`, `mime_type`, `data`) SELECT `id`, `organization_id`, `created_at`, `mime_type`, `data` FROM `files`;",
          "DROP TABLE `files`;",
          "ALTER TABLE `__new_files` RENAME TO `files`;",
          "PRAGMA foreign_keys=ON;",
          "CREATE INDEX `files_org` ON `files` (`organization_id`);",
        ].join("\n--> statement-breakpoint\n"),
      },
    ]);
    const svc = service(later);
    await svc.open(before.path);
    await svc.unlock({ passphrase: PASSPHRASE });

    expect(svc.status().schemaVersion).toBe(LATEST + 2);
    const customers = await call(svc, "customers.listCustomers");
    expect(customers.map((c: { publicId: string }) => c.publicId).sort()).toEqual(before.ids);
    expect(sha256(await readFileBytes(svc, before.avatarUrl))).toBe(before.checksum);
    expect((await call(svc, "activity.list")).entries.map((e: { id: string }) => e.id)).toEqual(before.history);
  });

  it("leaves the file at its previous schema version, unchanged and still opening there, when a migration fails part-way", async () => {
    const { path } = await olderBusinessFile(1);
    const before = await records(path);
    // Every shipped migration succeeds, then a later one changes records and fails.
    const failing = await migrationChain(LATEST, [
      {
        tag: "0100_fails_part_way",
        sql: [
          "UPDATE `customers` SET `full_name` = 'Changed by a failed upgrade';",
          "DELETE FROM `activity_log`;",
          "INSERT INTO `no_such_table` VALUES (1);",
        ].join("\n--> statement-breakpoint\n"),
      },
    ]);
    const svc = service(failing);
    await svc.open(path);

    await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
      code: "BUSINESS_FILE_UPGRADE_FAILED",
      message: expect.stringContaining("Nothing in it was changed"),
      details: { schemaVersion: 1, appSchemaVersion: LATEST + 1 },
    });
    expect(svc.status()).toMatchObject({ path, locked: true, connections: null });
    expect(await records(path)).toEqual(before);

    // The version that wrote it still opens it, with every record.
    const previous = service(await migrationChain(1));
    await previous.open(path);
    await previous.unlock({ passphrase: PASSPHRASE });
    expect(previous.status().schemaVersion).toBe(1);
    expect(await customerNames(path)).toEqual(["Eleni Upgrade", "Nikos Upgrade"]);
    expect((await call(previous, "activity.list")).entries).toHaveLength(1);
  });

  it("refuses an upgrade that would leave a record pointing at nothing, and changes nothing", async () => {
    const { path } = await olderBusinessFile(LATEST);
    const before = await records(path);
    const dangling = await migrationChain(LATEST, [
      {
        tag: "0100_dangling_reference",
        sql: [
          "CREATE TABLE `customer_notes` (`customer_id` text NOT NULL REFERENCES customers(id), `note` text);",
          "INSERT INTO `customer_notes` VALUES ('no such customer', 'orphan');",
        ].join("\n--> statement-breakpoint\n"),
      },
    ]);
    const svc = service(dangling);
    await svc.open(path);

    await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
      code: "BUSINESS_FILE_UPGRADE_FAILED",
      details: { schemaVersion: LATEST, appSchemaVersion: LATEST + 1 },
    });
    expect(await records(path)).toEqual(before);
  });
});

describe("a business file LM Korvin can't use", () => {
  it("from a newer version is refused with a request to update, and stays byte-identical", async () => {
    const path = join(await tempFolder(), "Newer.korvin");
    const newer = service(await migrationChain(LATEST, [{ tag: "0100_newer", sql: "CREATE TABLE `newer_things` (`id` text);" }]));
    await newer.create(path, PASSPHRASE);
    await call(newer, "customers.upsertCustomer", { fullName: "Made By Newer", country: "GR", clientMutationId: crypto.randomUUID() });
    await newer.lock();
    const before = await fingerprint(path);

    const svc = service();
    await svc.open(path);
    await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
      code: "BUSINESS_FILE_TOO_NEW",
      message: expect.stringContaining("Update LM Korvin to open it"),
      details: { schemaVersion: LATEST + 1, appSchemaVersion: LATEST },
    });
    expect(svc.status()).toMatchObject({ path, locked: true, connections: null });
    expect(await fingerprint(path)).toEqual(before);
  });

  /** Overwrites 64 bytes in the middle of the database's page `page` (1-based; -1 is the last). */
  async function damagePage(path: string, page: number) {
    const file = join(path, BUSINESS_FILE.database);
    const bytes = await readFile(file);
    const pages = bytes.length / 4096;
    const start = ((page < 0 ? pages + page : page - 1) * 4096) + 2048;
    bytes.fill(0x5a, start, start + 64);
    await writeFile(file, bytes);
  }

  it.each([
    ["its first page", 1],
    ["a page holding records", -1],
  ])("damaged in %s is refused with a pointer to restoring a backup, and stays byte-identical", async (_, page) => {
    const { path } = await currentBusinessFile();
    await damagePage(path, page);
    const before = await fingerprint(path);

    const svc = service();
    await svc.open(path);
    await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
      code: "BUSINESS_FILE_DAMAGED",
      message: expect.stringContaining("Restore your latest backup"),
    });
    expect(svc.status()).toMatchObject({ path, locked: true, connections: null });
    expect(await fingerprint(path)).toEqual(before);
  });

  it("with a damaged key envelope is refused with a pointer to restoring a backup, and stays byte-identical", async () => {
    const { path } = await currentBusinessFile();
    await writeFile(join(path, BUSINESS_FILE.envelope), "{ damaged");
    const before = await fingerprint(path);

    await expect(service().open(path)).rejects.toMatchObject({
      code: "BUSINESS_FILE_DAMAGED",
      message: expect.stringContaining("Restore your latest backup"),
    });
    expect(await fingerprint(path)).toEqual(before);
  });

  it("is told apart from a folder that is not a business file at all", async () => {
    await expect(service().open(await tempFolder())).rejects.toMatchObject({ code: "NOT_A_BUSINESS_FILE" });
  });
});

describe("upgrading to records that keep their currency", () => {
  it("gives the sales and register closures made before it the business currency they were made in (SPE-12)", async () => {
    const before = journal.entries.findIndex((entry) => entry.tag === "0034_record_currency"); // the chain before it
    const path = join(await tempFolder(), "Pounds.korvin");
    const older = service(await migrationChain(before));
    await older.create(path, PASSPHRASE);
    await older.lock();
    const db = await inspect(path, { writable: true });
    db.run("UPDATE settings SET currency = 'GBP'");
    db.run(
      `INSERT INTO register_closures (id, organization_id, created_at, public_id, date, cash_sales, card_sales, total_sales, closing_cash)
       VALUES ('c1', 'local', 0, 'RCL-POUNDS01', '2026-06-01', 10, 0, 10, 10)`,
    );
    db.run("INSERT INTO customer_sales (id, organization_id, created_at, public_id, sale_date, amount) VALUES ('s1', 'local', 0, 'SAL-POUNDS01', '2026-06-01', 10)");
    db.close();

    const svc = service();
    await svc.open(path);
    await svc.unlock({ passphrase: PASSPHRASE });
    await svc.lock();
    const upgraded = await inspect(path);
    expect(upgraded.all("SELECT currency FROM register_closures UNION ALL SELECT currency FROM customer_sales")).toEqual([
      { currency: "GBP" },
      { currency: "GBP" },
    ]);
  });
});

describe("upgrading to the notification center", () => {
  it("backs up a file from before it, then keeps its records and records notifications in it", async () => {
    const before = journal.entries.findIndex((entry) => entry.tag === "0036_notifications"); // the chain before it
    const { path } = await olderBusinessFile(before);
    const svc = service();
    await svc.open(path);

    expect(await svc.unlock({ passphrase: PASSPHRASE })).toMatchObject({ ok: true, path: expect.stringMatching(/ before upgrade\.korvin-backup$/) });
    expect(svc.status().schemaVersion).toBe(LATEST);
    expect(await call(svc, "notifications.list")).toEqual([]);
    const saved = await call(svc, "notifications.record", {
      source: "toast",
      kind: "success",
      title: "Customer saved",
      clientMutationId: crypto.randomUUID(),
    });
    expect(await call(svc, "notifications.list")).toMatchObject([{ id: saved.id, title: "Customer saved" }]);
    expect((await call(svc, "customers.listCustomers")).map((c: { publicId: string }) => c.publicId).sort()).toEqual([
      "CUS-UPGRADE1",
      "CUS-UPGRADE2",
    ]);
  });
});

describe("restoring a backup from another version", () => {
  /** A backup the service `svc` writes of the unlocked business file at `path`. */
  async function backUp(svc: LocalService) {
    await svc.setBackupFolder(await tempFolder());
    return (await svc.backUp()).path!;
  }

  it.each(Array.from({ length: LATEST - 1 }, (_, i) => i + 1))(
    "restores a backup written at schema version %i as a new business file, upgraded the same way",
    async (version) => {
      const { path } = await olderBusinessFile(version);
      const older = service(await migrationChain(version));
      await older.open(path);
      await older.unlock({ passphrase: PASSPHRASE });
      const backup = await backUp(older);
      await older.lock();

      const svc = service();
      const restored = join(await tempFolder(), "Restored.korvin");
      await svc.restore(backup, { passphrase: PASSPHRASE }, restored);

      expect(svc.status()).toMatchObject({ path: restored, locked: false, schemaVersion: LATEST });
      const customers = await call(svc, "customers.listCustomers");
      expect(customers.map((c: { publicId: string }) => c.publicId).sort()).toEqual(["CUS-UPGRADE1", "CUS-UPGRADE2"]);
      expect((await call(svc, "activity.list")).entries).toEqual([
        expect.objectContaining({ action: "create", entityPublicId: "CUS-UPGRADE1" }),
      ]);
    },
  );

  it("refuses a backup from a newer version before creating anything", async () => {
    const path = join(await tempFolder(), "Newer.korvin");
    const newer = service(await migrationChain(LATEST, [{ tag: "0100_newer", sql: "CREATE TABLE `newer_things` (`id` text);" }]));
    await newer.create(path, PASSPHRASE);
    const backup = await backUp(newer);

    const svc = service();
    const parent = await tempFolder();
    await expect(svc.restore(backup, { passphrase: PASSPHRASE }, join(parent, "Restored.korvin"))).rejects.toMatchObject({
      code: "BUSINESS_FILE_TOO_NEW",
    });
    expect(await readdir(parent)).toEqual([]);
    expect(svc.status().path).toBeNull();
  });
});

describe("the backup before an upgrade", () => {
  it("is written into the backup folder before the migrations run, and restores at the old schema version", async () => {
    const { path } = await olderBusinessFile(1);
    const older = service(await migrationChain(1));
    await older.open(path);
    await older.unlock({ passphrase: PASSPHRASE });
    const folder = await tempFolder();
    await older.setBackupFolder(folder);
    await older.lock();

    const svc = service();
    await svc.open(path);
    const record = await svc.unlock({ passphrase: PASSPHRASE });
    expect(record).toMatchObject({ ok: true, automatic: false, path: expect.stringMatching(/ before upgrade\.korvin-backup$/) });
    expect(svc.status().backup?.last).toEqual(record);
    expect(svc.status().schemaVersion).toBe(LATEST);

    // The version that wrote the business file restores the backup as it was.
    const restorer = service(await migrationChain(1));
    const restored = join(await tempFolder(), "Before.korvin");
    await restorer.restore(record!.path!, { passphrase: PASSPHRASE }, restored);
    expect(restorer.status().schemaVersion).toBe(1);
    expect(await customerNames(restored)).toEqual(["Eleni Upgrade", "Nikos Upgrade"]);
  });

  it("loses to a lock that comes while it is written: the business file stays locked, at its old version", async () => {
    const { path } = await olderBusinessFile(1);
    const older = service(await migrationChain(1));
    await older.open(path);
    await older.unlock({ passphrase: PASSPHRASE });
    await older.setBackupFolder(await tempFolder());
    await older.lock();

    const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    let release!: () => void;
    let reached!: () => void;
    const reachedRename = new Promise<void>((resolve) => (reached = resolve));
    fsHooks.rename = async (from, to) => {
      fsHooks.rename = null; // only the backup's own rename waits
      reached();
      await new Promise<void>((resolve) => (release = resolve));
      return actual.rename(from, to);
    };
    onTestFinished(() => void (fsHooks.rename = null));

    const svc = service();
    await svc.open(path);
    const unlocking = svc.unlock({ passphrase: PASSPHRASE });
    await reachedRename; // the backup before the upgrade is being written
    await svc.lock();
    release();
    await expect(unlocking).rejects.toMatchObject({ code: "LOCKED" });
    expect(svc.status()).toMatchObject({ locked: true, connections: null });

    const previous = service(await migrationChain(1));
    await previous.open(path);
    await previous.unlock({ passphrase: PASSPHRASE });
    expect(previous.status().schemaVersion).toBe(1);
  });

  it("is written beside the business file when no backup folder is chosen (SPE-8)", async () => {
    const { path } = await olderBusinessFile(1);
    const svc = service();
    await svc.open(path);
    const record = await svc.unlock({ passphrase: PASSPHRASE });
    expect(record).toMatchObject({ ok: true, path: expect.stringMatching(/ before upgrade\.korvin-backup$/) });
    expect(dirname(record!.path!)).toBe(dirname(path));
    expect(svc.status().schemaVersion).toBe(LATEST);

    const restorer = service(await migrationChain(1));
    const restored = join(await tempFolder(), "Before.korvin");
    await restorer.restore(record!.path!, { passphrase: PASSPHRASE }, restored);
    expect(restorer.status().schemaVersion).toBe(1);
  });

  it("goes beside the business file when the backup folder can't be reached (SPE-8)", async () => {
    const { path } = await olderBusinessFile(1);
    const older = service(await migrationChain(1));
    await older.open(path);
    await older.unlock({ passphrase: PASSPHRASE });
    const folder = join(await tempFolder(), "External drive");
    await mkdir(folder);
    await older.setBackupFolder(folder);
    await older.lock();
    await rm(folder, { recursive: true }); // the drive is gone

    const svc = service();
    await svc.open(path);
    const record = await svc.unlock({ passphrase: PASSPHRASE });
    expect(record).toMatchObject({ ok: true });
    expect(dirname(record!.path!)).toBe(dirname(path));
  });

  it.skipIf(process.platform === "win32")(
    "refuses the upgrade when no backup can be written, and the business file stays at its old version (SPE-8)",
    async () => {
      const { path } = await olderBusinessFile(1);
      const before = await records(path);
      await chmod(dirname(path), 0o555); // nowhere to write the backup
      onTestFinished(() => chmod(dirname(path), 0o755));

      const svc = service();
      await svc.open(path);
      await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
        code: "BUSINESS_FILE_UPGRADE_FAILED",
        message: expect.stringContaining("could not back it up"),
      });
      expect(svc.status()).toMatchObject({ locked: true, connections: null });
      await chmod(dirname(path), 0o755);
      expect(await records(path)).toEqual(before);

      const previous = service(await migrationChain(1));
      await previous.open(path);
      await previous.unlock({ passphrase: PASSPHRASE });
      expect(previous.status().schemaVersion).toBe(1);
    },
  );

  it("is not written when there is nothing to upgrade", async () => {
    const { path } = await currentBusinessFile();
    const svc = service();
    await svc.open(path);
    await svc.unlock({ passphrase: PASSPHRASE });
    const folder = await tempFolder();
    await svc.setBackupFolder(folder);
    await svc.lock();
    expect(await svc.unlock({ passphrase: PASSPHRASE })).toBeNull();
    expect((await readdir(folder)).filter((name) => name.includes("before upgrade"))).toEqual([]);
  });
});
