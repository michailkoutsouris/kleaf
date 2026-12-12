// History on a business file. There are no users, so each entry records its
// change source (the desktop app, the browser view or a named agent) instead.
import { activityLabel, toSnakeRow, type ActivityAction } from "../lib/activity";
import type { LocalSession } from "../routes/types";
import type { EntityType } from "../../../src/shared/entity-types";
import type { LocalDb } from "./database";
import { activityLog } from "./schema";

/**
 * Logs a create/update/delete from inside a mutation handler. Idempotent on
 * (clientMutationId, entity, action). It writes in the change's
 * own transaction and a failure throws, so no change is saved without the
 * History entry that can undo it (as imports.ts writes its summary entry).
 */
export async function logEntityActivity(
  ctx: { db: LocalDb; session: LocalSession; args: Record<string, any> },
  input: {
    action: Exclude<ActivityAction, "reverse">;
    entityType: EntityType;
    before?: Record<string, any> | null;
    after?: Record<string, any> | null;
  },
): Promise<void> {
  const row = input.after ?? input.before ?? null;
  const entityLabel = activityLabel(input.entityType, row) || null;
  const [written] = await ctx.db
    .insert(activityLog)
    .values({
      createdAt: Date.now(),
      changeSource: ctx.session.changeSource,
      action: input.action,
      entityType: input.entityType,
      entityPublicId: row?.publicId ?? null,
      entityLabel,
      before: toSnakeRow(input.before),
      after: toSnakeRow(input.after),
      clientMutationId: ctx.args?.clientMutationId || null,
    })
    .onConflictDoNothing()
    .returning({ id: activityLog.id });
  if (written) ctx.session.logged?.push({ id: written.id, action: input.action, entityType: input.entityType, entityLabel });
}
