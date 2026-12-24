// Seam 1: upgrading business files written by older versions of kleaf
// (spec stories 19, 141 and 142). A version is its migration chain: the
// baseline of service/drizzle, then migrations that only ever add at the
// end. This build's chain is the oldest one, so the tests play "the next
// version" with this chain plus a migration written for the test. A file from
// before the baseline is refused: there is no upgrade from that format.
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { openBackup } from "../../src/local/backup";
import { ARGON2_FLOOR } from "../../src/local/envelope";
import { handleApiRequest } from "../../src/local/http-adapter";
import { BACKUP_EXTENSION, BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService, type LocalService } from "../../src/local/service";
import { call, fingerprint, inspect, mutate, PASSPHRASE, readEnvelope, SETUP, tempFolder } from "./helpers";

// The file system is where a backup is held back or refused: `rename` can wait or fail; by default it is the real one.
const fsHooks = vi.hoisted(() => ({ rename: null as null | ((from: string, to: string) => Promise<void>) }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, rename: (from: string, to: string) => (fsHooks.rename ?? actual.rename)(from, to) };
});

const CHAIN = fileURLToPath(new URL("../../drizzle", import.meta.url));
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
  const folder = join(await tempFolder(), "drizzle");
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

/** The next version of kleaf: this build's chain and one more migration. */
const nextVersion = () => migrationChain(LATEST, [{ tag: "0100_next", sql: "CREATE TABLE `next_things` (`id` text);" }]);

/** A service as `migrationsFolder`'s version of kleaf runs it (the shipped chain by default). */
function service(migrationsFolder?: string, now?: () => Date) {
  const created = createLocalService({ argon2: ARGON2_FLOOR, migrationsFolder, now });
  onTestFinished(async () => void (await created.lock()));
  return created;
}

/**
 * A business file this build left, for the next version to open: records
 * written by raw SQL, as a version's own handlers are not the next one's.
 */
async function olderBusinessFile() {
  const path = join(await tempFolder(), "Older.kleaf");
  const older = service();
  await older.create(path, PASSPHRASE, SETUP);
  await older.lock();

  const db = await inspect(path, { writable: true });
  const row = (table: string, values: Record<string, unknown>) => {
    const stamp = table === "activity_log" ? {} : { updated_at: 1_790_000_000_000 };
    const all = { id: crypto.randomUUID(), created_at: 1_790_000_000_000, ...stamp, ...values };
    const columns = Object.keys(all);
    db.run(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...Object.values(all));
  };
  row("customers", { public_id: "CUS-UPGRADE1", full_name: "Eleni Upgrade", country: "GR" });
  row("customers", { public_id: "CUS-UPGRADE2", full_name: "Nikos Upgrade", country: "GR" });
  row("activity_log", {
    change_source: "desktop",
    action: "create",
    entity_type: "customer",
    entity_id: "CUS-UPGRADE1",
    entity_label: "Eleni Upgrade",
    after: JSON.stringify({ fullName: "Eleni Upgrade" }),
  });
  row("vehicles", { public_id: "VEH-UPGRADE1", ownership: "customer", customer_id: "CUS-UPGRADE1", make: "Fiat", model: "Panda" });
  row("repair_orders", { public_id: "ROR-UPGRADE1", vehicle_id: "VEH-UPGRADE1", customer_id: "CUS-UPGRADE1", status: "in_progress" });
  row("business_profile", { company_name: "Upgrade Workshop" });
  db.close();
  return { path };
}

