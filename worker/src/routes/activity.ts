// Operations → History RPCs: list the activity log (any org member) and reverse
// a logged action (owner/admin only — gated here, stricter than the editor-level
// MUTATION_NAMES, so these are intentionally NOT in that set).
import { and, desc, eq } from "drizzle-orm";
import { createPool } from "../db/client";
import { MANAGE_ROLES } from "../lib/access";
import { descriptorFor } from "../lib/activity";
import { analyzeReverse, applyReverse } from "../lib/activityReverse";
import { activityLog } from "../db/schema";
import { HttpError } from "../session";
import type { RpcCtx, RpcHandler } from "./types";

const requireManager = (ctx: RpcCtx) => {
  if (!MANAGE_ROLES.has(ctx.session.role)) {
    throw new HttpError(403, "Only owners and admins can reverse actions");
  }
};

const poolFor = (ctx: RpcCtx) => ctx.pool ?? createPool(ctx.env);

// activity.list — newest-first page of the org's activity log. Any member.
const listActivity: RpcHandler = async (ctx) => {
  const limit = Math.min(Math.max(Number(ctx.args?.limit ?? 150) || 150, 1), 300);
  // Optional per-entity filter (e.g. a single order's full history).
  const entityPublicId = String(ctx.args?.entityPublicId ?? "").trim();
  const rows = await ctx.db
    .select()
    .from(activityLog)
    .where(
      and(
        eq(activityLog.organizationId, ctx.session.organizationId),
        entityPublicId
          ? eq(activityLog.entityPublicId, entityPublicId)
          : undefined,
      ),
    )
    .orderBy(desc(activityLog.createdAt))
    .limit(limit);

  return {
    entries: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      actorUserId: r.actorUserId,
      actorName: r.actorName,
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
      reversible: descriptorFor(r.entityType)?.reversible ?? false,
    })),
  };
};

// activity.reverseAnalyze — dry run: can this entry be reversed, and what blocks
// it? Owner/admin only.
const reverseAnalyze: RpcHandler = async (ctx) => {
  requireManager(ctx);
  const id = String(ctx.args?.id ?? "").trim();
  if (!id) throw new HttpError(400, "Missing id");
  return analyzeReverse(poolFor(ctx), ctx.session.organizationId, id);
};

// activity.reverse — apply the inverse. Owner/admin only. Returns a structured
// result (200) so the client can render blockers; throws only on auth/validation.
const reverse: RpcHandler = async (ctx) => {
  requireManager(ctx);
  const id = String(ctx.args?.id ?? "").trim();
  if (!id) throw new HttpError(400, "Missing id");
  return applyReverse(poolFor(ctx), ctx.session.organizationId, id, {
    userId: ctx.session.userId,
    name: ctx.session.user?.name ?? ctx.session.user?.email ?? null,
  });
};

export const activityHandlers: Record<string, RpcHandler> = {
  "activity.list": listActivity,
  "activity.reverseAnalyze": reverseAnalyze,
  "activity.reverse": reverse,
};
