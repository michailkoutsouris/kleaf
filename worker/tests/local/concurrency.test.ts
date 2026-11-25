// Seam 1 concurrency suite: two windows, stale versions, retries and lock while
// calls are running. Every case ends by checking that no acknowledged write was
// lost and that no write landed twice.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

type Saved = { publicId: string; version: number; fullName: string };

const upsert = (service: LocalService, args: Record<string, unknown>) =>
  service.dispatch(
    "customers.upsertCustomer",
    { country: "GR", clientMutationId: crypto.randomUUID(), ...args },
    "desktop",
  ) as Promise<Saved>;

const list = (service: LocalService) =>
  service.dispatch("customers.listCustomers", {}, "desktop") as Promise<Saved[]>;

describe("two windows editing the same customer", () => {
  it("apply one edit, refuse the stale one, and keep both once the second window saves on the new version", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await upsert(service, { fullName: "Shared Customer" });

    const [first, second] = await Promise.allSettled([
      upsert(service, { id: created.publicId, fullName: "Edited In Window A", expectedVersion: 1 }),
      upsert(service, { id: created.publicId, fullName: "Edited In Window B", expectedVersion: 1 }),
    ]);
    const outcomes = [first, second];
    const won = outcomes.find((r): r is PromiseFulfilledResult<Saved> => r.status === "fulfilled")!;
    const lost = outcomes.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
    expect(lost.reason).toMatchObject({
      code: "VERSION_CONFLICT",
      details: { expectedVersion: 1, currentVersion: 2 },
    });

    // The refused window reloads and saves again on the version it now sees.
    const resaved = await upsert(service, {
      id: created.publicId,
      fullName: `${won.value.fullName} + B`,
      expectedVersion: won.value.version,
    });

    expect(resaved.version).toBe(3);
    const db = await inspect(path);
    expect(db.all("SELECT full_name, version FROM customers")).toEqual([
      { full_name: `${won.value.fullName} + B`, version: 3 },
    ]);
    expect(db.all("SELECT action, entity_label FROM activity_log ORDER BY rowid")).toEqual([
      { action: "create", entity_label: "Shared Customer" },
      { action: "update", entity_label: won.value.fullName },
      { action: "update", entity_label: `${won.value.fullName} + B` },
    ]);
  });

  it("refuse a stale write again when it is retried with the same client mutation id", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await upsert(service, { fullName: "Retry Customer" });
    await upsert(service, { id: created.publicId, fullName: "Newer Change", expectedVersion: 1 });

    const stale = { id: created.publicId, fullName: "Stale Change", expectedVersion: 1, clientMutationId: "cmid-stale" };
    await expect(upsert(service, stale)).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await expect(upsert(service, stale)).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    const db = await inspect(path);
    expect(db.all("SELECT full_name, version FROM customers")).toEqual([{ full_name: "Newer Change", version: 2 }]);
  });
});

/** Waits `ticks` event-loop turns, then `turns` microtask turns. */
async function after(ticks: number, turns: number) {
  for (let i = 0; i < ticks; i++) await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < turns; i++) await Promise.resolve();
}

// A call crosses event-loop turns (hashing, the write mutex) and microtask
// turns (each query). Locking after every combination below lands the lock
// before, inside and after the call's transaction.
const LOCK_POINTS = [0, 1, 2, 3].flatMap((ticks) =>
  Array.from({ length: 31 }, (_, turns) => [ticks, turns] as const),
);

