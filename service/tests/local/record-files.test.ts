// A record's photos and PDFs: kept in the business file, added and deleted apart from the record's own
// save, never undone from History, and never in the way of undoing the record's deletion.
import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { handleApiRequest } from "../../src/local/http-adapter";
import type { LocalService } from "../../src/local/service";
import type { ChangeSource } from "../../src/routes/types";
import { addLocation, call, freshBusinessFile, inspect, mutate, PASSPHRASE, refused, saveCustomer, versionOf } from "./helpers";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
/** Bytes that start as a JPEG or a PDF does, then `size` random ones (or `text`). */
const jpeg = (size = 1000, text = "") => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), text ? Buffer.from(text) : randomBytes(size)]);
const pdf = (size = 1000) => Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(size, "x")]);

const add = (service: LocalService, recordId: string, bytes: Buffer = jpeg(), { name = "damage.jpg", mimeType = "image/jpeg", ...extra }: { name?: string; mimeType?: string; clientMutationId?: string } = {}) =>
  mutate(service, "files.addRecordFile", { recordId, name, file: { mimeType, data: bytes.toString("base64") }, ...extra });
const list = (service: LocalService, recordId: string) => call(service, "files.listRecordFiles", { recordId }) as Promise<Array<{ id: string; name: string; url: string }>>;
const names = async (service: LocalService, recordId: string) => (await list(service, recordId)).map((file) => file.name);
const served = async (service: LocalService, url: string) => (await handleApiRequest(service, { method: "GET", path: url, body: "" })).body as Uint8Array;
const undo = (service: LocalService, id: string) => mutate(service, "activity.reverse", { id });
/** The latest History entry of what happened to a kind of record. */
const entry = async (service: LocalService, entityType: string, action: string) =>
  (await call(service, "activity.list")).entries.find((e: { entityType: string; action: string }) => e.entityType === entityType && e.action === action);

/** One record of each kind that can hold files, with how it is deleted. */
async function holders(service: LocalService) {
  await addLocation(service);
  const customer = await saveCustomer(service, "Eleni Files");
  const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Parts Ltd" });
  const vehicle = await mutate(service, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda", ownership: "rental_fleet" });
  const repair = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.publicId, items: [] });
  const rental = await mutate(service, "rentalAgreements.upsertRentalAgreement", { vehicleId: vehicle.publicId, customerId: customer.publicId, pickupAt: "2027-03-01T09:00", expectedReturnAt: "2027-03-02T09:00", dailyRate: 40 });
  const expense = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, kind: "expense", orderDate: "2026-12-01", subtotal: 50 });
  return [
    { kind: "repair_order", id: repair.publicId, remove: "repairOrders.deleteRepairOrder" },
    { kind: "rental_agreement", id: rental.publicId, remove: "rentalAgreements.deleteRentalAgreement" },
    { kind: "purchase_order", id: expense.id, remove: "purchaseOrders.deletePurchaseOrder" },
    { kind: "vehicle", id: vehicle.publicId, remove: "vehicles.deleteVehicle" },
    { kind: "customer", id: customer.publicId, remove: "customers.deleteCustomer" },
    { kind: "inventory_supplier", id: supplier.id, remove: "suppliers.deleteSupplier" },
  ] as const;
}

