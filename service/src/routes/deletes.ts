// entities.deleteAnalyze: a dry run of a delete. It returns the dependent rows
// that block it, classified cascade (operational) or manual (financial or
// historical), so the window can say so before it deletes. The delete and its
// cascade happen in each entity's delete handler (which runs the guard with
// args.cascade). Entity types outside the guard's allow-list have no dependents.
import { analyzeDelete } from "../local/deleteGuard";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";

const deleteAnalyze = defineHandler("entities.deleteAnalyze", async ({ db, args }) => {
  const entityType = String(args.entityType ?? "").trim();
  const id = String(args.id ?? "").trim();
  if (!entityType || !id) throw new HttpError(400, "Missing entityType or id");
  return analyzeDelete(db, entityType, id);
});

export const deletesHandlers = {
  "entities.deleteAnalyze": deleteAnalyze,
} satisfies RpcTable<LocalRpcHandler>;