describe("lock while calls are running", () => {
  it("lets a read finish with the records or refuses it as locked", async () => {
    const { service, recoveryKey } = await freshBusinessFile();
    await upsert(service, { fullName: "Read During Lock" });

    for (const [ticks, turns] of LOCK_POINTS) {
      const read = list(service);
      await after(ticks, turns);
      await service.lock();
      const outcome = await read.then(
        (rows) => rows.map((c) => c.fullName),
        (error) => error,
      );
      if (Array.isArray(outcome)) expect(outcome).toEqual(["Read During Lock"]);
      else expect(outcome).toMatchObject({ code: "LOCKED", status: 423 });
      await service.unlock({ recoveryKey });
    }
    expect((await list(service)).map((c) => c.fullName)).toEqual(["Read During Lock"]);
  });

  it("keeps every acknowledged write, and a retry with the same client mutation id adds no duplicate", async () => {
    const { service, path, recoveryKey } = await freshBusinessFile();
    const outcomes: Array<"saved" | "locked"> = [];
    const writes: Array<{ fullName: string; clientMutationId: string }> = [];

    for (const [ticks, turns] of LOCK_POINTS) {
      const args = { fullName: `Customer ${ticks}.${String(turns).padStart(2, "0")}`, clientMutationId: crypto.randomUUID() };
      writes.push(args);
      const write = upsert(service, args);
      await after(ticks, turns);
      await service.lock();
      const outcome = await write.then(
        () => "saved" as const,
        (error) => {
          expect(error).toMatchObject({ code: "LOCKED", status: 423 });
          return "locked" as const;
        },
      );
      outcomes.push(outcome);
      await service.unlock({ recoveryKey });
      if (outcome === "saved") {
        // Acknowledged before the lock finished: it survives the lock.
        expect((await list(service)).map((c) => c.fullName)).toContain(args.fullName);
      } else {
        // The window saw the save fail and retries it with the same id.
        await upsert(service, args);
      }
    }

    // The sweep really hit both sides of the lock.
    expect(outcomes).toContain("saved");
    expect(outcomes).toContain("locked");
    const db = await inspect(path);
    expect(db.all("SELECT full_name FROM customers ORDER BY full_name").map((r) => r.full_name)).toEqual(
      writes.map((w) => w.fullName).sort(),
    );
    expect(db.all("SELECT count(*) AS n FROM mutation_receipts")).toEqual([{ n: writes.length }]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: writes.length }]);
  });
});

describe("two windows moving the same item's stock", () => {
  const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
    service.dispatch(name, { clientMutationId: crypto.randomUUID(), ...args }, "desktop") as Promise<any>;

  async function bolt() {
    const file = await freshBusinessFile();
    await mutate(file.service, "locations.upsertLocation", { name: "Central Warehouse", type: "warehouse" });
    const item = await mutate(file.service, "inventory.upsertInventoryItem", { sku: "B1", name: "Bolt", currentStock: 10 });
    return { ...file, item };
  }

  it("lose no movement: both apply, one after the other", async () => {
    const { service, path, item } = await bolt();
    const move = (movementType: string, quantity: number) =>
      mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType, quantity });

    await Promise.all([move("in", 5), move("out", 3), move("in", 1)]);

    const db = await inspect(path);
    expect(db.all("SELECT current_stock, version FROM inventory_items")).toEqual([{ current_stock: 13, version: 4 }]);
    const movements = db.all("SELECT quantity, stock_before, stock_after FROM inventory_stock_movements ORDER BY rowid");
    expect(movements).toHaveLength(4);
    // Each movement starts where the one before it ended: none read a stale stock level.
    for (let i = 1; i < movements.length; i++) expect(movements[i].stock_before).toBe(movements[i - 1].stock_after);
    expect(movements.at(-1).stock_after).toBe(13);
  });

  it("create no duplicate when both send the same movement", async () => {
    const { service, path, item } = await bolt();
    const send = () =>
      mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "in", quantity: 5, syncId: "MOV-SHARED01" });

    const [first, second] = await Promise.all([send(), send()]);

    expect(second).toEqual(first);
    const db = await inspect(path);
    expect(db.all("SELECT current_stock FROM inventory_items")).toEqual([{ current_stock: 15 }]);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements WHERE public_id = 'MOV-SHARED01'")).toEqual([{ n: 1 }]);
  });

  it("refuse an item edit made on a stale version", async () => {
    const { service, path, item } = await bolt();
    const edit = (name: string) =>
      mutate(service, "inventory.upsertInventoryItem", { id: item.id, sku: "B1", name, currentStock: 10, expectedVersion: 1 });

    const outcomes = await Promise.allSettled([edit("Bolt M8"), edit("Bolt M10")]);

    const won = outcomes.find((r): r is PromiseFulfilledResult<any> => r.status === "fulfilled")!;
    const lost = outcomes.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
    expect(lost.reason).toMatchObject({ code: "VERSION_CONFLICT", details: { expectedVersion: 1, currentVersion: 2 } });
    const db = await inspect(path);
    expect(db.all("SELECT item_name, version FROM inventory_items")).toEqual([{ item_name: won.value.name, version: 2 }]);
  });
});
