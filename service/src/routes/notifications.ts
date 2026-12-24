// The notification center's history on the business file: every toast the
// window showed, the update alert, and each new Needs attention item, newest
// first. Notifications are not business records: they write no History, carry
// no version, and the file keeps only the newest NOTIFICATION_RETENTION.rows
// of the last NOTIFICATION_RETENTION.days days (pruned on every record).
import type { AttentionFacts, NotificationSource } from "../../../src/shared/vocabularies";
import { and, desc, eq, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";

import type { LocalDb } from "../local/database";
import { runMutation, type LocalMutationExecutionContext } from "../local/mutations";
import type { Link } from "../../../src/shared/links";
import { notifications, type NotificationRow } from "../local/schema";
import { remindersOn, type Reminder } from "./reminders";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { DAY_MS } from "../../../src/shared/business-dates";

export const NOTIFICATION_RETENTION = { rows: 1000, days: 90 };


type NewNotification = {
  source: NotificationSource;
  kind: "success" | "error" | "warning" | "info";
  title: string;
  body?: string | null;
  actions: Link[];
  attention?: AttentionFacts | null;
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

const shown = () => isNull(notifications.dismissedAt);

/** Inserts a notification, or returns the one already holding its dedupe key. `created` says which. */
async function insertNotification(tx: LocalDb, value: NewNotification, now: number) {
  if (value.dedupeKey) {
    const [existing] = await tx
      .select()
      .from(notifications)
      .where(eq(notifications.dedupeKey, value.dedupeKey));
    if (existing) return { row: existing, created: false };
  }
  const [row] = await tx
    .insert(notifications)
    .values({ createdAt: now, ...value, body: value.body ?? null, dedupeKey: value.dedupeKey ?? null })
    .returning();
  return { row, created: true };
}

/**
 * Drops what is older than the retention window or beyond its newest rows
 * (rowid breaks a same-millisecond tie). A Needs attention item that still
 * applies keeps its row, or the next sync would record it again as new.
 */
async function prune(tx: LocalDb, now: number) {
  await tx
    .delete(notifications)
    .where(
      and(
        or(isNull(notifications.dedupeKey), ne(notifications.source, "attention")),
        or(
          lt(notifications.createdAt, now - NOTIFICATION_RETENTION.days * DAY_MS),
          sql`rowid NOT IN (SELECT rowid FROM ${notifications} ORDER BY ${notifications.createdAt} DESC, rowid DESC LIMIT ${NOTIFICATION_RETENTION.rows})`,
        ),
      ),
    );
}

const visibleHistory = (db: LocalDb) =>
  db
    .select()
    .from(notifications)
    .where(shown())
    .orderBy(desc(notifications.createdAt), sql`rowid DESC`)
    .limit(NOTIFICATION_RETENTION.rows);

const list = defineHandler("notifications.list", async ({ db }) =>
  (await visibleHistory(db)).map(notificationResponse));

const unreadCount = defineHandler("notifications.unreadCount", async ({ db }) => {
  const history = visibleHistory(db).as("visible_history");
  const [{ count }] = await db.select({ count: sql<number>`count(*)` }).from(history).where(isNull(history.readAt));
  return { count };
});

/**
 * Records one notification (with a `dedupeKey` already recorded, leaves that
 * one unchanged) and returns its id only: the receipt keeps the result, and
 * receipts are never pruned, so it must carry no notification text.
 */
const record = defineHandler("notifications.record", async (ctx) => {
  const { args } = ctx;
  return await runMutation(ctx, async ({ tx }) => {
    const now = Date.now();
    const { row } = await insertNotification(
      tx,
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
    await prune(tx, now);
    return { result: { id: row.id } };
  });
});

/** Marks one notification read (`id`), or every unread one. */
const markRead = defineHandler("notifications.markRead", async (ctx) => {
  const { args } = ctx;
  return await runMutation(ctx, async ({ tx }) => {
    const updated = await tx
      .update(notifications)
      .set({ readAt: Date.now() })
      .where(
        and(
          shown(),
          isNull(notifications.readAt),
          ...(args.id ? [eq(notifications.id, args.id)] : []),
        ),
      )
      .returning({ id: notifications.id });
    return { result: { updated: updated.length } };
  });
});

// Dismissed rows stay (hidden), so their dedupe key still holds; an attention row is kept while its item applies.
// `id` hides that one notification; none hides them all.
const hideTx = (id?: string) => async ({ tx }: LocalMutationExecutionContext) => {
  const hidden = await tx
    .update(notifications)
    .set({ dismissedAt: Date.now() })
    .where(and(shown(), ...(id !== undefined ? [eq(notifications.id, id)] : [])))
    .returning({ id: notifications.id });
  return { result: { dismissed: hidden.length } };
};

// What makes a Needs attention item new: the same record in a new condition (low, then out of stock) or on a new date.
// A condition an earlier version recorded keeps its word, or every such item would be announced again after the update.
function condition(r: Reminder): string {
  switch (r.category) {
    case "low_stock":
      return r.meta.stock <= 0 ? "out" : "low";
    case "receivable":
      return r.meta.overdue ? "overdue" : "due";
    case "bill_due":
      return !r.meta ? "unpaid" : r.meta.overdue ? "overdue" : "due";
    case "recurring_due":
    case "recurring_sale":
      return `${r.date}:${r.meta.overdue ? "overdue" : "due"}`;
    case "expiring_lot":
      return r.meta.expired ? "expired" : "expiring";
    case "appointment":
    case "follow_up":
      return String(r.date);
  }
}

/** What a notification keeps of a reminder: its facts, not its id or link. */
function attentionFacts(r: Reminder): AttentionFacts {
  const { id, severity, link, ...facts } = r;
  return facts as AttentionFacts;
}

/** The stable key a Needs attention item is recorded once under, e.g. `attention:receivable:SAL-…:overdue`. */
const attentionKey = (r: Reminder) => `attention:${r.id}:${condition(r)}`;

/**
 * Records each Needs attention item (reminders.listReminders) not recorded
 * yet. An item that no longer applies gives up its key, so it is recorded
 * again if it comes back (stock low again after a restock).
 */
const syncAttention = defineHandler("notifications.syncAttention", async (ctx) => {
  const { session } = ctx;
  return await runMutation(ctx, async ({ tx }) => {
    const now = Date.now();
    const { reminders } = await remindersOn(tx, session.today);
    const keys = reminders.map(attentionKey);
    const released = await tx
      .update(notifications)
      .set({ dedupeKey: null })
      .where(
        and(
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
        {
          source: "attention",
          kind: r.severity === "warning" ? "warning" : "info",
          // The window words an attention row's title from its facts, in its own language.
          title: "",
          body: null,
          actions: [r.link],
          attention: attentionFacts(r),
          dedupeKey: keys[i],
        },
        now,
      );
      if (created) recorded += 1;
    }
    if (recorded || released.length) await prune(tx, now);
    return { result: { recorded } };
  });
});

export const notificationHandlers = {
  "notifications.list": list,
  "notifications.unreadCount": unreadCount,
  "notifications.record": record,
  "notifications.markRead": markRead,
  "notifications.dismiss": defineHandler("notifications.dismiss", (ctx) => runMutation(ctx, hideTx(ctx.args.id))),
  "notifications.clear": defineHandler("notifications.clear", (ctx) => runMutation(ctx, hideTx())),
  "notifications.syncAttention": syncAttention,
} satisfies RpcTable<RpcHandler>;