describe("a record's files", () => {
  it("are listed without their bytes, newest first, and read back byte for byte, also after lock and unlock", async () => {
    const { service } = await freshBusinessFile();
    const { publicId } = await saveCustomer(service, "Eleni Files");
    expect(await list(service, publicId)).toEqual([]);
    const photo = jpeg(300_000);
    const added = await add(service, publicId, photo);
    await add(service, publicId, pdf(500), { name: "  contract.pdf ", mimeType: "application/pdf" });

    const files = await list(service, publicId);
    expect(files).toEqual([
      { id: expect.any(String), name: "contract.pdf", mimeType: "application/pdf", size: 509, createdAt: expect.any(Number), url: expect.stringMatching(/^\/api\/files\/[\w-]+$/) },
      added,
    ]);
    expect(added).toMatchObject({ name: "damage.jpg", mimeType: "image/jpeg", size: photo.length });
    expect(sha256(await served(service, added.url))).toBe(sha256(photo));

    await service.lock();
    await service.unlock({ passphrase: PASSPHRASE });
    expect(await list(service, publicId)).toEqual(files);
    expect(sha256(await served(service, added.url))).toBe(sha256(photo));
  });

  it("are stored once when a call is repeated, and leave with their bytes when deleted", async () => {
    const { service, path } = await freshBusinessFile();
    const { publicId } = await saveCustomer(service, "Eleni Files");
    const photo = jpeg();
    const first = await add(service, publicId, photo, { clientMutationId: "photo-1" });
    expect(await add(service, publicId, photo, { clientMutationId: "photo-1" })).toEqual(first);
    const db = await inspect(path);
    const rows = () => db.all("SELECT (SELECT count(*) FROM files) AS files, (SELECT count(*) FROM record_files) AS listed")[0];
    expect(rows()).toEqual({ files: 1, listed: 1 });

    expect(await mutate(service, "files.deleteRecordFile", { id: first.id })).toEqual({ id: first.id });
    expect(rows()).toEqual({ files: 0, listed: 0 });
    expect(await refused(mutate(service, "files.deleteRecordFile", { id: first.id }))).toMatchObject({ code: "RECORD_NOT_FOUND", message: "File not found" });
  });

  it("never touch an avatar, which is deleted on its record only", async () => {
    const { service } = await freshBusinessFile();
    const customer = await saveCustomer(service, "Eleni Files");
    const { avatarUrl } = await mutate(service, "customers.updateCustomerAvatar", { id: customer.publicId, expectedVersion: customer.version, file: { mimeType: "image/png", data: "AQID" } });
    expect(await refused(mutate(service, "files.deleteRecordFile", { id: avatarUrl.split("/").pop() }))).toMatchObject({ code: "RECORD_NOT_FOUND" });
    expect(await list(service, customer.publicId)).toEqual([]);
  });

  it("are refused before anything is stored: another type, other bytes than the type says, too large, a record that is not there or holds none", async () => {
    const { service, path } = await freshBusinessFile();
    const { publicId } = await saveCustomer(service, "Eleni Files");
    const gone = await saveCustomer(service, "Gone");
    await mutate(service, "customers.deleteCustomer", { id: gone.publicId });
    const html = Buffer.from("<html><script>alert(1)</script></html>");
    const cases = [
      [() => add(service, publicId, html, { mimeType: "text/html" }), "VALIDATION_ERROR"],
      [() => add(service, publicId, html, { mimeType: "image/svg+xml" }), "VALIDATION_ERROR"],
      [() => add(service, publicId, html), "HTTP_ERROR"],
      [() => add(service, publicId, html, { mimeType: "application/pdf" }), "HTTP_ERROR"],
      [() => add(service, publicId, pdf(10 * 1024 * 1024 + 1), { mimeType: "application/pdf" }), "VALIDATION_ERROR"],
      [() => add(service, publicId, jpeg(), { name: "   " }), "VALIDATION_ERROR"],
      [() => add(service, "CUS-NOTTHERE"), "RECORD_NOT_FOUND"],
      [() => add(service, gone.publicId), "RECORD_NOT_FOUND"],
      [() => add(service, "SAL-AAAAAAAA"), "VALIDATION_ERROR"],
    ] as const;
    for (const [adding, code] of cases) expect(await refused(adding())).toMatchObject({ code });
    const db = await inspect(path);
    expect(db.all("SELECT (SELECT count(*) FROM files) AS files, (SELECT count(*) FROM record_files) AS listed")).toEqual([{ files: 0, listed: 0 }]);
  });

  it("take a PDF of exactly 10 MB", async () => {
    const { service } = await freshBusinessFile();
    const { publicId } = await saveCustomer(service, "Eleni Files");
    const largest = pdf(10 * 1024 * 1024 - 9);
    expect(await add(service, publicId, largest, { name: "scan.pdf", mimeType: "application/pdf" })).toMatchObject({ size: 10 * 1024 * 1024 });
  });

  it("leave the record's version alone, so an edit open meanwhile still saves", async () => {
    const { service } = await freshBusinessFile();
    const { publicId, version } = await saveCustomer(service, "Eleni Files");
    const file = await add(service, publicId);
    await mutate(service, "files.deleteRecordFile", { id: file.id });
    expect(await versionOf(service, "customers.getCustomer", publicId)).toBe(version);
    await mutate(service, "customers.upsertCustomer", { id: publicId, fullName: "Eleni Saved", country: "GR", expectedVersion: version });
  });

  it("are in History by name under their record's id, without their bytes and with no undo", async () => {
    const { service } = await freshBusinessFile();
    const { publicId } = await saveCustomer(service, "Eleni Files");
    const file = await add(service, publicId);
    await mutate(service, "files.deleteRecordFile", { id: file.id });
    const { entries } = await call(service, "activity.list", { entityId: publicId });
    const snapshot = { public_id: publicId, name: "damage.jpg", mime_type: "image/jpeg", size: file.size };
    expect(entries.slice(0, 2)).toEqual([
      expect.objectContaining({ entityType: "record_file", action: "delete", entityLabel: "damage.jpg", before: snapshot, after: null, reversible: false }),
      expect.objectContaining({ entityType: "record_file", action: "create", entityLabel: "damage.jpg", before: null, after: snapshot, reversible: false }),
    ]);
    for (const { id } of entries.slice(0, 2)) expect(await undo(service, id)).toMatchObject({ reversed: false, reason: "entity_not_reversible" });
  });
});

