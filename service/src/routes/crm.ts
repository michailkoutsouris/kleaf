// CRM-lite (Tier 2 #4): leads pipeline + per-lead activity timeline.
//
//  - Fixed pipeline: new → contacted → offer → won | lost. Stage changes are
//    auto-logged on the lead's timeline; won/lost stamp their timestamps.
//  - `crm.convertLead` turns a won-worthy lead into a real CUSTOMER through
//    the existing customers handler (org-scoping/receipts/History for free)
//    and links it; idempotent — an already-linked lead returns its customer.
//  - `nextFollowUpAt` drives the due follow-ups (`crm.listDueFollowUps`):
//    open leads whose follow-up date is on or before a given day.
import { and, eq, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { customers, leadActivities, leads, type Lead, type LeadActivity } from "../local/schema";
import { HttpError } from "../session";
import { readBusinessCountry } from "./settings";
import type { LocalRpcHandler as RpcHandler } from "./types";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { CLOSED_LEAD_STAGES, LEAD_STAGES, LOGGED_LEAD_ACTIVITY_KINDS, type LeadStage } from "../../../src/shared/vocabularies";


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
    createdAt: row.createdAt,
    version: row.version ?? 1,
  };
}

async function findLead(db: Db, publicId: string) {
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.publicId, publicId)))
    .limit(1);
  return rows[0] ?? null;
}

async function insertActivity(
  db: Db,
  leadPublicId: string,
  kind: string,
  body: string | null,
  happenedAt = Date.now(),
) {
  const now = Date.now();
  const publicId = await allocatePublicId("leadActivities", async (candidate) => {
    const rows = await db.select({ id: leadActivities.id }).from(leadActivities).where(and(
      eq(leadActivities.publicId, candidate),
    )).limit(1);
    return rows.length > 0;
  });
  await db.insert(leadActivities).values({
    publicId,
    leadPublicId,
    kind,
    body,
    happenedAt,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
  });
  const rows = await db.select().from(leadActivities).where(and(
    eq(leadActivities.publicId, publicId),
  )).limit(1);
  return rows[0]!;
}

/** Open leads whose next follow-up falls on or before `onOrBefore` (YYYY-MM-DD), soonest first. */
export async function listDueFollowUps(db: Db, onOrBefore: string) {
  const rows = await db
    .select()
    .from(leads)
    .where(and(isNull(leads.deletedAt)));
  return rows
    .filter(
      (l) =>
        !CLOSED_LEAD_STAGES.includes(l.stage as LeadStage) &&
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
    .where(and(isNull(leads.deletedAt)));
  const stage = isEnumValue(LEAD_STAGES, args.stage) ? args.stage : null;
  return rows
    .filter((l) => !stage || l.stage === stage)
    .sort((a, b) => Number(b.updatedAt ?? b.createdAt) - Number(a.updatedAt ?? a.createdAt))
    .map(leadResponse);
};

const listDueFollowUpsHandler: RpcHandler = async ({ db, session, args }) =>
  listDueFollowUps(db, String(args.onOrBefore));

const listActivities: RpcHandler = async ({ db, session, args }) => {
  const leadId = safeNormalizePublicId(args.leadId);
  if (!leadId) throw new HttpError(400, "A lead is required");
  const rows = await db
    .select()
    .from(leadActivities)
    .where(
      and(
        eq(leadActivities.leadPublicId, leadId),
        isNull(leadActivities.deletedAt),
      ),
    );
  return rows.sort((a, b) => b.happenedAt - a.happenedAt).map(activityResponse);
};

const upsertLead: RpcHandler = async ({ pool, session, args }) => {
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
  return await runMutation(
    {
      pool,
      operationName: "crm.upsertLead",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: args.id ? "optional" : "not-applicable",
    },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      if (customerPublicId) {
        const linkedCustomers = await tx.select({ publicId: customers.publicId }).from(customers).where(and(
          eq(customers.publicId, customerPublicId),
          isNull(customers.deletedAt),
        )).limit(1);
        if (!linkedCustomers[0]) throw new HttpError(400, "The selected customer was not found");
      }
      const existing = requestedId ? await findLead(tx, requestedId) : null;
      if (requestedId && (!existing || existing.deletedAt != null)) throw new HttpError(404, "Lead not found");
      const now = Date.now();
      const publicId = existing?.publicId ?? await allocatePublicId("leads", async (candidate) =>
        (await findLead(tx, candidate)) !== null,
      );
      if (existing) {
        const updated = await tx.update(leads).set({
          ...fields,
          updatedAt: now,
          version: atomicVersionIncrement(leads.version),
        }).where(and(
          eq(leads.id, existing.id),
          isNull(leads.deletedAt),
          ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findLead(tx, publicId),
            safeCurrent: (current) => leadResponse(current),
          });
        }
      } else {
        await tx.insert(leads).values({
          publicId,
          ...fields,
          stage: "new",
          createdAt: now,
          ...buildCreateSyncFields({ now }),
        });
      }
      const saved = (await findLead(tx, publicId))!;
      const result = leadResponse(saved);
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "lead", before: existing, after: saved }
          : { action: "create", entityType: "lead", before: null, after: saved },
      );
      return {
        result,
      };
    },
  );
};