/** The customers' names in a business file, by SQL, whichever version can open it. */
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
  const path = join(await tempFolder(), "Current.kleaf");
  const svc = service();
  await svc.create(path, PASSPHRASE, SETUP);
  const save = (fullName: string) =>
    call(svc, "customers.upsertCustomer", { fullName, country: "GR", clientMutationId: crypto.randomUUID() });
  const [eleni, nikos] = [await save("Eleni Current"), await save("Nikos Current")];
  const avatar = crypto.getRandomValues(new Uint8Array(30_000));
  const { avatarUrl } = await call(svc, "customers.updateCustomerAvatar", {
    id: eleni.publicId,
    expectedVersion: eleni.version,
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
  it("backs it up whole when two windows unlock it at once", async () => {
    const { path } = await olderBusinessFile();
    const db = await inspect(path, { writable: true });
    db.run("INSERT INTO files (id, created_at, mime_type, data) VALUES ('PHOTO', 0, 'image/jpeg', ?)", randomBytes(8 << 20));
    db.close();
    const at = new Date(2026, 10, 2, 10, 0, 0);
    const svc = service(await nextVersion(), () => at);
    await svc.open(path);
    // The first backup is slow, so that the second is asked for while it is written.
    const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    fsHooks.rename = async (from, to) => {
      fsHooks.rename = null;
      await new Promise((resolve) => setTimeout(resolve, 500));
      return actual.rename(from, to);
    };
    onTestFinished(() => void (fsHooks.rename = null));
    await Promise.all([svc.unlock({ passphrase: PASSPHRASE }), svc.unlock({ passphrase: PASSPHRASE })]);
    expect(svc.status().schemaVersion).toBe(LATEST + 1);
    await svc.lock();

    const backups = (await readdir(dirname(path))).filter((name) => name.endsWith(BACKUP_EXTENSION)).sort();
    expect(backups).toEqual(["Older 2026-11-02 100000 before upgrade (2).kleaf-backup", "Older 2026-11-02 100000 before upgrade.kleaf-backup"]);
    for (const name of backups) await (await openBackup(join(dirname(path), name))).close(); // each passes its checksum
    // The first is the file as it was: the version that wrote it restores it.
    const older = service();
    await older.restore(join(dirname(path), backups.at(-1)!), { passphrase: PASSPHRASE }, join(await tempFolder(), "Back.kleaf"));
    expect(older.status().schemaVersion).toBe(LATEST);
  });

  it("upgrades it through the next version's migrations, keeping its records and History", async () => {
    const { path } = await olderBusinessFile();
    const svc = service(await nextVersion());
    await svc.open(path);
    await svc.unlock({ passphrase: PASSPHRASE });

    expect(svc.status().schemaVersion).toBe(LATEST + 1);
    const customers = await call(svc, "customers.listCustomers");
    expect(customers.map((c: { publicId: string }) => c.publicId).sort()).toEqual(["CUS-UPGRADE1", "CUS-UPGRADE2"]);
    const { entries } = await call(svc, "activity.list");
    expect(entries).toEqual([expect.objectContaining({ action: "create", entityId: "CUS-UPGRADE1" })]);
    const analysis = await call(svc, "entities.deleteAnalyze", { id: "CUS-UPGRADE1" });
    expect(analysis.blockers.map(({ key, count }: { key: string; count: number }) => [key, count])).toEqual([
      ["linked_vehicles", 1],
      ["open_ros", 1],
    ]);
    expect(await call(svc, "businessProfile.getBusinessProfile")).toMatchObject({ companyName: "Upgrade Workshop" });
  });

  // 0001: a version up to 1.0.4 kept one sum of what was paid, and no date of it.
  it("turns what 1.0.4 kept as paid into payments on the day of the sale or bill, and undoes its old payment entries", async () => {
    const path = join(await tempFolder(), "Baseline.kleaf");
    const older = service(await migrationChain(1));
    await older.create(path, PASSPHRASE, SETUP);
    await older.lock();
    const db = await inspect(path, { writable: true });
    const AT = Date.parse("2026-11-20T10:00:00Z");
    const row = (table: string, values: Record<string, unknown>) => {
      const all = { id: crypto.randomUUID(), created_at: AT, ...(table === "activity_log" ? {} : { updated_at: AT }), ...values };
      db.run(`INSERT INTO ${table} (${Object.keys(all).join(", ")}) VALUES (${Object.keys(all).map(() => "?").join(", ")})`, ...Object.values(all));
    };
    const sale = (id: string, status: string, more: Record<string, unknown> = {}) =>
      row("customer_sales", { public_id: `SAL-${id}`, sale_date: "2026-11-01", amount: 100, payment_method: "card", payment_status: status, paid_amount: status === "paid" ? 100 : 0, currency: "EUR", ...more });
    sale("PAIDPAID", "paid");
    sale("NULLPAID", "paid", { paid_amount: null, sale_date: null });
    sale("PARTPART", "partial", { paid_amount: 30 });
    sale("PARTNONE", "partial", { paid_amount: 0 });
    sale("PARTFULL", "partial", { paid_amount: 100 });
    sale("UNPAIDUN", "unpaid");
    sale("FREEFREE", "paid", { amount: 0, paid_amount: 0 });
    sale("GONEGONE", "paid", { deleted_at: AT + 5 });
    const bill = (id: string, status: string, more: Record<string, unknown> = {}) =>
      row("purchase_orders", { public_id: `POR-${id}`, supplier_id: "", kind: "expense", order_date: "2026-11-02", total_amount: 50, payment_status: status, paid_amount: status === "paid" ? 50 : 0, currency: "EUR", ...more });
    bill("BILLPAID", "paid", { payment_reference: "TR-1" });
    bill("BILLOPEN", "unpaid");
    row("repair_orders", { public_id: "ROR-APPROVED", vehicle_id: "VEH-GONEGONE", status: "approved", total_amount: 80, currency: "EUR" });
    row("activity_log", {
      change_source: "desktop", action: "update", entity_type: "customer_sale", entity_id: "SAL-PAIDPAID", entity_label: "SAL-PAIDPAID",
      before: JSON.stringify({ public_id: "SAL-PAIDPAID", amount: 100, payment_status: "partial", paid_amount: 60, items: [] }),
      after: JSON.stringify({ public_id: "SAL-PAIDPAID", amount: 100, payment_status: "paid", paid_amount: 100, items: [] }),
    });
    db.close();

    const svc = service();
    await svc.open(path);
    await svc.unlock({ passphrase: PASSPHRASE });
    const sales = async () => new Map<string, any>((await call(svc, "customerSales.listCustomerSales")).map((one: { id: string }) => [one.id.slice(4), one]));
    const now = await sales();
    const paid = (id: string) => [now.get(id).paymentStatus, now.get(id).paidAmount, now.get(id).payments.map(({ date, amount, paymentMethod }: any) => [date, amount, paymentMethod])];
    expect(paid("PAIDPAID")).toEqual(["paid", 100, [["2026-11-01", 100, "card"]]]);
    expect(paid("NULLPAID")).toEqual(["paid", 100, [["2026-11-20", 100, "card"]]]);
    expect(paid("PARTPART")).toEqual(["partial", 30, [["2026-11-01", 30, "card"]]]);
    expect(paid("PARTNONE")).toEqual(["unpaid", 0, []]);
    expect(paid("PARTFULL")).toEqual(["paid", 100, [["2026-11-01", 100, "card"]]]);
    expect(paid("UNPAIDUN")).toEqual(["unpaid", 0, []]);
    expect(paid("FREEFREE")).toEqual(["paid", 0, []]);
    expect(await call(svc, "purchaseOrders.getPurchaseOrder", { id: "POR-BILLPAID" })).toMatchObject({ paidAmount: 50, payments: [{ date: "2026-11-02", amount: 50, paymentMethod: null, reference: "TR-1" }] });
    // 0005: a bill of that version has no due date.
    expect(await call(svc, "purchaseOrders.getPurchaseOrder", { id: "POR-BILLOPEN" })).toMatchObject({ payments: [], dueDate: null });
    // 0006: what the customer accepted of an order approved in that version is not known.
    expect(await call(svc, "repairOrders.getRepairOrder", { id: "ROR-APPROVED" })).toMatchObject({ status: "approved", acceptedAt: null, acceptedTotal: null });
    expect((await inspect(path)).all("SELECT deleted_at FROM payments WHERE customer_sale_id = 'SAL-GONEGONE'")).toEqual([{ deleted_at: AT + 5 }]);

    const [entry] = (await call(svc, "activity.list")).entries;
    expect(await call(svc, "activity.reverse", { id: entry!.id, clientMutationId: crypto.randomUUID() })).toEqual({ reversed: true });
    expect((await sales()).get("PAIDPAID")).toMatchObject({ paymentStatus: "partial", paidAmount: 60, payments: [{ amount: 60 }] });
  });

  it("undoes a payment entry of 1.0.4 in the payment it became, not in one recorded since", async () => {
    const path = join(await tempFolder(), "Baseline.kleaf");
    const older = service(await migrationChain(1));
    await older.create(path, PASSPHRASE, SETUP);
    await older.lock();
    const db = await inspect(path, { writable: true });
    const AT = Date.parse("2026-11-20T10:00:00Z");
    db.run(`INSERT INTO customer_sales (id, created_at, updated_at, public_id, sale_date, amount, payment_method, payment_status, paid_amount, currency) VALUES ('s', ?, ?, 'SAL-PARTPART', '2026-11-01', 100, 'cash', 'partial', 40, 'EUR')`, AT, AT);
    const state = (paid: number) => JSON.stringify({ public_id: "SAL-PARTPART", amount: 100, payment_status: paid ? "partial" : "unpaid", paid_amount: paid, items: [] });
    db.run(`INSERT INTO activity_log (id, created_at, change_source, action, entity_type, entity_id, entity_label, before, after) VALUES ('e', ?, 'desktop', 'update', 'customer_sale', 'SAL-PARTPART', 'SAL-PARTPART', ?, ?)`, AT, state(0), state(40));
    db.close();
    const svc = service();
    await svc.open(path);
    await svc.unlock({ passphrase: PASSPHRASE });
    await call(svc, "customerSales.recordPayment", { id: "SAL-PARTPART", expectedVersion: 1, date: "2026-12-24", amount: 60, paymentMethod: "card", clientMutationId: crypto.randomUUID() });
    await call(svc, "activity.reverse", { id: "e", clientMutationId: crypto.randomUUID() });
    expect((await call(svc, "customerSales.listCustomerSales"))[0]).toMatchObject({ paidAmount: 60, payments: [{ date: "2026-12-24", amount: 60, paymentMethod: "card" }] });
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
          "CREATE TABLE `__new_files` (`id` text PRIMARY KEY NOT NULL, `created_at` integer NOT NULL, `mime_type` text NOT NULL, `data` blob NOT NULL, `name` text);",
          "INSERT INTO `__new_files`(`id`, `created_at`, `mime_type`, `data`) SELECT `id`, `created_at`, `mime_type`, `data` FROM `files`;",
          "DROP TABLE `files`;",
          "ALTER TABLE `__new_files` RENAME TO `files`;",
          "PRAGMA foreign_keys=ON;",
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
    const { path } = await olderBusinessFile();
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
      details: { schemaVersion: LATEST, appSchemaVersion: LATEST + 1 },
    });
    expect(svc.status()).toMatchObject({ path, locked: true, connections: null });
    expect(await records(path)).toEqual(before);

    // The version that wrote it still opens it, with every record.
    const previous = service();
    await previous.open(path);
    await previous.unlock({ passphrase: PASSPHRASE });
    expect(previous.status().schemaVersion).toBe(LATEST);
    expect(await customerNames(path)).toEqual(["Eleni Upgrade", "Nikos Upgrade"]);
    expect((await call(previous, "activity.list")).entries).toHaveLength(1);
  });

  it("refuses an upgrade that would leave a record pointing at nothing, and changes nothing", async () => {
    const { path } = await olderBusinessFile();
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

describe("restoring a backup from an older version", () => {
  /** A backup of the business file at `path` byte for byte as 1.0.4 wrote one: put together whole in memory. */
  async function backupBy104(path: string) {
    const copy = join(await tempFolder(), "snapshot.db");
    const db = await inspect(path, { writable: true });
    db.run("VACUUM INTO ?", copy);
    db.close();
    const header = Buffer.from(JSON.stringify({ createdAt: "2026-12-14T08:00:00.000Z", envelope: await readEnvelope(path) }));
    const prefix = Buffer.alloc(21);
    prefix.write("KLEAF-BACKUP\n", "latin1");
    prefix.writeUInt32BE(1, 13);
    prefix.writeUInt32BE(header.length, 17);
    const content = Buffer.concat([prefix, header, await readFile(copy)]);
    const file = join(await tempFolder(), `Workshop 2026-12-14 100000${BACKUP_EXTENSION}`);
    await writeFile(file, Buffer.concat([content, createHash("sha256").update(content).digest()]));
    return file;
  }

  it("brings one of 1.0.4 to this version with its records and pictures, ready to hold files", async () => {
    const path = join(await tempFolder(), "Workshop.kleaf");
    const older = service(await migrationChain(1));
    await older.create(path, PASSPHRASE, SETUP);
    await older.lock();
    const picture = crypto.getRandomValues(new Uint8Array(30_000));
    const db = await inspect(path, { writable: true });
    db.run("INSERT INTO files (id, created_at, mime_type, data) VALUES ('PICTURE-1', 0, 'image/png', ?)", Buffer.from(picture));
    db.run("INSERT INTO customers (id, created_at, updated_at, public_id, full_name, country, avatar_key) VALUES ('c', 0, 0, 'CUS-FROM1040', 'Eleni Older', 'GR', 'PICTURE-1')");
    db.close();
    const backup = await backupBy104(path);

    const svc = service();
    const restored = join(await tempFolder(), "Restored.kleaf");
    await svc.restore(backup, { passphrase: PASSPHRASE }, restored);
    expect(svc.status()).toMatchObject({ path: restored, locked: false, schemaVersion: LATEST });
    const [customer] = await call(svc, "customers.listCustomers");
    expect(customer).toMatchObject({ publicId: "CUS-FROM1040", fullName: "Eleni Older" });
    expect(sha256(await readFileBytes(svc, customer.avatarUrl))).toBe(sha256(picture));
    expect(await call(svc, "files.listRecordFiles", { recordId: "CUS-FROM1040" })).toEqual([]);
    await mutate(svc, "files.addRecordFile", { recordId: "CUS-FROM1040", name: "damage.jpg", file: { mimeType: "image/jpeg", data: Buffer.from([0xff, 0xd8, 0xff]).toString("base64") } });
    expect(await call(svc, "files.listRecordFiles", { recordId: "CUS-FROM1040" })).toMatchObject([{ name: "damage.jpg", size: 3 }]);
  });
});

describe("a business file kleaf can't use", () => {
  it("from a newer version is refused with a request to update, and stays byte-identical", async () => {
    const path = join(await tempFolder(), "Newer.kleaf");
    const newer = service(await migrationChain(LATEST, [{ tag: "0100_newer", sql: "CREATE TABLE `newer_things` (`id` text);" }]));
    await newer.create(path, PASSPHRASE, SETUP);
    await call(newer, "customers.upsertCustomer", { fullName: "Made By Newer", country: "GR", clientMutationId: crypto.randomUUID() });
    await newer.lock();
    const before = await fingerprint(path);

    const svc = service();
    await svc.open(path);
    await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
      code: "BUSINESS_FILE_TOO_NEW",
      message: expect.stringContaining("Update kleaf to open it"),
      details: { schemaVersion: LATEST + 1, appSchemaVersion: LATEST },
    });
    expect(svc.status()).toMatchObject({ path, locked: true, connections: null });
    expect(await fingerprint(path)).toEqual(before);
  });

  it("from before the baseline is refused with a pointer to the version that made it, and stays byte-identical", async () => {
    const { path } = await currentBusinessFile();
    // A file of the earlier format records a different first migration.
    const db = await inspect(path, { writable: true });
    db.run("UPDATE __drizzle_migrations SET hash = 'an earlier format' WHERE rowid = (SELECT min(rowid) FROM __drizzle_migrations)");
    db.close();
    const before = await fingerprint(path);

    const svc = service();
    await svc.open(path);
    await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
      code: "BUSINESS_FILE_TOO_OLD",
      message: expect.stringContaining("Open it with the version that made it"),
      details: { schemaVersion: LATEST },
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

  it("from before the app was called kleaf is refused as an older one, not as damaged", async () => {
    const { path } = await currentBusinessFile();
    const envelope = join(path, BUSINESS_FILE.envelope);
    await writeFile(envelope, (await readFile(envelope, "utf8")).replace("kleaf-key-envelope", "earlier-name-key-envelope"));
    await expect(service().open(path)).rejects.toMatchObject({ code: "BUSINESS_FILE_TOO_OLD" });

    const backup = join(await tempFolder(), "Earlier.kleaf-backup");
    await writeFile(backup, Buffer.concat([Buffer.from("EARLIERNAME-BACKUP\n"), Buffer.alloc(200)]));
    await expect(service().restore(backup, { passphrase: PASSPHRASE }, join(await tempFolder(), "Restored.kleaf"))).rejects.toMatchObject({
      code: "BACKUP_VERSION_UNSUPPORTED",
    });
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

  it("with a missing key envelope or missing database is refused as damaged", async () => {
    const { path: noEnvelope } = await currentBusinessFile();
    await rm(join(noEnvelope, BUSINESS_FILE.envelope));
    await expect(service().open(noEnvelope)).rejects.toMatchObject({ code: "BUSINESS_FILE_DAMAGED" });

    const { path: noDatabase } = await currentBusinessFile();
    await rm(join(noDatabase, BUSINESS_FILE.database));
    await expect(service().open(noDatabase)).rejects.toMatchObject({ code: "BUSINESS_FILE_DAMAGED" });
  });

  it("is told apart from a folder that is not a business file at all", async () => {
    await expect(service().open(await tempFolder())).rejects.toMatchObject({ code: "NOT_A_BUSINESS_FILE" });
  });
});

describe("restoring a backup from another version", () => {
  /** A backup the service `svc` writes of the unlocked business file at `path`. */
  async function backUp(svc: LocalService) {
    await svc.setBackupFolder(await tempFolder());
    return (await svc.backUp()).path!;
  }

  it("restores a backup this version wrote as a new business file in the next version, upgraded the same way", async () => {
    const { path } = await olderBusinessFile();
    const older = service();
    await older.open(path);
    await older.unlock({ passphrase: PASSPHRASE });
    const backup = await backUp(older);
    await older.lock();

    const svc = service(await nextVersion());
    const restored = join(await tempFolder(), "Restored.kleaf");
    await svc.restore(backup, { passphrase: PASSPHRASE }, restored);

    expect(svc.status()).toMatchObject({ path: restored, locked: false, schemaVersion: LATEST + 1 });
    const customers = await call(svc, "customers.listCustomers");
    expect(customers.map((c: { publicId: string }) => c.publicId).sort()).toEqual(["CUS-UPGRADE1", "CUS-UPGRADE2"]);
    expect((await call(svc, "activity.list")).entries).toEqual([
      expect.objectContaining({ action: "create", entityId: "CUS-UPGRADE1" }),
    ]);
  });

  it("refuses a backup from a newer version before creating anything", async () => {
    const path = join(await tempFolder(), "Newer.kleaf");
    const newer = service(await nextVersion());
    await newer.create(path, PASSPHRASE, SETUP);
    const backup = await backUp(newer);

    const svc = service();
    const parent = await tempFolder();
    await expect(svc.restore(backup, { passphrase: PASSPHRASE }, join(parent, "Restored.kleaf"))).rejects.toMatchObject({
      code: "BUSINESS_FILE_TOO_NEW",
    });
    expect(await readdir(parent)).toEqual([]);
    expect(svc.status().path).toBeNull();
  });
});

describe("the backup before an upgrade", () => {
  it("is written into the backup folder before the migrations run, and restores at the old schema version", async () => {
    const { path } = await olderBusinessFile();
    const older = service();
    await older.open(path);
    await older.unlock({ passphrase: PASSPHRASE });
    const folder = await tempFolder();
    await older.setBackupFolder(folder);
    await older.lock();

    const svc = service(await nextVersion());
    await svc.open(path);
    const record = await svc.unlock({ passphrase: PASSPHRASE });
    expect(record).toMatchObject({ ok: true, automatic: false, path: expect.stringMatching(/ before upgrade\.kleaf-backup$/) });
    expect(svc.status().backup?.last).toEqual(record);
    expect(svc.status().schemaVersion).toBe(LATEST + 1);

    // The version that wrote the business file restores the backup as it was.
    const restorer = service();
    const restored = join(await tempFolder(), "Before.kleaf");
    await restorer.restore(record!.path!, { passphrase: PASSPHRASE }, restored);
    expect(restorer.status().schemaVersion).toBe(LATEST);
    expect(await customerNames(restored)).toEqual(["Eleni Upgrade", "Nikos Upgrade"]);
  });

  it("loses to a lock that comes while it is written: the business file stays locked, at its old version", async () => {
    const { path } = await olderBusinessFile();
    const older = service();
    await older.open(path);
    await older.unlock({ passphrase: PASSPHRASE });
    const folder = await tempFolder();
    await older.setBackupFolder(folder);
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

    const svc = service(await nextVersion());
    await svc.open(path);
    const unlocking = svc.unlock({ passphrase: PASSPHRASE });
    await reachedRename; // the backup before the upgrade is being written
    // The lock settles once that backup is written: quitting ends the process after it.
    const written = svc.lock().then(() => readdir(folder));
    release();
    await expect(unlocking).rejects.toMatchObject({ code: "LOCKED" });
    expect((await written).filter((name) => !name.endsWith(BACKUP_EXTENSION))).toEqual([]);
    expect(svc.status()).toMatchObject({ locked: true, connections: null });

    const previous = service();
    await previous.open(path);
    await previous.unlock({ passphrase: PASSPHRASE });
    expect(previous.status().schemaVersion).toBe(LATEST);
  });

  it("is written beside the business file when no backup folder is chosen (SPE-8)", async () => {
    const { path } = await olderBusinessFile();
    const svc = service(await nextVersion());
    await svc.open(path);
    const record = await svc.unlock({ passphrase: PASSPHRASE });
    expect(record).toMatchObject({ ok: true, path: expect.stringMatching(/ before upgrade\.kleaf-backup$/) });
    expect(dirname(record!.path!)).toBe(dirname(path));
    expect(svc.status().schemaVersion).toBe(LATEST + 1);

    const restorer = service();
    const restored = join(await tempFolder(), "Before.kleaf");
    await restorer.restore(record!.path!, { passphrase: PASSPHRASE }, restored);
    expect(restorer.status().schemaVersion).toBe(LATEST);
  });

  it("goes beside the business file when the backup folder can't be reached (SPE-8)", async () => {
    const { path } = await olderBusinessFile();
    const older = service();
    await older.open(path);
    await older.unlock({ passphrase: PASSPHRASE });
    const folder = join(await tempFolder(), "External drive");
    await mkdir(folder);
    await older.setBackupFolder(folder);
    await older.lock();
    await rm(folder, { recursive: true }); // the drive is gone

    const svc = service(await nextVersion());
    await svc.open(path);
    const record = await svc.unlock({ passphrase: PASSPHRASE });
    expect(record).toMatchObject({ ok: true });
    expect(dirname(record!.path!)).toBe(dirname(path));
  });

  it("refuses the upgrade when no backup can be written, and the business file stays at its old version (SPE-8)", async () => {
    const { path } = await olderBusinessFile();
    const before = await records(path);
    const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    // Nowhere takes the backup: its final rename is refused in the folder and beside the file alike.
    fsHooks.rename = async (from, to) => {
      if (to.endsWith(BACKUP_EXTENSION)) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
      return actual.rename(from, to);
    };
    onTestFinished(() => void (fsHooks.rename = null));

    const svc = service(await nextVersion());
    await svc.open(path);
    await expect(svc.unlock({ passphrase: PASSPHRASE })).rejects.toMatchObject({
      code: "BUSINESS_FILE_UPGRADE_FAILED",
      message: expect.stringContaining("could not back it up"),
    });
    expect(svc.status()).toMatchObject({ locked: true, connections: null });
    expect(await records(path)).toEqual(before);

    const previous = service();
    await previous.open(path);
    await previous.unlock({ passphrase: PASSPHRASE });
    expect(previous.status().schemaVersion).toBe(LATEST);
  });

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
