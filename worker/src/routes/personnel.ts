import { and, eq, isNull, or } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { personnel } from "../db/schema";
import { requireLocation, resolveRequiredLocation } from "./locationsPostgres";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { toOptionalPhone, toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Person = typeof personnel.$inferSelect;

function shim(row: Person) {
  return { ...row, _id: row.id, _creationTime: row.createdAt };
}

async function findByPublicId(
  db: Db,
  organizationId: string,
  publicId: string,
): Promise<Person | null> {
  const normalized = normalizePublicId(publicId);
  const rows = await db
    .select()
    .from(personnel)
    .where(
      and(
        eq(personnel.organizationId, organizationId),
        eq(personnel.publicId, normalized),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

const listPersonnel: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(personnel)
    .where(
      and(
        eq(personnel.organizationId, session.organizationId),
        isNull(personnel.deletedAt),
        or(isNull(personnel.isActive), eq(personnel.isActive, true)),
      ),
    );

  return rows
    .sort((l, r) => {
      if (l.employmentStatus !== r.employmentStatus) {
        if (l.employmentStatus === "active") return -1;
        if (r.employmentStatus === "active") return 1;
      }
      return l.fullName.localeCompare(r.fullName);
    })
    .map(shim);
};

function buildPayload(args: Record<string, any>) {
  const firstName = String(args.firstName ?? "").trim();
  const lastName = String(args.lastName ?? "").trim();
  if (!firstName || !lastName) {
    throw new HttpError(400, "First and last name are required");
  }
  const required = (v: unknown, label: string) => {
    const next = typeof v === "string" ? v.trim() : "";
    if (!next) throw new HttpError(400, `${label} is required`);
    return next;
  };
  return {
    firstName,
    lastName,
    fullName: `${firstName} ${lastName}`.trim(),
    preferredName: toOptionalString(args.preferredName),
    officialTitleUri: required(args.officialTitleUri, "Official title"),
    officialTitleCode: required(args.officialTitleCode, "Official title code"),
    officialTitleLabelEn: required(
      args.officialTitleLabelEn,
      "Official title (EN)",
    ),
    officialTitleLabelEl: required(
      args.officialTitleLabelEl,
      "Official title (EL)",
    ),
    iscoCode: required(args.iscoCode, "ISCO code"),
    iscoGroup: toOptionalString(args.iscoGroup),
    department: toOptionalString(args.department),
    workLocation: toOptionalString(args.workLocation),
    employmentType: required(args.employmentType, "Employment type"),
    employmentStatus: required(args.employmentStatus, "Employment status"),
    startDate: toOptionalString(args.startDate),
    endDate: toOptionalString(args.endDate),
    weeklyHours: args.weeklyHours ?? null,
    workingHours:
      args.workingHours && typeof args.workingHours === "object"
        ? args.workingHours
        : null,
    bookableServiceIds: Array.isArray(args.bookableServiceIds)
      ? args.bookableServiceIds.map(String)
      : [],
    bookableServiceOverrides:
      args.bookableServiceOverrides &&
      typeof args.bookableServiceOverrides === "object" &&
      !Array.isArray(args.bookableServiceOverrides)
        ? args.bookableServiceOverrides
        : {},
    calendarColor: toOptionalString(args.calendarColor),
    payType: toOptionalString(args.payType) ?? null,
    salaryAmount: args.salaryAmount ?? null,
    hourlyRate: args.hourlyRate ?? null,
    email: toOptionalString(args.email),
    phone: toOptionalPhone(args.phone),
    taxId: toOptionalString(args.taxId),
    socialInsuranceNumber: toOptionalString(args.socialInsuranceNumber),
    emergencyContactName: toOptionalString(args.emergencyContactName),
    emergencyContactPhone: toOptionalPhone(args.emergencyContactPhone),
    notes: toOptionalString(args.notes),
    isActive: true as const,
  };
}

const upsertPersonnel: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const payload = buildPayload(args);
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool,
      organizationId,
      operationName: "personnel.upsertPersonnel",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{
        table: "personnel",
        publicId: args.id
          ? normalizePublicId(String(args.id))
          : String(args.syncId ?? args.clientMutationId),
      }]);
      const now = Date.now();
      const providedLocationId = args.locationId != null && String(args.locationId).trim() !== ""
        ? await requireLocation(tx, organizationId, args.locationId)
        : undefined;
      const existing = args.id
        ? await findByPublicId(tx, organizationId, String(args.id))
        : null;
      if (existing?.deletedAt != null) throw new HttpError(409, "Personnel record was deleted");
      let saved: Person;
      if (existing) {
        const updated = await tx.update(personnel).set({
          ...payload,
          ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
          ...(args.syncId ? { syncId: args.syncId } : {}),
          version: atomicVersionIncrement(personnel.version),
          updatedAt: now,
          updatedByUserId: userId,
        }).where(and(
          eq(personnel.organizationId, organizationId),
          eq(personnel.publicId, existing.publicId),
          isNull(personnel.deletedAt),
          ...(expectedVersion == null ? [] : [eq(personnel.version, expectedVersion)]),
        )).returning();
        saved = expectedVersion == null
          ? updated[0]!
          : await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findByPublicId(tx, organizationId, existing.publicId),
              safeCurrent: (row) => ({ id: row.publicId, fullName: row.fullName, employmentStatus: row.employmentStatus, version: row.version, deletedAt: row.deletedAt }),
            });
        await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "personnel", before: existing, after: saved });
      } else {
        const publicId = args.id
          ? normalizePublicId(String(args.id))
          : await allocatePublicId("personnel", async (candidate) => (await findByPublicId(tx, organizationId, candidate)) !== null);
        const rows = await tx.insert(personnel).values({
          organizationId,
          publicId,
          createdByUserId: userId,
          createdAt: now,
          locationId: providedLocationId ?? await resolveRequiredLocation(tx, organizationId, undefined),
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
          ...payload,
        }).returning();
        saved = rows[0]!;
        await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "personnel", before: null, after: saved });
      }
      return { result: shim(saved), entityKinds: ["personnel"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)] };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deletePersonnel: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool, organizationId, operationName: "personnel.deletePersonnel",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      const publicId = normalizePublicId(String(args.id));
      await lockMutationResources(tx, [{ table: "personnel", publicId }]);
      const existing = await findByPublicId(tx, organizationId, publicId);
      if (!existing) throw new HttpError(404, "Personnel record not found");
      if (existing.deletedAt != null) {
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => findByPublicId(tx, organizationId, publicId),
            safeCurrent: (row) => ({
              id: row.publicId,
              fullName: row.fullName,
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        return { result: { success: true }, entityKinds: ["personnel"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
      }
      const now = Date.now();
      const updated = await tx.update(personnel).set({
        isActive: false,
        deletedAt: now, deletedByUserId: userId,
        version: atomicVersionIncrement(personnel.version), updatedAt: now, updatedByUserId: userId,
      }).where(and(
        eq(personnel.organizationId, organizationId), eq(personnel.publicId, publicId), isNull(personnel.deletedAt),
        ...(expectedVersion == null ? [] : [eq(personnel.version, expectedVersion)]),
      )).returning();
      if (expectedVersion != null) await resolveConditionalWrite({
        updated, expectedVersion, loadCurrent: () => findByPublicId(tx, organizationId, publicId),
        safeCurrent: (row) => ({ id: row.publicId, fullName: row.fullName, version: row.version, deletedAt: row.deletedAt }),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "personnel", before: existing, after: null });
      return { result: { success: true }, entityKinds: ["personnel"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const personnelHandlers: Record<string, RpcHandler> = {
  "personnel.listPersonnel": listPersonnel,
  "personnel.upsertPersonnel": upsertPersonnel,
  "personnel.deletePersonnel": deletePersonnel,
};

export const personnelMutations = [
  "personnel.upsertPersonnel",
  "personnel.deletePersonnel",
];
