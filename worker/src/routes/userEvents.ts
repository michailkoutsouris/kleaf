import { eq } from "drizzle-orm";
import { userEvents } from "../db/schema";
import type { RpcHandler } from "./types";

// Active (non-dismissed) user events for the signed-in user, scoped to the
// current session where the event targets one. Port of convex/userEvents.listActive.
// The frontend (LiveSyncProvider) polls this for logout/role-change/invite toasts.
const listActive: RpcHandler = async ({ db, session }) => {
  const sessionId = session.sessionId ?? null;

  const rows = await db.select().from(userEvents).where(eq(userEvents.userId, session.userId));
  return rows
    .filter((e) => e.dismissedAt == null && (!e.sessionId || e.sessionId === sessionId))
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
    .map((e) => ({
      id: e.id,
      userId: e.userId,
      organizationId: e.organizationId ?? null,
      sessionId: e.sessionId ?? null,
      type: e.type,
      severity: e.severity,
      payload: e.payload ?? null,
      createdAt: e.createdAt,
      readAt: e.readAt ?? null,
      dismissedAt: e.dismissedAt ?? null,
    }));
};

export const userEventHandlers: Record<string, RpcHandler> = {
  "userEvents.listActive": listActive,
};
