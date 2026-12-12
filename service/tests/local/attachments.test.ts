import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { handleApiRequest } from "../../src/local/http-adapter";
import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, PASSPHRASE, versionOf } from "./helpers";

type Avatared = { publicId: string; avatarUrl: string | null; version: number };

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const upload = (bytes: Uint8Array, mimeType = "image/png") => ({ mimeType, data: Buffer.from(bytes).toString("base64") });

async function saveCustomer(service: LocalService, fullName: string) {
  return (await service.dispatch(
    "customers.upsertCustomer",
    { fullName, country: "GR", clientMutationId: crypto.randomUUID() },
    "desktop",
  )) as Avatared;
}

const setCustomerAvatar = async (service: LocalService, id: string, file: ReturnType<typeof upload> | null, extra = {}) =>
  service.dispatch(
    "customers.updateCustomerAvatar",
    { id, file, clientMutationId: crypto.randomUUID(), expectedVersion: await versionOf(service, "customers.getCustomer", id), ...extra },
    "desktop",
  ) as Promise<Avatared>;

/** Reads a file the way a window does: GET on the URL a record carries, through the app protocol's route. */
const fetchFile = (service: LocalService, url: string) => handleApiRequest(service, { method: "GET", path: url, body: "" });

describe("customer avatars", () => {
  it("are stored in the business file and read back byte for byte, also after lock and unlock", async () => {
    const { service } = await freshBusinessFile();
    const customer = await saveCustomer(service, "Eleni Avatar");
    const bytes = crypto.getRandomValues(new Uint8Array(40_000));

    const updated = await setCustomerAvatar(service, customer.publicId, upload(bytes));
    expect(updated.avatarUrl).toMatch(/^\/api\/files\/[\w-]+$/);
    const served = await fetchFile(service, updated.avatarUrl!);
    expect(served).toMatchObject({ status: 200, contentType: "image/png" });
    expect(sha256(served.body as Uint8Array)).toBe(sha256(bytes));

    await service.lock();
    expect(await fetchFile(service, updated.avatarUrl!)).toMatchObject({ status: 423 });
    await service.unlock({ passphrase: PASSPHRASE });

    const listed = (await service.dispatch("customers.listCustomers", {}, "desktop")) as Avatared[];
    const opened = (await service.dispatch("customers.getCustomer", { id: customer.publicId }, "desktop")) as Avatared;
    expect(listed.map((c) => c.avatarUrl)).toEqual([updated.avatarUrl]);
    expect(opened.avatarUrl).toBe(updated.avatarUrl);
    expect(sha256((await fetchFile(service, updated.avatarUrl!)).body as Uint8Array)).toBe(sha256(bytes));
  });

  it("replace and remove the superseded file in the same transaction, leaving no orphaned file rows", async () => {
    const { service, path } = await freshBusinessFile();
    const customer = await saveCustomer(service, "Replace Avatar");
    const first = await setCustomerAvatar(service, customer.publicId, upload(new Uint8Array([1, 2, 3])));
    const second = await setCustomerAvatar(service, customer.publicId, upload(new Uint8Array([4, 5, 6]), "image/webp"));
    const db = await inspect(path);
    expect(db.all("SELECT id FROM files")).toEqual([{ id: second.avatarUrl!.split("/").pop() }]);
    expect(await fetchFile(service, first.avatarUrl!)).toMatchObject({ status: 404 });

    // History lists each picture change but offers no undo: the replaced file is gone.
    const changes = db.all("SELECT id, reversible FROM activity_log WHERE entity_type = 'customer' AND action = 'update'") as Array<{ id: string; reversible: number }>;
    expect(changes.map((c) => c.reversible)).toEqual([0, 0]);
    expect(await service.dispatch("activity.reverse", { id: changes[1]!.id, clientMutationId: crypto.randomUUID() }, "desktop")).toMatchObject({ reversed: false, reason: "entity_not_reversible" });

    // A stale replacement is refused and changes no file.
    await expect(
      setCustomerAvatar(service, customer.publicId, upload(new Uint8Array([7])), { expectedVersion: first.version }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(db.all("SELECT id FROM files")).toEqual([{ id: second.avatarUrl!.split("/").pop() }]);

    const removed = await setCustomerAvatar(service, customer.publicId, null);
    expect(removed.avatarUrl).toBeNull();
    expect(db.all("SELECT id FROM files")).toEqual([]);
  });

  it("store one file when an update is repeated with the same client mutation id", async () => {
    const { service, path } = await freshBusinessFile();
    const customer = await saveCustomer(service, "Repeat Avatar");
    const file = upload(new Uint8Array([9, 9, 9]));

    const first = await setCustomerAvatar(service, customer.publicId, file, { clientMutationId: "avatar-1", expectedVersion: customer.version });
    const repeated = await setCustomerAvatar(service, customer.publicId, file, { clientMutationId: "avatar-1", expectedVersion: customer.version });

    expect(repeated).toEqual(first);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM files")).toEqual([{ n: 1 }]);
  });

  it("refuse a file that is not a PNG, JPEG or WebP image before storing anything", async () => {
    const { service, path } = await freshBusinessFile();
    const customer = await saveCustomer(service, "Wrong Type");
    await expect(
      setCustomerAvatar(service, customer.publicId, upload(new Uint8Array([1]), "text/html")),
    ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM files")).toEqual([{ n: 0 }]);
  });
});

describe("supplier avatars", () => {
  it("replace and remove the superseded file in the same transaction, leaving no orphaned file rows", async () => {
    const { service, path } = await freshBusinessFile();
    await service.dispatch(
      "suppliers.upsertSupplier",
      { id: "SUP-AVATAR01", name: "Avatar Supplies", clientMutationId: crypto.randomUUID() },
      "desktop",
    );
    const setAvatar = async (file: ReturnType<typeof upload> | null, extra = {}) =>
      service.dispatch(
        "suppliers.updateSupplierAvatar",
        {
          id: "SUP-AVATAR01",
          file,
          clientMutationId: crypto.randomUUID(),
          expectedVersion: await versionOf(service, "suppliers.listSuppliers", "SUP-AVATAR01"),
          ...extra,
        },
        "desktop",
      ) as Promise<{ id: string; avatarUrl: string | null; version: number }>;
    const bytes = crypto.getRandomValues(new Uint8Array(2_000));

    const first = await setAvatar(upload(bytes, "image/jpeg"));
    // The supplier as its getter returns it, contacts and counts included.
    expect(first).toEqual(await service.dispatch("suppliers.getSupplier", { id: "SUP-AVATAR01" }, "desktop"));
    expect(first).toMatchObject({ id: "SUP-AVATAR01", name: "Avatar Supplies" });
    const served = await fetchFile(service, first.avatarUrl!);
    expect(served).toMatchObject({ status: 200, contentType: "image/jpeg" });
    expect(sha256(served.body as Uint8Array)).toBe(sha256(bytes));

    const second = await setAvatar(upload(new Uint8Array([1])));
    const db = await inspect(path);
    expect(db.all("SELECT id FROM files")).toEqual([{ id: second.avatarUrl!.split("/").pop() }]);
    for (const read of [
      await service.dispatch("suppliers.getSupplier", { id: "SUP-AVATAR01" }, "desktop"),
      ...((await service.dispatch("suppliers.listSuppliers", {}, "desktop")) as unknown[]),
    ]) {
      expect(read).toMatchObject({ avatarUrl: second.avatarUrl });
    }
    await expect(setAvatar(null, { expectedVersion: first.version })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(db.all("SELECT count(*) AS n FROM files")).toEqual([{ n: 1 }]);

    expect((await setAvatar(null)).avatarUrl).toBeNull();
    expect(db.all("SELECT count(*) AS n FROM files")).toEqual([{ n: 0 }]);
  });
});

describe("at rest", () => {
  it("keeps a plaintext marker inside an uploaded file out of every file in the business-file folder", async () => {
    const { service, path } = await freshBusinessFile();
    const customer = await saveCustomer(service, "Marker Avatar");
    const marker = `ATTACHMENT_MARKER_${crypto.randomUUID()}`;
    await setCustomerAvatar(service, customer.publicId, upload(new TextEncoder().encode(marker.repeat(50))));

    const scan = async () => {
      for (const name of await readdir(path, { recursive: true })) {
        const bytes = await readFile(join(path, name));
        expect(bytes.includes(marker, 0, "utf8"), name).toBe(false);
        expect(bytes.includes(Buffer.from(marker).toString("base64").slice(0, 32)), name).toBe(false);
      }
    };
    await scan(); // while unlocked: the database and its WAL
    await service.lock();
    await scan();
  });
});
