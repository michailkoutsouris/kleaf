// Argument schemas for service/src/routes/notifications.ts. An action is kept as
// a link (src/shared/links.ts): a target and maybe a record id, never a route.
import { LINK_TARGETS } from "../../../src/shared/links";
import { NOTIFICATION_KINDS, RECORDED_NOTIFICATION_SOURCES } from "../../../src/shared/vocabularies";
import { NOTIFICATION_LIMITS as LIMITS } from "../../../src/shared/notification-limits";
import { mutationBase, noArgs, z } from "./common";
import type { RpcTable } from "../routes/types";

const action = z.object({ to: z.enum(LINK_TARGETS), id: z.string().min(1).max(64).optional() });

export const notificationsSchemas = {
  "notifications.list": noArgs,
  "notifications.unreadCount": noArgs,
  "notifications.record": z.object({
    ...mutationBase,
    source: z.enum(RECORDED_NOTIFICATION_SOURCES),
    kind: z.enum(NOTIFICATION_KINDS),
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
