// Client data layer for the notification center (service/src/routes/notifications.ts).
// Reads go through useRpcQuery in the window: `useRpcQuery<NotificationRecord[]>(api.notifications.list, {})`
// and `useRpcQuery<{ count: number }>(api.notifications.unreadCount, {})`. Writes are
// the awaited RPC mutations below, with a fresh clientMutationId per call. The
// history lives only in the encrypted business file.
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import { api, type RpcName } from "@/lib/rpc-api";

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


const write = <T>(name: RpcName, args: Record<string, unknown> = {}) =>
  rpcMutation<T>(name, { ...args, clientMutationId: createClientMutationId() });

/** Records a toast or the update alert (once per `dedupeKey`); returns its id. */
export const recordNotification = (input: {
  source: "toast" | "update";
  kind: NotificationKind;
  title: string;
  body?: string | null;
  actions?: NotificationAction[];
  dedupeKey?: string | null;
}) => write<{ id: string }>(api.notifications.record, input);

/** Marks one notification read, or every unread one when `id` is left out. */
export const markNotificationsRead = (id?: string) =>
  write<{ updated: number }>(api.notifications.markRead, id ? { id } : {});

export const dismissNotification = (id: string) => write<{ dismissed: number }>(api.notifications.dismiss, { id });

export const clearNotifications = () => write<{ dismissed: number }>(api.notifications.clear);

/** Records each Needs attention item not recorded yet; returns how many were new. */
export const syncAttentionNotifications = () => write<{ recorded: number }>(api.notifications.syncAttention);
