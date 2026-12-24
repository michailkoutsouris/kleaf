// Operations → History RPCs on the business file: list the History log, and
// undo a logged change. The undo is a mutation (a fresh clientMutationId per
// submit, replayed on retry) attributed to the caller's change source.
import { ENTITY_TYPES } from "../../../src/shared/entity-types";
import { RECENT_LIST_DEFAULT } from "../../../src/shared/field-limits";
import { changeSourceAgent } from "../../../src/shared/agent-access";
import { matchesFields } from "../../../src/shared/search";
import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { asEntered } from "../local/entity-store";
import { analyzeReverse, applyReverse, isReversible } from "../local/reverse";
import { runMutation } from "../local/mutations";
import { activityLog } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";

const BULK_TYPES = Object.entries(ENTITY_TYPES).flatMap(([type, entry]) => ("changes" in entry ? [type] : []));

/** Each bulk change (`whole`) with the entries of the records it changed (`own`); the change's own entry has no record. */
const BULK_ENTRIES = sql`activity_log AS whole JOIN activity_log AS own ON own.client_mutation_id = whole.client_mutation_id AND own.entity_id IS NOT NULL`;

/**
 * The records' own entries of the bulk changes, and those of such a change's undo. The log leaves them
 * out: 300 of them would push the rest out of its newest entries, and the change's one line undoes them
 * all. The record's own history has its entry. Read from the indexes, so that a log of many such
 * entries lists as fast as one without.
 */
const ofBulkChanges = sql`
  SELECT own.rowid FROM ${BULK_ENTRIES} WHERE whole.entity_type IN ${BULK_TYPES}
  UNION ALL
  SELECT undo.rowid FROM ${BULK_ENTRIES} JOIN activity_log AS undo ON undo.client_mutation_id = 'reverse:' || own.id
  WHERE whole.entity_type IN ${BULK_TYPES} AND whole.reversed_at IS NOT NULL`;

const listActivity = defineHandler("activity.list", async ({ db, session, args }) => {
  const entityId = (args.entityId ?? "").trim();
  const rows = await db
    .select()
    .from(activityLog)
    .where(
      and(
        entityId ? eq(activityLog.entityId, entityId) : sql`rowid NOT IN (${ofBulkChanges})`,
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

/** How many of its records a bulk change's line unfolds. */
const BULK_ITEMS_SHOWN = 50;

/**
 * The records a bulk change changed, by their names then, with their values before and after: the first
 * ones, those `q` finds ahead of the rest. The change's own entry says how many there are.
 */
const listBulkItems = defineHandler("activity.listBulkItems", async ({ db, args }) => {
  const [whole] = await db.select().from(activityLog).where(and(eq(activityLog.id, args.id), inArray(activityLog.entityType, BULK_TYPES)));
  if (!whole?.clientMutationId) return [];
  const items = await db
    .select({ id: activityLog.entityId, name: activityLog.entityLabel, before: activityLog.before, after: activityLog.after })
    .from(activityLog)
    .where(and(eq(activityLog.clientMutationId, whole.clientMutationId), isNotNull(activityLog.entityId)))
    .orderBy(asEntered);
  const found = new Set(args.q ? items.filter(({ id, name }) => matchesFields([name, id], args.q!)) : []);
  return items.sort((l, r) => Number(found.has(r)) - Number(found.has(l))).slice(0, BULK_ITEMS_SHOWN);
});

/** The ids of the bulk changes of a record whose name or id has `q` in it, the newest first: their own entries name none of their records. */
const findBulkChanges = defineHandler("activity.findBulkChanges", async ({ db, args }) => {
  const changed = db.all<{ change: string; id: string; name: string | null }>(sql`
    SELECT whole.id AS change, own.entity_id AS id, own.entity_label AS name
    FROM ${BULK_ENTRIES} WHERE whole.entity_type IN ${BULK_TYPES} ORDER BY whole.rowid DESC`);
  return [...new Set(changed.filter(({ id, name }) => matchesFields([name, id], args.q)).map(({ change }) => change))];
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
  "activity.findBulkChanges": findBulkChanges,
  "activity.list": listActivity,
  "activity.listBulkItems": listBulkItems,
  "activity.reverseAnalyze": reverseAnalyze,
  "activity.reverse": reverse,
} satisfies RpcTable<LocalRpcHandler>;