const updateLeadStage: RpcHandler = async ({ pool, session, args }) => {
  const id = safeNormalizePublicId(args.id);
  const stage = String(args.stage ?? "");
  if (!isEnumValue(LEAD_STAGES, stage)) throw new HttpError(400, "Unknown pipeline stage");
  if (!id) throw new HttpError(400, "A lead is required");
  return await runMutation(
    {
      pool,
      operationName: "crm.updateLeadStage",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const existing = await findLead(tx, id);
      if (!existing || existing.deletedAt != null) throw new HttpError(404, "Lead not found");
      if (stage !== existing.stage) {
        const now = Date.now();
        const updated = await tx.update(leads).set({
          stage,
          wonAt: stage === "won" ? now : null,
          lostAt: stage === "lost" ? now : null,
          lostReason: stage === "lost" ? String(args.lostReason ?? "").trim() || null : null,
          updatedAt: now,
          version: atomicVersionIncrement(leads.version),
        }).where(and(
          eq(leads.id, existing.id),
          isNull(leads.deletedAt),
          ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findLead(tx, id),
            safeCurrent: (current) => leadResponse(current),
          });
        }
        await insertActivity(tx, existing.publicId, "stage_change", `${existing.stage} → ${stage}`);
      } else if (expectedVersion != null && Number(existing.version ?? 1) !== expectedVersion) {
        await resolveConditionalWrite({
          updated: [],
          expectedVersion,
          loadCurrent: () => findLead(tx, id),
          safeCurrent: (current) => leadResponse(current),
        });
      }
      const saved = (await findLead(tx, existing.publicId))!;
      const result = leadResponse(saved);
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "lead", before: existing, after: saved },
      );
      return {
        result,
      };
    },
  );
};

const addActivity: RpcHandler = async ({ pool, session, args }) => {
  const leadId = safeNormalizePublicId(args.leadId);
  const kind = String(args.kind ?? "note");
  if (!(LOGGED_LEAD_ACTIVITY_KINDS as readonly string[]).includes(kind)) {
    throw new HttpError(400, "Activity kind must be note, call, email or meeting");
  }
  const body = String(args.body ?? "").trim();
  if (!body) throw new HttpError(400, "The activity needs a description");
  if (!leadId) throw new HttpError(400, "A lead is required");
  return await runMutation(
    {
      pool,
      operationName: "crm.addActivity",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const lead = await findLead(tx, leadId);
      if (!lead || lead.deletedAt != null) throw new HttpError(404, "Lead not found");
      const now = Date.now();
      const bumped = await tx.update(leads).set({
        updatedAt: now,
        version: atomicVersionIncrement(leads.version),
      }).where(and(
        eq(leads.id, lead.id),
        isNull(leads.deletedAt),
        ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
      )).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: bumped,
          expectedVersion,
          loadCurrent: () => findLead(tx, leadId),
          safeCurrent: (current) => leadResponse(current),
        });
      }
      const activity = await insertActivity(
        tx,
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
      };
    },
  );
};

