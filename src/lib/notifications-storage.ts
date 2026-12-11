// Client data layer for the notification center (service/src/routes/notifications.ts).
// Reads go through useRpcQuery in the window: `useRpcQuery(api.notifications.list, {})`
// and `useRpcQuery(api.notifications.unreadCount, {})`. Writes are
// the awaited RPC mutations below, with a fresh clientMutationId per call. The
// history lives only in the encrypted business file.
import { rpcMutation } from "@/lib/rpc-client";
import { api, type RpcResult } from "@/lib/rpc-api";
import type { NotificationKind } from "@/shared/vocabularies";
import type { Link } from "@/shared/links";

/** A notification as notifications.list returns it. */
export type NotificationRecord = RpcResult<"notifications.list">[number];

/** Records a toast or the update alert (once per `dedupeKey`); returns its id. */
export const recordNotification = (input: {
  source: "toast" | "update";
  kind: NotificationKind;
  title: string;
  body?: string | null;
  actions?: Link[];
  dedupeKey?: string | null;
}) => rpcMutation(api.notifications.record, input);

/** Marks one notification read, or every unread one when `id` is left out. */
export const markNotificationsRead = (id?: string) =>
  rpcMutation(api.notifications.markRead, id ? { id } : {});

export const dismissNotification = (id: string) => rpcMutation(api.notifications.dismiss, { id });

export const clearNotifications = () => rpcMutation(api.notifications.clear);

/** Records each Needs attention item not recorded yet; returns how many were new. */
export const syncAttentionNotifications = () => rpcMutation(api.notifications.syncAttention);
