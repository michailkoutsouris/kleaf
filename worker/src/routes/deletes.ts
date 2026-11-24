// entities.deleteAnalyze — dry-run a delete: returns the dependent rows that
// block it, classified cascade (operational) vs manual (financial/historical), so
// the client can pre-block + inform instead of optimistic-delete-then-revert. The
// actual delete + operational cascade happen in each entity's delete handler
// (which call guardDelete with args.cascade).
import { createPool } from "../db/client";
import { analyzeDelete, isGuardedEntity } from "../lib/deleteGuard";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

const deleteAnalyze: RpcHandler = async (ctx) => {
  const entityType = String(ctx.args?.entityType ?? "").trim();
  const id = String(ctx.args?.id ?? "").trim();
  if (!entityType || !id) throw new HttpError(400, "Missing entityType or id");
  if (!isGuardedEntity(entityType)) {
    return {
      entityType,
      publicId: id,
      blockers: [],
      cascadeable: [],
      manual: [],
      canDelete: true,
      canCascade: false,
    };
  }
  const pool = ctx.pool ?? createPool(ctx.env);
  return analyzeDelete(pool, ctx.session.organizationId, entityType, id);
};

export const deletesHandlers: Record<string, RpcHandler> = {
  "entities.deleteAnalyze": deleteAnalyze,
};
