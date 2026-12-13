// entities.deleteAnalyze: a dry run of a delete. It returns the dependent rows
// that block it, classified cascade (operational) or manual (financial or
// historical), so the window can say so before it deletes. The delete and its
// cascade happen in each entity's delete handler (which runs the guard with
// args.cascade). The record's type comes from its id, so every row delete can
// ask; a record without a guard has no dependents.
import { getTableName, type Table } from "drizzle-orm";

import { ENTITY_REGISTRY } from "../local/activity";
import { PUBLIC_ID_PREFIXES, safeNormalizePublicId } from "../lib/publicIds";
import { analyzeDelete } from "../local/deleteGuard";
import * as schema from "../local/schema";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";

// A public id's prefix names its table, and the table its History type.
const TYPE_BY_PREFIX = new Map<string, string>(
  Object.entries(PUBLIC_ID_PREFIXES).flatMap(([table, prefix]) => {
    const source = (schema as Record<string, unknown>)[table] as Table | undefined;
    const type = source && Object.values(ENTITY_REGISTRY).find((desc) => desc.table === getTableName(source))?.type;
    return type ? [[prefix, type] as const] : [];
  }),
);

const deleteAnalyze = defineHandler("entities.deleteAnalyze", async ({ db, args }) => {
  const id = safeNormalizePublicId(args.id) ?? args.id;
  const entityType = TYPE_BY_PREFIX.get(id.slice(0, id.indexOf("-"))) ?? "";
  return analyzeDelete(db, entityType, id);
});

export const deletesHandlers = {
  "entities.deleteAnalyze": deleteAnalyze,
} satisfies RpcTable<LocalRpcHandler>;
