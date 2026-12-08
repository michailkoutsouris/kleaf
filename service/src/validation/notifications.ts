// Argument schemas for service/src/routes/notifications.ts. An action is kept as
// a descriptor only: a label and an in-app route (a path, never a URL).
import { NOTIFICATION_LIMITS as LIMITS } from "../../../src/shared/notification-limits";
import { mutationBase, noArgs, z } from "./common";
import type { RpcTable } from "../routes/types";

const action = z.object({
  label: z.string().min(1).max(LIMITS.actionLabel),
  to: z.string().max(LIMITS.route).refine((path) => /^\/(?!\/)/.test(path) && !/[\\\p{Cc}]/u.test(path), "Expected an in-app route"),
});

export const notificationsSchemas = {
  "notifications.list": noArgs,
  "notifications.unreadCount": noArgs,
  "notifications.record": z.object({
    ...mutationBase,
    source: z.enum(["toast", "update"]),
    kind: z.enum(["success", "error", "warning", "info"]),
    title: z.string().min(1).max(LIMITS.title),
    body: z.string().max(LIMITS.body).optional().nullable(),
    actions: z.array(action).max(LIMITS.actions).optional(),
    dedupeKey: z.string().min(1).max(200)
      .refine((key) => !key.startsWith("attention:"), "Reserved notification key")
      .optional().nullable(),
  }),
  "notifications.markRead": z.object({ ...mutationBase, id: z.string().min(1).max(64).optional() }),
  "notifications.dismiss": z.object({ ...mutationBase, id: z.string().min(1).max(64) }),
  "notifications.clear": z.object(mutationBase),
  "notifications.syncAttention": z.object(mutationBase),
} satisfies RpcTable<z.ZodTypeAny>;
