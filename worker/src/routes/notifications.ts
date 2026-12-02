// The notification center's history on the business file: every toast the
// window showed, the update alert, and each new Needs attention item, newest
// first. Notifications are not business records: they write no History, carry
// no version, and the file keeps only the newest NOTIFICATION_RETENTION.rows
// of the last NOTIFICATION_RETENTION.days days (pruned on every record).
import { and, desc, eq, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";

import type { LocalDb } from "../local/database";
import { runOrgMutation } from "../local/mutations";
import { notifications, type NotificationAction, type NotificationRow } from "../local/schema";
import { listReminders, type Reminder } from "./reminders";
import { readBusinessTimeZone } from "./settings";
import type { LocalRpcCtx, LocalRpcHandler as RpcHandler } from "./types";

export const NOTIFICATION_RETENTION = { rows: 1000, days: 90 };

const DAY_MS = 24 * 60 * 60 * 1000;

type NewNotification = {
  source: "toast" | "update" | "attention";
  kind: "success" | "error" | "warning" | "info";
  title: string;
  body?: string | null;
  actions: NotificationAction[];
  attention?: Record<string, unknown> | null;
  dedupeKey?: string | null;
};

const notificationResponse = (row: NotificationRow) => ({
  id: row.id,
  createdAt: row.createdAt,
  source: row.source,
  kind: row.kind,
  title: row.title,
  body: row.body,
  actions: row.actions,
  attention: row.attention,
  readAt: row.readAt,
  dedupeKey: row.dedupeKey,
});

/** The receipt arguments every notification write shares: no version, nothing outside the computer. */
const receipt = ({ pool, session, args }: LocalRpcCtx, operationName: string) => ({
  pool,
  organizationId: session.organizationId,
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  deviceId: args.deviceId,
  actorUserId: session.userId,
  policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" } as const,
});

const ofOrg = (organizationId: string) => eq(notifications.organizationId, organizationId);
const shown = (organizationId: string) => and(ofOrg(organizationId), isNull(notifications.dismissedAt));

/** Inserts a notification, or returns the one already holding its dedupe key. `created` says which. */
async function insertNotification(tx: LocalDb, organizationId: string, value: NewNotification, now: number) {
  if (value.dedupeKey) {
    const [existing] = await tx
      .select()
      .from(notifications)
      .where(and(ofOrg(organizationId), eq(notifications.dedupeKey, value.dedupeKey)));
    if (existing) return { row: existing, created: false };
  }
  const [row] = await tx
    .insert(notifications)
    .values({ organizationId, createdAt: now, ...value, body: value.body ?? null, dedupeKey: value.dedupeKey ?? null })
    .returning();
  return { row, created: true };
}

/**
 * Drops what is older than the retention window or beyond its newest rows
 * (rowid breaks a same-millisecond tie). A Needs attention item that still
 * applies keeps its row, or the next sync would record it again as new.
 */
async function prune(tx: LocalDb, organizationId: string, now: number) {
  await tx
    .delete(notifications)
    .where(
      and(
        ofOrg(organizationId),
        or(isNull(notifications.dedupeKey), ne(notifications.source, "attention")),
        or(
          lt(notifications.createdAt, now - NOTIFICATION_RETENTION.days * DAY_MS),
          sql`rowid NOT IN (SELECT rowid FROM ${notifications} WHERE ${ofOrg(organizationId)} ORDER BY ${notifications.createdAt} DESC, rowid DESC LIMIT ${NOTIFICATION_RETENTION.rows})`,
        ),
      ),
    );
}

const visibleHistory = (db: LocalDb, organizationId: string) =>
  db
    .select()
    .from(notifications)
    .where(shown(organizationId))
    .orderBy(desc(notifications.createdAt), sql`rowid DESC`)
    .limit(NOTIFICATION_RETENTION.rows);

const list: RpcHandler = async ({ db, session }) =>
  (await visibleHistory(db, session.organizationId)).map(notificationResponse);

const unreadCount: RpcHandler = async ({ db, session }) => {
  const history = visibleHistory(db, session.organizationId).as("visible_history");
  const [{ count }] = await db.select({ count: sql<number>`count(*)` }).from(history).where(isNull(history.readAt));
  return { count };
};

/**
 * Records one notification (with a `dedupeKey` already recorded, leaves that
 * one unchanged) and returns its id only: the receipt keeps the result, and
 * receipts are never pruned, so it must carry no notification text.
 */
const record: RpcHandler = async (ctx) => {
  const { args, session } = ctx;
  return await runOrgMutation(receipt(ctx, "notifications.record"), async ({ tx }) => {
    const now = Date.now();
    const { row } = await insertNotification(
      tx,
      session.organizationId,
      {
        source: args.source,
        kind: args.kind,
        title: args.title,
        body: args.body,
        actions: args.actions ?? [],
        dedupeKey: args.dedupeKey,
      },
      now,
    );
    await prune(tx, session.organizationId, now);
    return { result: { id: row.id }, entityKinds: ["notifications"] };
  });
};

/** Marks one notification read (`id`), or every unread one. */
const markRead: RpcHandler = async (ctx) => {
  const { args, session } = ctx;
  return await runOrgMutation(receipt(ctx, "notifications.markRead"), async ({ tx }) => {
    const updated = await tx
      .update(notifications)
      .set({ readAt: Date.now() })
      .where(
        and(
          shown(session.organizationId),
          isNull(notifications.readAt),
          ...(args.id ? [eq(notifications.id, String(args.id))] : []),
        ),
      )
      .returning({ id: notifications.id });
    return { result: { updated: updated.length }, entityKinds: ["notifications"] };
  });
};

// Dismissed rows stay (hidden), so their dedupe key still holds; an attention row is kept while its item applies.
const hide = (operationName: string, one: boolean): RpcHandler => async (ctx) => {
  const { args, session } = ctx;
  return await runOrgMutation(receipt(ctx, operationName), async ({ tx }) => {
    const hidden = await tx
      .update(notifications)
      .set({ dismissedAt: Date.now() })
      .where(and(shown(session.organizationId), ...(one ? [eq(notifications.id, String(args.id))] : [])))
      .returning({ id: notifications.id });
    return { result: { dismissed: hidden.length }, entityKinds: ["notifications"] };
  });
};

// What makes a Needs attention item new: the same record in a new condition (low, then out of stock) or on a new date.
const CONDITION: Record<Reminder["category"], (r: Reminder) => string> = {
  low_stock: (r) => (Number(r.meta?.stock ?? 0) <= 0 ? "out" : "low"),
  receivable: () => "overdue",
  bill_due: () => "unpaid",
  appointment: (r) => String(r.date),
  recurring_due: (r) => `${r.date}:${r.meta?.overdue ? "overdue" : "due"}`,
  expiring_lot: (r) => (r.meta?.expired ? "expired" : "expiring"),
  follow_up: (r) => String(r.date),
};

/** The stable key a Needs attention item is recorded once under, e.g. `attention:receivable:SAL-…:overdue`. */
export const attentionKey = (r: Reminder) => `attention:${r.id}:${CONDITION[r.category](r)}`;

/**
 * Records each Needs attention item (reminders.listReminders) not recorded
 * yet. An item that no longer applies gives up its key, so it is recorded
 * again if it comes back (stock low again after a restock).
 */
const syncAttention: RpcHandler = async (ctx) => {
  const { session } = ctx;
  return await runOrgMutation(receipt(ctx, "notifications.syncAttention"), async ({ tx }) => {
    const now = Date.now();
    const timeZone = await readBusinessTimeZone(tx, session.organizationId);
    const { reminders } = (await listReminders({ ...ctx, db: tx, session: { ...session, timeZone }, args: {} })) as { reminders: Reminder[] };
    const keys = reminders.map(attentionKey);
    const released = await tx
      .update(notifications)
      .set({ dedupeKey: null })
      .where(
        and(
          ofOrg(session.organizationId),
          eq(notifications.source, "attention"),
          isNotNull(notifications.dedupeKey),
          notInArray(notifications.dedupeKey, keys),
        ),
      )
      .returning({ id: notifications.id });
    let recorded = 0;
    for (const [i, r] of reminders.entries()) {
      const { created } = await insertNotification(
        tx,
        session.organizationId,
        {
          source: "attention",
          kind: r.severity === "warning" ? "warning" : "info",
          title: r.title,
          body: r.detail,
          actions: [r.action],
          attention: { category: r.category, entityId: r.entityId, amount: r.amount, date: r.date, meta: r.meta },
          dedupeKey: keys[i],
        },
        now,
      );
      if (created) recorded += 1;
    }
    if (recorded || released.length) await prune(tx, session.organizationId, now);
    return { result: { recorded }, entityKinds: ["notifications"] };
  });
};

export const notificationHandlers: Record<string, RpcHandler> = {
  "notifications.list": list,
  "notifications.unreadCount": unreadCount,
  "notifications.record": record,
  "notifications.markRead": markRead,
  "notifications.dismiss": hide("notifications.dismiss", true),
  "notifications.clear": hide("notifications.clear", false),
  "notifications.syncAttention": syncAttention,
};

export const notificationMutations = [
  "notifications.record",
  "notifications.markRead",
  "notifications.dismiss",
  "notifications.clear",
  "notifications.syncAttention",
];