describe("the files of a deleted record", () => {
  it("stay as they were for the undo that brings the record back, whichever kind it is, but take no more", async () => {
    const { service, path } = await freshBusinessFile();
    const records = await holders(service);
    const photos = new Map<string, { url: string; checksum: string }>();
    for (const { id } of records) {
      const photo = jpeg();
      photos.set(id, { url: (await add(service, id, photo, { name: `${id}.jpg` })).url, checksum: sha256(photo) });
      const dropped = await add(service, id, jpeg(), { name: "dropped.jpg" });
      await mutate(service, "files.deleteRecordFile", { id: dropped.id });
    }

    const deletions: string[] = [];
    for (const { id, kind, remove } of records) {
      await mutate(service, remove, { id, cascade: true });
      deletions.push((await entry(service, kind, "delete")).id);
      expect(await refused(add(service, id)), kind).toMatchObject({ code: "RECORD_NOT_FOUND" });
    }
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM files")).toEqual([{ n: records.length }]);

    for (const id of deletions.reverse()) expect(await undo(service, id)).toEqual({ reversed: true });
    for (const { id, kind } of records) {
      expect(await names(service, id), kind).toEqual([`${id}.jpg`]);
      const { url, checksum } = photos.get(id)!;
      expect(sha256(await served(service, url)), kind).toBe(checksum);
      await add(service, id);
    }
  });

  it("come back with a repair order that its vehicle's deletion took along", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const vehicle = await mutate(service, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda" });
    const repair = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.publicId, items: [] });
    await add(service, repair.publicId);
    await mutate(service, "vehicles.deleteVehicle", { id: vehicle.publicId, cascade: true });
    expect(await refused(add(service, repair.publicId))).toMatchObject({ code: "RECORD_NOT_FOUND" });
    await undo(service, (await entry(service, "vehicle", "delete")).id);
    expect(await names(service, repair.publicId)).toEqual(["damage.jpg"]);
    await add(service, repair.publicId);
  });

  // Undoing a creation can't itself be undone: the files would be left where nobody reaches them.
  it("hold back the undo of a record's creation until the owner deletes them", async () => {
    const { service } = await freshBusinessFile();
    for (const { id, kind } of await holders(service)) {
      const file = await add(service, id);
      const created = await entry(service, kind, "create");
      expect(created.entityId, kind).toBe(id);
      const { blockers } = await call(service, "activity.reverseAnalyze", { id: created.id });
      expect(blockers, kind).toContainEqual({ label: "File", count: 1 });
      expect(await undo(service, created.id), kind).toMatchObject({ reversed: false, reason: "blocked" });
      await mutate(service, "files.deleteRecordFile", { id: file.id });
      expect((await call(service, "activity.reverseAnalyze", { id: created.id })).blockers, kind).not.toContainEqual({ label: "File", count: 1 });
    }
  });
});

