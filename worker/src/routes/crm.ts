// CRM-lite (Tier 2 #4): leads pipeline + per-lead activity timeline.
//
//  - Fixed pipeline: new → contacted → offer → won | lost. Stage changes are
//    auto-logged on the lead's timeline; won/lost stamp their timestamps.
//  - `crm.convertLead` turns a won-worthy lead into a real CUSTOMER through
//    the existing customers handler (org-scoping/receipts/History for free)
//    and links it; idempotent — an already-linked lead returns its customer.
//  - `nextFollowUpAt` powers the 'followups_due' alert digest (T6 schedule
//    engine): open leads whose follow-up date is today or past.
import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  customers,
  leadActivities,
  leads,
  type Lead,
  type LeadActivity,
} from "../db/schema";
import { logEntityActivity } from "../lib/activity";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

export const LEAD_STAGES = ["new", "contacted", "offer", "won", "lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
const STAGES: ReadonlySet<string> = new Set(LEAD_STAGES);
const ACTIVITY_KINDS: ReadonlySet<string> = new Set(["note", "call", "email", "meeting", "stage_change"]);

function leadResponse(row: Lead) {
  return {
    id: row.publicId,
    title: row.title,
    contactName: row.contactName,
    companyName: row.companyName,
    phone: row.phone,
    email: row.email,
    source: row.source,
    stage: row.stage as LeadStage,
    valueEstimate: row.valueEstimate == null ? null : Number(row.valueEstimate),
    customerId: row.customerPublicId,
    quoteId: row.quotePublicId,
    nextFollowUpAt: row.nextFollowUpAt,
    wonAt: row.wonAt,
    lostAt: row.lostAt,
    lostReason: row.lostReason,
    notes: row.notes,
    version: row.version ?? 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function activityResponse(row: LeadActivity) {
  return {
    id: row.publicId,
    leadId: row.leadPublicId,
    kind: row.kind,
    body: row.body,
    happenedAt: row.happenedAt,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    version: row.version ?? 1,
  };
}

async function findLead(db: Db, orgId: string, publicId: string) {
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.organizationId, orgId), eq(leads.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
}

async function insertActivity(
  db: Db,
  orgId: string,
  userId: string,
  leadPublicId: string,
  kind: string,
  body: string | null,
  happenedAt = Date.now(),
) {
  const now = Date.now();
  const publicId = await allocatePublicId("leadActivities", async (candidate) => {
    const rows = await db.select({ id: leadActivities.id }).from(leadActivities).where(and(
      eq(leadActivities.organizationId, orgId),
      eq(leadActivities.publicId, candidate),
    )).limit(1);
    return rows.length > 0;
  });
  await db.insert(leadActivities).values({
    organizationId: orgId,
    publicId,
    leadPublicId,
    kind,
    body,
    happenedAt,
    createdByUserId: userId,
    createdAt: now,
    ...buildCreateSyncFields({ now, userId }),
  });
  const rows = await db.select().from(leadActivities).where(and(
    eq(leadActivities.organizationId, orgId),
    eq(leadActivities.publicId, publicId),
  )).limit(1);
  return rows[0]!;
}

/** Open leads whose follow-up date is due (exported for the alert digest). */
export async function listDueFollowUps(db: Db, orgId: string, onOrBefore: string) {
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.organizationId, orgId), isNull(leads.deletedAt)));
  return rows
    .filter(
      (l) =>
        !["won", "lost"].includes(l.stage) &&
        l.nextFollowUpAt != null &&
        l.nextFollowUpAt <= onOrBefore,
    )
    .sort((a, b) => (a.nextFollowUpAt ?? "").localeCompare(b.nextFollowUpAt ?? ""))
    .map(leadResponse);
}

// ── handlers ─────────────────────────────────────────────────────────────────

const listLeads: RpcHandler = async ({ db, session, args }) => {
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.organizationId, session.organizationId), isNull(leads.deletedAt)));
  const stage = typeof args.stage === "string" && STAGES.has(args.stage) ? args.stage : null;
  return rows
    .filter((l) => !stage || l.stage === stage)
    .sort((a, b) => Number(b.updatedAt ?? b.createdAt) - Number(a.updatedAt ?? a.createdAt))
    .map(leadResponse);
};

