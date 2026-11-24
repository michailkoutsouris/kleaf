import { and, eq } from "drizzle-orm";
import { createPool } from "../db/client";
import { bugReports, featureRequests } from "../db/schema";
import { toOptionalString } from "../lib/normalize";
import { buildCreateSyncFields } from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import { lockMutationResources } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

const submitFeatureRequest: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const title = String(args.title ?? "").trim();
  if (!title) throw new HttpError(400, "Title is required");
  const priority = String(args.priority ?? "medium");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "feedback.submitFeatureRequest",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        const identity = String(args.syncId ?? args.clientMutationId);
        await lockMutationResources(tx, [
          { table: "feature_requests", publicId: identity },
        ]);
        if (args.syncId) {
          const existing = (
            await tx
              .select({ id: featureRequests.id })
              .from(featureRequests)
              .where(
                and(
                  eq(featureRequests.organizationId, orgId),
                  eq(featureRequests.syncId, String(args.syncId)),
                ),
              )
              .limit(1)
          )[0];
          if (existing) {
            return {
              result: existing.id,
              entityKinds: ["featureRequests"],
              touchedSyncIds: [String(args.syncId)],
            };
          }
        }
        const now = Date.now();
        const inserted = (
          await tx
            .insert(featureRequests)
            .values({
              organizationId: orgId,
              userId,
              title,
              description: toOptionalString(args.description),
              status: "open",
              priority,
              createdAt: now,
              ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
            })
            .returning({ id: featureRequests.id })
        )[0];
        return {
          result: inserted.id,
          entityKinds: ["featureRequests"],
          touchedSyncIds: [String(args.syncId ?? inserted.id)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const listFeatureRequests: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(featureRequests).where(eq(featureRequests.organizationId, session.organizationId));
  return rows.filter((r) => r.deletedAt == null).sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
};

const submitBugReport: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const title = String(args.title ?? "").trim();
  if (!title) throw new HttpError(400, "Title is required");
  const severity = String(args.severity ?? "medium");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "feedback.submitBugReport",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        const identity = String(args.syncId ?? args.clientMutationId);
        await lockMutationResources(tx, [
          { table: "bug_reports", publicId: identity },
        ]);
        if (args.syncId) {
          const existing = (
            await tx
              .select({ id: bugReports.id })
              .from(bugReports)
              .where(
                and(
                  eq(bugReports.organizationId, orgId),
                  eq(bugReports.syncId, String(args.syncId)),
                ),
              )
              .limit(1)
          )[0];
          if (existing) {
            return {
              result: existing.id,
              entityKinds: ["bugReports"],
              touchedSyncIds: [String(args.syncId)],
            };
          }
        }
        const now = Date.now();
        const inserted = (
          await tx
            .insert(bugReports)
            .values({
              organizationId: orgId,
              userId,
              title,
              description: toOptionalString(args.description),
              status: "open",
              severity,
              createdAt: now,
              ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
            })
            .returning({ id: bugReports.id })
        )[0];
        return {
          result: inserted.id,
          entityKinds: ["bugReports"],
          touchedSyncIds: [String(args.syncId ?? inserted.id)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const listBugReports: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(bugReports).where(eq(bugReports.organizationId, session.organizationId));
  return rows.filter((r) => r.deletedAt == null).sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
};

export const feedbackHandlers: Record<string, RpcHandler> = {
  "feedback.submitFeatureRequest": submitFeatureRequest,
  "feedback.listFeatureRequests": listFeatureRequests,
  "feedback.submitBugReport": submitBugReport,
  "feedback.listBugReports": listBugReports,
};

export const feedbackMutations = [
  "feedback.submitFeatureRequest",
  "feedback.submitBugReport",
];