/** Convert a lead into a customer atomically with the lead linkage. */
const convertLead: RpcHandler = async ({ pool, session, args }) => {
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A lead is required");
  return await runMutation(
    {
      pool,
      operationName: "crm.convertLead",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const lead = await findLead(tx, id);
      if (!lead || lead.deletedAt != null) throw new HttpError(404, "Lead not found");
      let customerId = lead.customerPublicId;
      let createdCustomer: typeof customers.$inferSelect | null = null;
      if (customerId) {
        const existingCustomer = await tx.select().from(customers).where(and(
          eq(customers.publicId, customerId),
          isNull(customers.deletedAt),
        )).limit(1);
        if (!existingCustomer[0]) throw new HttpError(409, "The linked customer no longer exists");
      } else {
        customerId = await allocatePublicId("customers", async (candidate) =>
          (await tx.select({ id: customers.id }).from(customers).where(and(
            eq(customers.publicId, candidate),
          )).limit(1)).length > 0,
        );
        const now = Date.now();
        const inserted = await tx.insert(customers).values({
          publicId: customerId,
          customerType: lead.companyName ? "business" : "individual",
          fullName: lead.contactName || lead.companyName || lead.title,
          companyName: lead.companyName,
          phone: lead.phone,
          email: lead.email,
          country: await readBusinessCountry(tx),
          customerSegment: "new",
          preferredContactMethod: "phone",
          marketingConsent: false,
          totalPurchases: 0,
          totalVisits: 0,
          averagePurchaseValue: 0,
          isActive: true,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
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
        version: atomicVersionIncrement(leads.version),
      }).where(and(
        eq(leads.id, lead.id),
        isNull(leads.deletedAt),
        ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
      )).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => findLead(tx, id),
          safeCurrent: (current) => leadResponse(current),
        });
      }
      if (lead.stage !== "won") {
        await insertActivity(tx, lead.publicId, "stage_change", `${lead.stage} → won (converted)`);
      }
      const saved = (await findLead(tx, lead.publicId))!;
      const result = { ...leadResponse(saved), customerId };
      await logEntityActivity(
        { db: tx, session, args },
        { action: "update", entityType: "lead", before: lead, after: saved },
      );
      return {
        result,
      };
    },
  );
};

const deleteLead: RpcHandler = async ({ pool, session, args }) => {
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A lead is required");
  return await runMutation(
    {
      pool,
      operationName: "crm.deleteLead",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const existing = await findLead(tx, id);
      if (!existing || existing.deletedAt != null) {
        return {
          result: { success: true },
        };
      }
      const activities = await tx.select().from(leadActivities).where(and(
        eq(leadActivities.leadPublicId, existing.publicId),
        isNull(leadActivities.deletedAt),
      ));
      const now = Date.now();
      await tx.update(leadActivities).set({
        deletedAt: now,
        updatedAt: now,
        version: atomicVersionIncrement(leadActivities.version),
      }).where(and(
        eq(leadActivities.leadPublicId, existing.publicId),
        isNull(leadActivities.deletedAt),
      ));
      const deleted = await tx.update(leads).set({
        deletedAt: now,
        updatedAt: now,
        version: atomicVersionIncrement(leads.version),
      }).where(and(
        eq(leads.id, existing.id),
        isNull(leads.deletedAt),
        ...(expectedVersion == null ? [] : [eq(leads.version, expectedVersion)]),
      )).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: deleted,
          expectedVersion,
          loadCurrent: () => findLead(tx, id),
          safeCurrent: (current) => leadResponse(current),
        });
      }
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "lead", before: existing, after: null },
      );
      return {
        result: { success: true },
      };
    },
  );
};

export const crmHandlers: Record<string, RpcHandler> = {
  "crm.listLeads": listLeads,
  "crm.listActivities": listActivities,
  "crm.listDueFollowUps": listDueFollowUpsHandler,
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