describe("the files of an imported customer deleted since", () => {
  it("don't hold back undoing the import, and are there again once the deletion is undone", async () => {
    const { service } = await freshBusinessFile();
    await mutate(service, "customers.importCustomers", { rows: [["Anna Import", "GR"], ["Bertil Import", "SE"]], mapping: { fullName: 0, country: 1 } });
    const { publicId } = ((await call(service, "customers.listCustomers")) as Array<{ publicId: string; fullName: string }>).find(({ fullName }) => fullName === "Anna Import")!;
    const imported = await entry(service, "customer_import", "create");
    await add(service, publicId);
    expect(await undo(service, imported.id)).toMatchObject({ reversed: false, blockers: [{ label: "File", count: 1 }] }); // Anna is live

    await mutate(service, "customers.deleteCustomer", { id: publicId });
    expect(await call(service, "activity.reverseAnalyze", { id: imported.id })).toMatchObject({ canReverse: true, blockers: [] });
    expect(await undo(service, imported.id)).toEqual({ reversed: true });
    expect(await call(service, "customers.listCustomers")).toEqual([]);
    expect(await undo(service, (await entry(service, "customer", "delete")).id)).toEqual({ reversed: true });
    expect(await names(service, publicId)).toEqual(["damage.jpg"]);
  });
});

describe("an agent", () => {
  it("learns no file's name from History, whatever its grant", async () => {
    const { service } = await freshBusinessFile();
    const { publicId } = await saveCustomer(service, "Eleni Files");
    const file = await add(service, publicId, jpeg(), { name: "Divorce settlement.jpg" });
    await mutate(service, "files.deleteRecordFile", { id: file.id });
    const history = async (args: Record<string, unknown>, source: ChangeSource) => (await call(service, "activity.list", args, source)).entries.map((e: { entityType: string }) => e.entityType);
    for (const args of [{}, { entityId: publicId }]) {
      expect(await history(args, "desktop")).toEqual(["record_file", "record_file", "customer"]);
      expect(await history(args, "mcp:Claude Desktop")).toEqual(["customer"]);
    }
    expect(await history({ limit: 1 }, "mcp:Claude Desktop")).toEqual(["customer"]); // the page is filled with what it may see
  });
});

describe("at rest", () => {
  it("keeps a plaintext marker inside a record's file, and its name, out of every file in the business-file folder", async () => {
    const { service, path } = await freshBusinessFile();
    const { publicId } = await saveCustomer(service, "Eleni Files");
    const marker = `RECORD_FILE_MARKER_${crypto.randomUUID()}`;
    await add(service, publicId, jpeg(0, marker.repeat(50)), { name: `${marker}.jpg` });
    const scan = async () => {
      for (const name of await readdir(path, { recursive: true })) {
        const bytes = await readFile(join(path, name));
        expect(bytes.includes(marker, 0, "utf8"), name).toBe(false);
      }
    };
    await scan(); // while unlocked: the database and its WAL
    await service.lock();
    await scan();
  });
});
