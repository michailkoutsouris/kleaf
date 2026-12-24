// Operations → History RPCs on the business file: list the History log, and
// undo a logged change. The undo is a mutation (a fresh clientMutationId per
// submit, replayed on retry) attributed to the caller's change source.
import { RECENT_LIST_DEFAULT } from "../../../src/shared/field-limits";
import { changeSourceAgent } from "../../../src/shared/agent-access";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { analyzeReverse, applyReverse, isReversible } from "../local/reverse";
import { runMutation } from "../local/mutations";
import { activityLog } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";

const listActivity = defineHandler("activity.list", async ({ db, session, args }) => {
  const entityId = (args.entityId ?? "").trim();
  const rows = await db
    .select()
    .from(activityLog)
    .where(
      and(
        entityId
          ? eq(activityLog.entityId, entityId)
          : undefined,
        // No agent reaches a record's files, and these entries hold their names.
        changeSourceAgent(session.changeSource) === null ? undefined : ne(activityLog.entityType, "record_file"),
      ),
    )
    // Entries of one change share a millisecond: the last one written lists first.
    .orderBy(desc(activityLog.createdAt), sql`rowid DESC`)
    .limit(args.limit ?? RECENT_LIST_DEFAULT.activity);

  return {
    entries: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      changeSource: r.changeSource,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      entityLabel: r.entityLabel,
      before: r.before,
      after: r.after,
      reversedAt: r.reversedAt,
      reversalOfId: r.reversalOfId,
      // Type-level eligibility for the Reverse action (the real dependency check
      // runs on demand via activity.reverseAnalyze).
      reversible: isReversible(r.entityType) && r.reversible,
    })),
  };
});

const reverseAnalyze = defineHandler("activity.reverseAnalyze", async ({ db, args }) => {
  const id = (args?.id ?? "").trim();
  if (!id) throw new HttpError(400, "Missing id");
  return analyzeReverse(db, id);
});

// Returns a structured result so the window can show blockers; throws only on validation.
const reverse = defineHandler("activity.reverse", async ({ pool, session, args }) => {
  const id = (args?.id ?? "").trim();
  if (!id) throw new HttpError(400, "Missing id");
  return runMutation({ pool, args },
    async ({ tx }) => ({
      result: applyReverse(tx, id, session.changeSource),
    }),
  );
});

export const activityHandlers = {
  "activity.list": listActivity,
  "activity.reverseAnalyze": reverseAnalyze,
  "activity.reverse": reverse,
} satisfies RpcTable<LocalRpcHandler>;
