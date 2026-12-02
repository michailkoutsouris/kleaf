// Client data layer for the notification center (worker/src/routes/notifications.ts).
// Reads go through useRpcQuery in the window: `useRpcQuery<NotificationRecord[]>(api.notifications.list, {})`
// and `useRpcQuery<{ count: number }>(api.notifications.unreadCount, {})`. Writes are
// the awaited RPC mutations below: a fresh clientMutationId per call, then both
// reads are refreshed. The history lives only in the encrypted business file.
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export type NotificationSource = "toast" | "update" | "attention";
export type NotificationKind = "success" | "error" | "warning" | "info";

/** A related action as history keeps it: a label and an in-app route (a path such as `/operations/invoices`). */
export interface NotificationAction {
  label: string;
  to: string;
}

export interface NotificationRecord {
  id: string;
  /** Epoch milliseconds. */
  createdAt: number;
  source: NotificationSource;
  kind: NotificationKind;
  title: string;
  body: string | null;
  actions: NotificationAction[];
  /**
   * An attention row's reminder, to word it in the window's language: the
   * Needs attention category, the record, and its amount, date and meta.
   */
  attention: {
    category: string;
    entityId?: string;
    amount?: number;
    date?: string;
    meta?: Record<string, number | string | boolean>;
  } | null;
  readAt: number | null;
  dedupeKey: string | null;
}

/** Every query a notification write changes. */
export const NOTIFICATION_QUERIES = [rpcApi.notifications.list, rpcApi.notifications.unreadCount];

const write = async <T>(name: string, args: Record<string, unknown> = {}) => {
  const result = await rpcMutation<T>(name, { ...args, clientMutationId: createClientMutationId() });
  invalidateRpc(NOTIFICATION_QUERIES);
  return result;
};

/** Records a toast or the update alert; with `dedupeKey` already recorded, returns that one. */
export const recordNotification = (input: {
  source: "toast" | "update";
  kind: NotificationKind;
  title: string;
  body?: string | null;
  actions?: NotificationAction[];
  dedupeKey?: string | null;
}) => write<NotificationRecord>(rpcApi.notifications.record, input);

/** Marks one notification read, or every unread one when `id` is left out. */
export const markNotificationsRead = (id?: string) =>
  write<{ updated: number }>(rpcApi.notifications.markRead, id ? { id } : {});

export const dismissNotification = (id: string) => write<{ dismissed: number }>(rpcApi.notifications.dismiss, { id });

export const clearNotifications = () => write<{ dismissed: number }>(rpcApi.notifications.clear);

/** Records each Needs attention item not recorded yet; returns how many were new. */
export const syncAttentionNotifications = () => write<{ recorded: number }>(rpcApi.notifications.syncAttention);
