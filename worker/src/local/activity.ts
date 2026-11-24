// History on a business file: the SQLite counterpart of logEntityActivity in
// ../lib/activity.ts. There are no users, so each entry records its change
// source (the desktop app, the browser view or a named agent) instead.
import { activityLabel, toSnakeRow, type ActivityAction } from "../lib/activity";
import type { LocalSession } from "../routes/types";
import type { LocalDb } from "./database";
import { activityLog } from "./schema";

/**
 * Logs a create/update/delete from inside a mutation handler. Idempotent on
 * (organization, clientMutationId, entity, action); best-effort like the
 * Postgres logger, so a logging failure never breaks the change it records.
 */
export async function logEntityActivity(
  ctx: { db: LocalDb; session: LocalSession; args: Record<string, any> },
  input: {
    action: Exclude<ActivityAction, "reverse">;
    entityType: string;
    before?: Record<string, any> | null;
    after?: Record<string, any> | null;
  },
): Promise<void> {
  const row = input.after ?? input.before ?? null;
  try {
    await ctx.db
      .insert(activityLog)
      .values({
        organizationId: ctx.session.organizationId,
        createdAt: Date.now(),
        changeSource: ctx.session.changeSource,
        action: input.action,
        entityType: input.entityType,
        entityPublicId: row?.publicId ?? null,
        entityLabel: activityLabel(input.entityType, row) || null,
        before: toSnakeRow(input.before),
        after: toSnakeRow(input.after),
        clientMutationId: ctx.args?.clientMutationId || null,
      })
      .onConflictDoNothing();
  } catch (err) {
    console.error("[activity] logEntityActivity failed:", err);
  }
}
