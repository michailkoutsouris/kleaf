// Seam 1: the notification center's history on a business file
// (routes/notifications.ts), through the local service's dispatch: recording
// (idempotent, deduplicated), reading, marking read, dismissing, clearing,
// retention, and the Needs attention feed.
import { describe, expect, it } from "vitest";

import { addDays, dateInTimeZone } from "../../../src/shared/business-dates";
import type { LocalService } from "../../src/local/service";
import { NOTIFICATION_RETENTION } from "../../src/routes/notifications";
import { call, mutate, freshBusinessFile, inspect, changeSettings, versionOf, addLocation } from "./helpers";

const toast = (title: string, extra: Record<string, unknown> = {}) => ({ source: "toast", kind: "success", title, ...extra });

const titles = async (service: LocalService) => (await call(service, "notifications.list")).map((n: { title: string }) => n.title);
const unread = async (service: LocalService) => (await call(service, "notifications.unreadCount")).count;

describe("notifications", () => {
  it("records each notification once per client mutation id, lists the newest first, and writes no History", async () => {
    const { service, path } = await freshBusinessFile();
    const first = await call(service, "notifications.record", {
      ...toast("Invoice issued", {
        body: "INV-0001 for Jane",
        actions: [{ to: "invoice", id: "INV-0001", onClick: "ignored" }],
      }),
      clientMutationId: "cmid-1",
    });
    // The receipt keeps the result, so it is the id only: no notification text.
    expect(first).toEqual({ id: expect.any(String) });
    expect((await inspect(path)).all("SELECT result FROM mutation_receipts WHERE operation_name = 'notifications.record'")).toEqual([
      { result: JSON.stringify(first) },
    ]);
    expect((await call(service, "notifications.list"))[0]).toMatchObject({
      id: first.id,
      createdAt: expect.any(Number),
      source: "toast",
      kind: "success",
      title: "Invoice issued",
      body: "INV-0001 for Jane",
      actions: [{ to: "invoice", id: "INV-0001" }],
      attention: null,
      readAt: null,
      dedupeKey: null,
    });
    // A retry of the same submit replays its receipt: no second row.
    const retry = {
      ...toast("Invoice issued", { body: "INV-0001 for Jane", actions: [{ to: "invoice", id: "INV-0001", onClick: "ignored" }] }),
      clientMutationId: "cmid-1",
    };
    expect(await call(service, "notifications.record", retry)).toEqual(first);
    await mutate(service, "notifications.record", { source: "toast", kind: "error", title: "Couldn't save the customer" });

    expect(await titles(service)).toEqual(["Couldn't save the customer", "Invoice issued"]);
    expect(await unread(service)).toBe(2);
    expect((await call(service, "activity.list")).entries).toEqual([]);
  });

  it("returns the notification already recorded under a dedupe key, as it is", async () => {
    const { service, path } = await freshBusinessFile();
    const ready = await mutate(service, "notifications.record", { source: "update", kind: "info", title: "Update ready", dedupeKey: "update:1.4.0" });
    await mutate(service, "notifications.markRead", { id: ready.id });

    const old = await mutate(service, "notifications.record", toast("Expired"));
    const db = await inspect(path, { writable: true });
    db.run("UPDATE notifications SET created_at = ? WHERE id = ?", Date.now() - 91 * 86_400_000, old.id);
    db.close();

    const again = await mutate(service, "notifications.record", { source: "update", kind: "info", title: "Update ready again", dedupeKey: "update:1.4.0" });
    expect(again).toEqual({ id: ready.id });
    expect(await call(service, "notifications.list")).toMatchObject([{ id: ready.id, title: "Update ready", readAt: expect.any(Number) }]);
  });

  it("refuses an action that is not a link (a route or a URL), and a source only the service records", async () => {
    const { service } = await freshBusinessFile();
    for (const action of [{ to: "https://example.com" }, { to: "/operations/sales" }, { label: "Go", to: "/operations/sales" }, { to: "customer", id: "" }]) {
      await expect(mutate(service, "notifications.record", toast("Bad", { actions: [action] }))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
    await expect(mutate(service, "notifications.record", toast("Bad", { source: "attention" }))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(mutate(service, "notifications.record", toast("Bad", { dedupeKey: "attention:low_stock:test:low" }))).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(mutate(service, "notifications.dismiss")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("marks one or all read, dismisses one and clears the rest", async () => {
    const { service } = await freshBusinessFile();
    const [a, b] = [await mutate(service, "notifications.record", toast("A")), await mutate(service, "notifications.record", toast("B"))];
    await mutate(service, "notifications.record", toast("C"));

    expect(await mutate(service, "notifications.markRead", { id: a.id })).toEqual({ updated: 1 });
    expect(await unread(service)).toBe(2);
    expect(await mutate(service, "notifications.markRead")).toEqual({ updated: 2 });
    expect(await unread(service)).toBe(0);

    await mutate(service, "notifications.record", toast("D"));
    expect(await mutate(service, "notifications.dismiss", { id: b.id })).toEqual({ dismissed: 1 });
    expect(await mutate(service, "notifications.dismiss", { id: b.id })).toEqual({ dismissed: 0 });
    expect(await titles(service)).toEqual(["D", "C", "A"]);
    expect(await unread(service)).toBe(1);

    expect(await mutate(service, "notifications.clear")).toEqual({ dismissed: 3 });
    expect(await titles(service)).toEqual([]);
    expect(await unread(service)).toBe(0);
  });

  it(`keeps the newest ${NOTIFICATION_RETENTION.rows} of the last ${NOTIFICATION_RETENTION.days} days`, async () => {
    const { service, path } = await freshBusinessFile();
    const db = await inspect(path, { writable: true });
    const now = Date.now();
    const insert = db.run.bind(null, "INSERT INTO notifications (id, created_at, source, kind, title, actions) VALUES (?, ?, 'toast', 'info', ?, '[]')");
    insert("too-old", now - (NOTIFICATION_RETENTION.days + 1) * 86_400_000, "Too old");
    for (let i = 1; i <= NOTIFICATION_RETENTION.rows; i++) insert(`n${i}`, now - i * 60_000, `Minute ${i}`);
    db.close();

    expect(await unread(service)).toBe(NOTIFICATION_RETENTION.rows);
    await mutate(service, "notifications.record", toast("Newest"));

    const kept = await titles(service);
    expect(kept).toHaveLength(NOTIFICATION_RETENTION.rows);
    expect(kept.slice(0, 2)).toEqual(["Newest", "Minute 1"]);
    expect(kept.at(-1)).toBe(`Minute ${NOTIFICATION_RETENTION.rows - 1}`);
    await mutate(service, "notifications.clear");
    expect((await inspect(path)).all("SELECT title FROM notifications WHERE dismissed_at IS NULL")).toEqual([]);
  });
});

describe("the Needs attention feed", () => {
  const day = (days: number) => addDays(dateInTimeZone("UTC"), days);
  const attention = async (service: LocalService) =>
    (await call(service, "notifications.list"))
      .filter((n: { source: string }) => n.source === "attention")
      .map((n: { dedupeKey: string | null }) => n.dedupeKey);

  it("records each item once under its record and condition, with the action that resolves it", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
    await addLocation(service, "HQ", "warehouse");
    const pads = await mutate(service, "inventory.upsertInventoryItem", { sku: "BP", name: "Brake pads", currentStock: 2, minimumStock: 5 });
    const lead = await mutate(service, "crm.upsertLead", { title: "Fleet contract", nextFollowUpAt: day(0) });

    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 2 });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 0 });
    const rows = await call(service, "notifications.list");
    // The window words an attention row's title from its facts: the service stores none.
    expect(rows.find((n: any) => n.attention?.name === "Brake pads")).toMatchObject({
      source: "attention",
      title: "",
      kind: "info",
      dedupeKey: `attention:low_stock:${pads.id}:low`,
      actions: [{ to: "inventory" }],
      body: null,
      attention: { category: "low_stock", name: "Brake pads", entityId: pads.id, meta: { stock: 2, min: 5 } },
      readAt: null,
    });
    const followUp = rows.find((n: any) => n.attention?.name === "Fleet contract");
    expect(followUp).toMatchObject({
      dedupeKey: `attention:follow_up:${lead.id}:${day(0)}`,
      actions: [{ to: "lead", id: lead.id }],
    });

    // Dismissed, it stays dismissed while it applies; moved to a new date, it is new.
    await mutate(service, "notifications.dismiss", { id: followUp.id });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 0 });
    await mutate(service, "crm.upsertLead", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), title: "Fleet contract", nextFollowUpAt: day(-1) });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 1 });

    // Out of stock is a new condition; restocked, the item gives up its key, and low again is recorded again.
    await mutate(service, "inventory.createStockMovement", { itemId: pads.id, movementType: "out", quantity: 2 });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 1 });
    await mutate(service, "inventory.createStockMovement", { itemId: pads.id, movementType: "in", quantity: 10 });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 0 });
    await mutate(service, "inventory.createStockMovement", { itemId: pads.id, movementType: "out", quantity: 7 });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 1 });

    expect(await attention(service)).toEqual([
      `attention:low_stock:${pads.id}:low`,
      null, // out of stock, resolved by the restock
      `attention:follow_up:${lead.id}:${day(-1)}`,
      null, // the first low stock, resolved by the restock
    ]);
  });

  it("records a bill once when it comes due and once more when it is late", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
    await addLocation(service, "HQ", "warehouse");
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Power Co" });
    let bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, kind: "expense", subtotal: 50, dueDate: day(20) });
    const sync = async () => (await mutate(service, "notifications.syncAttention")).recorded;
    /** Moves the due date, as the days passing would. */
    const dueOn = async (dueDate: string) => {
      bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: bill.id, expectedVersion: bill.version, dueDate });
    };

    expect(await sync()).toBe(0);
    await dueOn(day(5));
    expect([await sync(), await sync()]).toEqual([1, 0]);
    await dueOn(day(-1));
    expect([await sync(), await sync()]).toEqual([1, 0]);
    expect(await attention(service)).toEqual([`attention:bill_due:${bill.id}:overdue`, null]);
  });

  it("records nothing again that a version without due dates had recorded: a late sale, an unpaid bill", async () => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
    await addLocation(service, "HQ", "warehouse");
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Power Co" });
    const bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, kind: "expense", subtotal: 50 });
    const work = await mutate(service, "catalog.upsertCatalogItem", { customName: "Work", itemType: "service", manualTemplate: { templateName: "Work" } });
    const sale = await mutate(service, "customerSales.upsertCustomerSale", { date: day(-45), paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: work.id, quantity: 1, unitPrice: 100 }] });
    const db = await inspect(path, { writable: true });
    // As 1.0.4 wrote them: its keys, and facts that say nothing of being late.
    const old = (key: string, facts: object) =>
      db.run("INSERT INTO notifications (id, created_at, source, kind, title, actions, attention, dedupe_key) VALUES (?, ?, 'attention', 'info', '', '[]', ?, ?)", key, Date.now(), JSON.stringify(facts), `attention:${key}`);
    old(`bill_due:${bill.id}:unpaid`, { category: "bill_due", entityId: bill.id, amount: 50, currency: "EUR" });
    old(`receivable:${sale.id}:overdue`, { category: "receivable", entityId: sale.id, amount: 100, currency: "EUR", meta: { customerId: "" } });
    db.close();

    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 0 });
    expect(await attention(service)).toHaveLength(2);
  });

  it("keeps an item that still applies past retention, so it is not recorded again", async () => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
    await addLocation(service, "HQ", "warehouse");
    const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "BP", name: "Brake pads", currentStock: 2, minimumStock: 5 });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 1 });

    // Past the window and beyond the newest rows, as a long-standing item would be.
    const db = await inspect(path, { writable: true });
    const now = Date.now();
    db.run("UPDATE notifications SET created_at = ? WHERE source = 'attention'", now - (NOTIFICATION_RETENTION.days + 1) * 86_400_000);
    for (let i = 1; i <= NOTIFICATION_RETENTION.rows; i++) {
      db.run("INSERT INTO notifications (id, created_at, source, kind, title, actions) VALUES (?, ?, 'toast', 'info', ?, '[]')", `n${i}`, now - i * 60_000, `Minute ${i}`);
    }
    db.close();
    await mutate(service, "notifications.record", toast("Newest"));

    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 0 });
    expect((await inspect(path)).all("SELECT count(*) AS n FROM notifications WHERE source = 'attention'")).toEqual([{ n: 1 }]);
    expect(await unread(service)).toBe(NOTIFICATION_RETENTION.rows);

    // Resolving the item releases the key and removes the expired entry.
    await mutate(service, "inventory.createStockMovement", { itemId: item.id, movementType: "in", quantity: 10 });
    expect(await mutate(service, "notifications.syncAttention")).toEqual({ recorded: 0 });
    expect((await inspect(path)).all("SELECT count(*) AS n FROM notifications WHERE source = 'attention'")).toEqual([{ n: 0 }]);
  });
});
