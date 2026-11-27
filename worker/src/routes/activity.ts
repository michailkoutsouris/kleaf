// Operations → History RPCs on the business file: list the History log, and
// undo a logged change. The undo is a mutation (a fresh clientMutationId per
// submit, replayed on retry) attributed to the caller's change source.
import { and, desc, eq, sql } from "drizzle-orm";
import { analyzeReverse, applyReverse, isReversible } from "../local/reverse";
import { runOrgMutation } from "../local/mutations";
import { activityLog } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler } from "./types";

// activity.list — newest-first page of the History log.
const listActivity: LocalRpcHandler = async ({ db, session, args }) => {
  const limit = Math.min(Math.max(Number(args?.limit ?? 150) || 150, 1), 300);
  // Optional per-entity filter (e.g. a single order's full history).
  const entityPublicId = String(args?.entityPublicId ?? "").trim();
  const rows = await db
    .select()
    .from(activityLog)
    .where(
      and(
        eq(activityLog.organizationId, session.organizationId),
        entityPublicId
          ? eq(activityLog.entityPublicId, entityPublicId)
          : undefined,
      ),
    )
    // Entries of one change share a millisecond: the last one written lists first.
    .orderBy(desc(activityLog.createdAt), sql`rowid DESC`)
    .limit(limit);

  return {
    entries: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      actorUserId: r.actorUserId,
      actorName: r.actorName,
      changeSource: r.changeSource,
      action: r.action,
      entityType: r.entityType,
      entityPublicId: r.entityPublicId,
      entityLabel: r.entityLabel,
      before: r.before,
      after: r.after,
      reversedAt: r.reversedAt,
      reversedByUserId: r.reversedByUserId,
      reversalOfId: r.reversalOfId,
      // Type-level eligibility for the Reverse action (the real dependency check
      // runs on demand via activity.reverseAnalyze).
      reversible: isReversible(r.entityType),
    })),
  };
};

// activity.reverseAnalyze — dry run: can this entry be reversed, and what blocks it?
const reverseAnalyze: LocalRpcHandler = async ({ db, session, args }) => {
  const id = String(args?.id ?? "").trim();
  if (!id) throw new HttpError(400, "Missing id");
  return analyzeReverse(db, session.organizationId, id);
};

// activity.reverse — apply the inverse. Returns a structured result so the
// client can render blockers; throws only on validation.
const reverse: LocalRpcHandler = async ({ pool, session, args }) => {
  const id = String(args?.id ?? "").trim();
  if (!id) throw new HttpError(400, "Missing id");
  return runOrgMutation(
    {
      pool,
      organizationId: session.organizationId,
      operationName: "activity.reverse",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
    },
    async ({ tx }) => ({
      result: applyReverse(tx, session.organizationId, id, session.changeSource),
      entityKinds: ["activity_log"],
    }),
  );
};

export const activityHandlers: Record<string, LocalRpcHandler> = {
  "activity.list": listActivity,
  "activity.reverseAnalyze": reverseAnalyze,
  "activity.reverse": reverse,
};