const listActivities: RpcHandler = async ({ db, session, args }) => {
  const leadId = safeNormalizePublicId(args.leadId);
  if (!leadId) throw new HttpError(400, "A lead is required");
  const rows = await db
    .select()
    .from(leadActivities)
    .where(
      and(
        eq(leadActivities.organizationId, session.organizationId),
        eq(leadActivities.leadPublicId, leadId),
        isNull(leadActivities.deletedAt),
      ),
    );
  return rows.sort((a, b) => b.happenedAt - a.happenedAt).map(activityResponse);
};

const upsertLead: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const title = String(args.title ?? "").trim();
  if (!title) throw new HttpError(400, "A lead title is required");
  const value = args.valueEstimate == null || args.valueEstimate === "" ? null : Number(args.valueEstimate);
  if (value != null && (!Number.isFinite(value) || value < 0)) {
    throw new HttpError(400, "The value estimate must be zero or a positive amount");
  }
  const customerPublicId = args.customerId
    ? safeNormalizePublicId(args.customerId)
    : null;
  if (args.customerId && !customerPublicId) {
    throw new HttpError(400, "The selected customer is invalid");
  }
  const fields = {
    title,
    ...(args.customerId !== undefined ? { customerPublicId } : {}),
    contactName: String(args.contactName ?? "").trim() || null,
    companyName: String(args.companyName ?? "").trim() || null,
    phone: String(args.phone ?? "").trim() || null,
    email: String(args.email ?? "").trim() || null,
    source: String(args.source ?? "").trim() || null,
    valueEstimate: value,
    nextFollowUpAt:
      typeof args.nextFollowUpAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.nextFollowUpAt)
        ? args.nextFollowUpAt
        : null,
    notes: String(args.notes ?? "").trim() || null,
  };
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "crm.upsertLead",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: args.id ? "optional" : "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
        await lockMutationResources(tx, [
          { table: "leads", publicId: requestedId ?? String(args.syncId ?? args.clientMutationId) },
          ...(customerPublicId ? [{ table: "customers", publicId: customerPublicId }] : []),
        ]);
        if (customerPublicId) {
          const linkedCustomers = await tx.select({ publicId: customers.publicId }).from(customers).where(and(
            eq(customers.organizationId, orgId),
            eq(customers.publicId, customerPublicId),
            isNull(customers.deletedAt),
          )).limit(1);
          if (!linkedCustomers[0]) throw new HttpError(400, "The selected customer was not found");
        }
        const existing = requestedId ? await findLead(tx, orgId, requestedId) : null;
        if (requestedId && (!existing || existing.deletedAt != null)) throw new HttpError(404, "Lead not found");
        const now = Date.now();
        const publicId = existing?.publicId ?? await allocatePublicId("leads", async (candidate) =>
          (await findLead(tx, orgId, candidate)) !== null,
        );
        if (existing) {
          const updated = await tx.update(leads).set({
            ...fields,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(leads.version),
          }).where(and(
            eq(leads.organizationId, orgId),
            eq(leads.id, existing.id),
            isNull(leads.deletedAt),
            ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
          )).returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findLead(tx, orgId, publicId),
              safeCurrent: (current) => leadResponse(current),
            });
          }
        } else {
          await tx.insert(leads).values({
            organizationId: orgId,
            publicId,
            ...fields,
            stage: "new",
            createdByUserId: userId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
          });
        }
        const saved = (await findLead(tx, orgId, publicId))!;
        const result = leadResponse(saved);
        await logEntityActivity(
          { db: tx, session, args },
          existing
            ? { action: "update", entityType: "lead", before: existing, after: saved }
            : { action: "create", entityType: "lead", before: null, after: saved },
        );
        return {
          result,
          entityKinds: ["leads"],
          touchedSyncIds: [String(saved.syncId ?? publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const updateLeadStage: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  const stage = String(args.stage ?? "");
  if (!STAGES.has(stage)) throw new HttpError(400, "Unknown pipeline stage");
  if (!id) throw new HttpError(400, "A lead is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "crm.updateLeadStage",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "leads", publicId: id }]);
        const existing = await findLead(tx, orgId, id);
        if (!existing || existing.deletedAt != null) throw new HttpError(404, "Lead not found");
        if (stage !== existing.stage) {
          const now = Date.now();
          const updated = await tx.update(leads).set({
            stage,
            wonAt: stage === "won" ? now : null,
            lostAt: stage === "lost" ? now : null,
            lostReason: stage === "lost" ? String(args.lostReason ?? "").trim() || null : null,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(leads.version),
          }).where(and(
            eq(leads.organizationId, orgId),
            eq(leads.id, existing.id),
            isNull(leads.deletedAt),
            ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
          )).returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findLead(tx, orgId, id),
              safeCurrent: (current) => leadResponse(current),
            });
          }
          await insertActivity(tx, orgId, userId, existing.publicId, "stage_change", `${existing.stage} → ${stage}`);
        } else if (expectedVersion != null && Number(existing.version ?? 1) !== expectedVersion) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => findLead(tx, orgId, id),
            safeCurrent: (current) => leadResponse(current),
          });
        }
        const saved = (await findLead(tx, orgId, existing.publicId))!;
        const result = leadResponse(saved);
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "lead", before: existing, after: saved },
        );
        return {
          result,
          entityKinds: ["leads", "leadActivities"],
          touchedSyncIds: [String(saved.syncId ?? saved.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const addActivity: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const leadId = safeNormalizePublicId(args.leadId);
  const kind = String(args.kind ?? "note");
  if (!ACTIVITY_KINDS.has(kind) || kind === "stage_change") {
    throw new HttpError(400, "Activity kind must be note, call, email or meeting");
  }
  const body = String(args.body ?? "").trim();
  if (!body) throw new HttpError(400, "The activity needs a description");
  if (!leadId) throw new HttpError(400, "A lead is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "crm.addActivity",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "leads", publicId: leadId }]);
        const lead = await findLead(tx, orgId, leadId);
        if (!lead || lead.deletedAt != null) throw new HttpError(404, "Lead not found");
        const now = Date.now();
        const bumped = await tx.update(leads).set({
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(leads.version),
        }).where(and(
          eq(leads.organizationId, orgId),
          eq(leads.id, lead.id),
          isNull(leads.deletedAt),
          ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: bumped,
            expectedVersion,
            loadCurrent: () => findLead(tx, orgId, leadId),
            safeCurrent: (current) => leadResponse(current),
          });
        }
        const activity = await insertActivity(
          tx,
          orgId,
          userId,
          lead.publicId,
          kind,
          body,
          Number(args.happenedAt) || now,
        );
        await logEntityActivity(
          { db: tx, session, args },
          { action: "create", entityType: "lead_activity", before: null, after: activity },
        );
        return {
          result: activityResponse(activity),
          entityKinds: ["leads", "leadActivities"],
          touchedSyncIds: [String(lead.syncId ?? lead.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

/** Convert a lead into a customer atomically with the lead linkage. */
const convertLead: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A lead is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "crm.convertLead",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "leads", publicId: id }]);
        const lead = await findLead(tx, orgId, id);
        if (!lead || lead.deletedAt != null) throw new HttpError(404, "Lead not found");
        let customerId = lead.customerPublicId;
        let createdCustomer: typeof customers.$inferSelect | null = null;
        if (customerId) {
          await lockMutationResources(tx, [{ table: "customers", publicId: customerId }]);
          const existingCustomer = await tx.select().from(customers).where(and(
            eq(customers.organizationId, orgId),
            eq(customers.publicId, customerId),
            isNull(customers.deletedAt),
          )).limit(1);
          if (!existingCustomer[0]) throw new HttpError(409, "The linked customer no longer exists");
        } else {
          customerId = await allocatePublicId("customers", async (candidate) =>
            (await tx.select({ id: customers.id }).from(customers).where(and(
              eq(customers.organizationId, orgId),
              eq(customers.publicId, candidate),
            )).limit(1)).length > 0,
          );
          await lockMutationResources(tx, [{ table: "customers", publicId: customerId }]);
          const now = Date.now();
          const inserted = await tx.insert(customers).values({
            organizationId: orgId,
            publicId: customerId,
            customerType: lead.companyName ? "business" : "individual",
            fullName: lead.contactName || lead.companyName || lead.title,
            companyName: lead.companyName,
            phone: lead.phone,
            email: lead.email,
            country: "GRC",
            customerSegment: "new",
            preferredContactMethod: "phone",
            marketingConsent: false,
            notes: `CRM lead: ${lead.title}`,
            totalPurchases: 0,
            totalVisits: 0,
            averagePurchaseValue: 0,
            isActive: true,
            createdByUserId: userId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: customerId }),
          }).returning();
          createdCustomer = inserted[0] ?? null;
          if (!createdCustomer) throw new HttpError(500, "Could not create the customer");
          await logEntityActivity(
            { db: tx, session, args },
            { action: "create", entityType: "customer", before: null, after: createdCustomer },
          );
        }
        const now = Date.now();
        const updated = await tx.update(leads).set({
          customerPublicId: customerId,
          stage: "won",
          wonAt: lead.wonAt ?? now,
          lostAt: null,
          lostReason: null,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(leads.version),
        }).where(and(
          eq(leads.organizationId, orgId),
          eq(leads.id, lead.id),
          isNull(leads.deletedAt),
          ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findLead(tx, orgId, id),
            safeCurrent: (current) => leadResponse(current),
          });
        }
        if (lead.stage !== "won") {
          await insertActivity(tx, orgId, userId, lead.publicId, "stage_change", `${lead.stage} → won (converted)`);
        }
        const saved = (await findLead(tx, orgId, lead.publicId))!;
        const result = { ...leadResponse(saved), customerId };
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "lead", before: lead, after: saved },
        );
        return {
          result,
          entityKinds: ["leads", "leadActivities", "customers"],
          touchedSyncIds: [String(saved.syncId ?? saved.publicId), customerId],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteLead: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A lead is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "crm.deleteLead",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "leads", publicId: id }]);
        const existing = await findLead(tx, orgId, id);
        if (!existing || existing.deletedAt != null) {
          return {
            result: { success: true },
            entityKinds: ["leads", "leadActivities"],
            touchedSyncIds: [String(args.syncId ?? args.id)],
          };
        }
        const activities = await tx.select().from(leadActivities).where(and(
          eq(leadActivities.organizationId, orgId),
          eq(leadActivities.leadPublicId, existing.publicId),
          isNull(leadActivities.deletedAt),
        ));
        await lockMutationResources(tx, activities.map((activity) => ({
          table: "lead_activities",
          publicId: activity.publicId,
        })));
        const now = Date.now();
        await tx.update(leadActivities).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(leadActivities.version),
        }).where(and(
          eq(leadActivities.organizationId, orgId),
          eq(leadActivities.leadPublicId, existing.publicId),
          isNull(leadActivities.deletedAt),
        ));
        const deleted = await tx.update(leads).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(leads.version),
        }).where(and(
          eq(leads.organizationId, orgId),
          eq(leads.id, existing.id),
          isNull(leads.deletedAt),
          ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: deleted,
            expectedVersion,
            loadCurrent: () => findLead(tx, orgId, id),
            safeCurrent: (current) => leadResponse(current),
          });
        }
        await logEntityActivity(
          { db: tx, session, args },
          { action: "delete", entityType: "lead", before: existing, after: null },
        );
        return {
          result: { success: true },
          entityKinds: ["leads", "leadActivities"],
          touchedSyncIds: [String(existing.syncId ?? args.id)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const crmHandlers: Record<string, RpcHandler> = {
  "crm.listLeads": listLeads,
  "crm.listActivities": listActivities,
  "crm.upsertLead": upsertLead,
  "crm.updateLeadStage": updateLeadStage,
  "crm.addActivity": addActivity,
  "crm.convertLead": convertLead,
  "crm.deleteLead": deleteLead,
};

export const crmMutations = [
  "crm.upsertLead",
  "crm.updateLeadStage",
  "crm.addActivity",
  "crm.convertLead",
  "crm.deleteLead",
];
