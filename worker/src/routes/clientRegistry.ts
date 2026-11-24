// Ψηφιακό πελατολόγιο (AADE digital client registry) — compliance track P5.
//
// Real-time vehicle entry/exit log for garages, rentals, washes and parking
// (Α.1122/2024 κ.ε., fines live since 1.7.2025). Entries are auto-created by
// repair-order and rental creation (via registerVehicleEntryForRelated) and
// closed by their completion/close paths; manual entries cover walk-ins.
// Transmission to AADE reuses the org's myDATA credentials and is an explicit
// action per entry — dormant until credentials exist, nothing is faked.
import { and, desc, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  clientRegistryEntries,
  mydataCredentials,
} from "../db/schema";
import {
  sendClientRegistryEntry,
  type MydataCredentials,
} from "../lib/mydata";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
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
import {
  beginExternalEffect,
  externalErrorCode,
  externalOutcomeUnknown,
} from "../lib/external-effect";
import {
  confirmExternalIntent,
  enqueueExternalIntent,
  failExternalIntent,
  markExternalIntentUnknown,
} from "../lib/external-intents";
import { canonicalRequestHash } from "../lib/request-hash";
import { HttpError } from "../session";
import type { Env } from "../types";
import type { RpcHandler } from "./types";

type Entry = typeof clientRegistryEntries.$inferSelect;

const ENTRY_TYPES = new Set(["service", "rental", "wash", "parking", "other"]);

// AADE's current DCL endpoint exposes no provider idempotency header. This
// stable semantic identity is therefore enforced by our outbox; ambiguous
// outcomes remain unknown_reconcile and are never blindly resent.
export const clientRegistryProviderIdempotencyKey = (
  organizationId: string,
  entryPublicId: string,
) => `aade-dcl:${organizationId}:${entryPublicId}`;

const entryResponse = (row: Entry) => ({ ...row, id: row.publicId });

async function findByPublicId(
  db: Db,
  organizationId: string,
  id: string,
): Promise<Entry | null> {
  const rows = await db
    .select()
    .from(clientRegistryEntries)
    .where(
      and(
        eq(clientRegistryEntries.organizationId, organizationId),
        eq(clientRegistryEntries.publicId, normalizePublicId(id)),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function insertEntry(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    vehiclePlate: string;
    entryType: string;
    enteredAt?: number;
    vehiclePublicId?: string | null;
    customerPublicId?: string | null;
    relatedEntityType?: string | null;
    relatedPublicId?: string | null;
    notes?: string | null;
    publicId?: string;
    syncId?: string;
  },
): Promise<Entry> {
  const now = Date.now();
  const publicId =
    args.publicId ??
    (await allocatePublicId("clientRegistryEntries", async (candidate) =>
      (await findByPublicId(db, args.organizationId, candidate)) !== null,
    ));
  await db.insert(clientRegistryEntries).values({
    organizationId: args.organizationId,
    publicId,
    createdAt: now,
    ...buildCreateSyncFields({ now, userId: args.userId, syncId: args.syncId ?? publicId }),
    vehiclePlate: args.vehiclePlate.trim().toUpperCase(),
    vehiclePublicId: args.vehiclePublicId ?? null,
    customerPublicId: args.customerPublicId ?? null,
    entryType: args.entryType,
    enteredAt: args.enteredAt ?? now,
    relatedEntityType: args.relatedEntityType ?? null,
    relatedPublicId: args.relatedPublicId ?? null,
    notes: args.notes ?? null,
  });
  return (await findByPublicId(db, args.organizationId, publicId))!;
}

/**
 * Auto-log a vehicle entry from a business record (RO / rental create paths).
 * No-ops without a plate and never throws — compliance logging must not break
 * the business write; a missed auto-entry can be added manually.
 */
export async function registerVehicleEntryForRelated(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    vehiclePlate: string | null | undefined;
    vehiclePublicId?: string | null;
    customerPublicId?: string | null;
    entryType: "service" | "rental";
    relatedEntityType: "repair_order" | "rental_agreement";
    relatedPublicId: string;
  },
): Promise<void> {
  try {
    const plate = args.vehiclePlate?.trim();
    if (!plate) return;
    await lockMutationResources(db, [{
      table: "client_registry_related",
      publicId: `${args.organizationId}:${args.relatedEntityType}:${args.relatedPublicId}`,
    }]);
    // One open entry per related record (create paths only run once, but a
    // client-generated-id replay could re-enter this path).
    const existing = await db
      .select({ id: clientRegistryEntries.id })
      .from(clientRegistryEntries)
      .where(
        and(
          eq(clientRegistryEntries.organizationId, args.organizationId),
          eq(clientRegistryEntries.relatedEntityType, args.relatedEntityType),
          eq(clientRegistryEntries.relatedPublicId, args.relatedPublicId),
          isNull(clientRegistryEntries.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length > 0) return;
    await insertEntry(db, {
      organizationId: args.organizationId,
      userId: args.userId,
      vehiclePlate: plate,
      entryType: args.entryType,
      vehiclePublicId: args.vehiclePublicId,
      customerPublicId: args.customerPublicId,
      relatedEntityType: args.relatedEntityType,
      relatedPublicId: args.relatedPublicId,
    });
  } catch (error) {
    console.error("client-registry auto-entry failed", error);
  }
}

/** Close the open entry linked to a business record (RO complete / rental
 *  close). Never throws (same rationale as registration). */
export async function recordVehicleExitForRelated(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    relatedEntityType: "repair_order" | "rental_agreement";
    relatedPublicId: string;
  },
): Promise<void> {
  try {
    await lockMutationResources(db, [{
      table: "client_registry_related",
      publicId: `${args.organizationId}:${args.relatedEntityType}:${args.relatedPublicId}`,
    }]);
    const rows = await db
      .select()
      .from(clientRegistryEntries)
      .where(
        and(
          eq(clientRegistryEntries.organizationId, args.organizationId),
          eq(clientRegistryEntries.relatedEntityType, args.relatedEntityType),
          eq(clientRegistryEntries.relatedPublicId, args.relatedPublicId),
          isNull(clientRegistryEntries.deletedAt),
          isNull(clientRegistryEntries.exitedAt),
        ),
      )
      .limit(1);
    const entry = rows[0];
    if (!entry) return;
    const now = Date.now();
    await db
      .update(clientRegistryEntries)
      .set({
        exitedAt: now,
        updatedAt: now,
        updatedByUserId: args.userId,
        version: atomicVersionIncrement(clientRegistryEntries.version),
      })
      .where(and(
        eq(clientRegistryEntries.organizationId, args.organizationId),
        eq(clientRegistryEntries.id, entry.id),
        isNull(clientRegistryEntries.deletedAt),
        isNull(clientRegistryEntries.exitedAt),
      ));
  } catch (error) {
    console.error("client-registry auto-exit failed", error);
  }
}

// ── handlers ────────────────────────────────────────────────────────────────

const listEntries: RpcHandler = async ({ db, session, args }) => {
  const rows = await db
    .select()
    .from(clientRegistryEntries)
    .where(eq(clientRegistryEntries.organizationId, session.organizationId))
    .orderBy(desc(clientRegistryEntries.enteredAt))
    .limit(Math.min(Number(args.limit ?? 500), 1000));
  return rows.filter((r) => r.deletedAt == null).map(entryResponse);
};

/** Manual entry (walk-in wash/parking/other, or a missed auto-entry). */
const registerEntry: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const plate = String(args.vehiclePlate ?? "").trim();
  if (!plate) throw new HttpError(400, "Vehicle plate is required");
  const entryType = String(args.entryType ?? "service");
  if (!ENTRY_TYPES.has(entryType)) throw new HttpError(400, "Invalid entry type");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "clientRegistry.registerEntry",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
      },
      async ({ tx }) => {
        const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
        await lockMutationResources(tx, [{
          table: "client_registry_entries",
          publicId: requestedId ?? String(args.syncId ?? args.clientMutationId),
        }]);
        if (requestedId) {
          const existing = await findByPublicId(tx, organizationId, requestedId);
          if (existing) {
            const requestedEnteredAt = typeof args.enteredAt === "number"
              ? args.enteredAt
              : existing.enteredAt;
            const requestedNotes = typeof args.notes === "string" && args.notes.trim()
              ? args.notes.trim()
              : null;
            if (
              existing.deletedAt != null ||
              existing.vehiclePlate !== plate.toUpperCase() ||
              existing.entryType !== entryType ||
              existing.enteredAt !== requestedEnteredAt ||
              (existing.notes ?? null) !== requestedNotes
            ) {
              throw new HttpError(409, "This registry entry ID already belongs to different data");
            }
            return {
              result: entryResponse(existing),
              entityKinds: ["client_registry_entries"],
              touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
            };
          }
        }
        const created = await insertEntry(tx, {
          organizationId,
          userId,
          vehiclePlate: plate,
          entryType,
          enteredAt: typeof args.enteredAt === "number" ? args.enteredAt : undefined,
          notes: typeof args.notes === "string" && args.notes.trim() ? args.notes.trim() : null,
          publicId: requestedId ?? undefined,
          syncId: args.syncId,
        });
        await logEntityActivity(
          { db: tx, session, args },
          { action: "create", entityType: "client_registry_entry", before: null, after: created },
        );
        return {
          result: entryResponse(created),
          entityKinds: ["client_registry_entries"],
          touchedSyncIds: [String(created.syncId ?? created.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const recordExit: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const publicId = normalizePublicId(String(args.id));
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "clientRegistry.recordExit",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "client_registry_entries", publicId }]);
        const entry = await findByPublicId(tx, organizationId, publicId);
        if (!entry || entry.deletedAt != null) throw new HttpError(404, "Entry not found");
        if (entry.exitedAt == null) {
          const now = Date.now();
          const changed = await tx.update(clientRegistryEntries).set({
            exitedAt: now,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(clientRegistryEntries.version),
          }).where(and(
            eq(clientRegistryEntries.organizationId, organizationId),
            eq(clientRegistryEntries.id, entry.id),
            isNull(clientRegistryEntries.deletedAt),
            ...(expectedVersion == null ? [] : [eq(clientRegistryEntries.version, expectedVersion)]),
          )).returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated: changed,
              expectedVersion,
              loadCurrent: () => findByPublicId(tx, organizationId, publicId),
              safeCurrent: (current) => entryResponse(current),
            });
          }
        } else if (expectedVersion != null && Number(entry.version ?? 1) !== expectedVersion) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => findByPublicId(tx, organizationId, publicId),
            safeCurrent: (current) => entryResponse(current),
          });
        }
        const updated = (await findByPublicId(tx, organizationId, publicId))!;
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "client_registry_entry", before: entry, after: updated },
        );
        return {
          result: entryResponse(updated),
          entityKinds: ["client_registry_entries"],
          touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteEntry: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const publicId = normalizePublicId(String(args.id));
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "clientRegistry.deleteEntry",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "client_registry_entries", publicId }]);
        const entry = await findByPublicId(tx, organizationId, publicId);
        if (!entry || entry.deletedAt != null) {
          return {
            result: { success: true },
            entityKinds: ["client_registry_entries"],
            touchedSyncIds: [String(args.syncId ?? args.id)],
          };
        }
        if (entry.dclStatus === "submitted") {
          throw new HttpError(409, "Transmitted registry entries cannot be deleted");
        }
        if (["requested", "pending", "unknown_reconcile"].includes(entry.dclStatus ?? "")) {
          throw new HttpError(409, "Registry entries with an unresolved AADE transmission cannot be deleted");
        }
        const now = Date.now();
        const deleted = await tx.update(clientRegistryEntries).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(clientRegistryEntries.version),
        }).where(and(
          eq(clientRegistryEntries.organizationId, organizationId),
          eq(clientRegistryEntries.id, entry.id),
          isNull(clientRegistryEntries.deletedAt),
          ...(expectedVersion == null ? [] : [eq(clientRegistryEntries.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: deleted,
            expectedVersion,
            loadCurrent: () => findByPublicId(tx, organizationId, publicId),
            safeCurrent: (current) => entryResponse(current),
          });
        }
        await logEntityActivity(
          { db: tx, session, args },
          { action: "delete", entityType: "client_registry_entry", before: entry, after: null },
        );
        return {
          result: { success: true },
          entityKinds: ["client_registry_entries"],
          touchedSyncIds: [String(entry.syncId ?? args.id)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

/** Explicit transmission of one entry to AADE (editor+). */
const submitEntry: RpcHandler = async ({ db, env, pool, session, args }) => {
  const orgId = session.organizationId;
  if ((env as Env).MYDATA_ENABLED !== "true") {
    throw new HttpError(503, "myDATA transmission is not enabled");
  }
  const credsRows = await db
    .select()
    .from(mydataCredentials)
    .where(eq(mydataCredentials.organizationId, orgId))
    .limit(1);
  const credsRow = credsRows[0];
  if (!credsRow && (env as Env).MYDATA_MOCK !== "true") {
    throw new HttpError(
      400,
      "Configure myDATA credentials in Organization Settings first",
    );
  }
  const creds: MydataCredentials = credsRow
    ? {
        aadeUserId: credsRow.aadeUserId,
        subscriptionKey: credsRow.subscriptionKey,
        environment: credsRow.environment as MydataCredentials["environment"],
      }
    : { aadeUserId: "mock", subscriptionKey: "mock", environment: "sandbox" };
  const issuerVatNumber = String(args.issuerVatNumber ?? "").trim();
  if (!issuerVatNumber) throw new HttpError(400, "Issuer VAT number is required");
  const publicId = normalizePublicId(String(args.id));
  const clientMutationId = String(args.clientMutationId ?? "");
  const activePool = pool ?? createPool(env);
  try {
    const prepared = await runOrgMutation<{
      status: "submitted" | "requested";
      entryId: string;
      dclId?: string | null;
    }>(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "clientRegistry.submitEntry.prepare",
        clientMutationId,
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: session.userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: [{ kind: "aade.clientRegistry.submit", delivery: "transactional-outbox" }],
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "client_registry_entries", publicId }]);
        const entry = await findByPublicId(tx, orgId, publicId);
        if (!entry || entry.deletedAt != null) throw new HttpError(404, "Entry not found");
        if (entry.dclStatus === "submitted") {
          return {
            result: { status: "submitted" as const, entryId: publicId, dclId: entry.dclId },
            entityKinds: ["client_registry_entries", "externalIntents"],
            touchedSyncIds: [String(entry.syncId ?? entry.publicId)],
          };
        }
        const providerRequest = {
          issuerVatNumber,
          vehiclePlate: entry.vehiclePlate,
          entryType: entry.entryType,
          enteredAtIso: new Date(entry.enteredAt).toISOString().slice(0, 19),
          exitedAtIso: entry.exitedAt ? new Date(entry.exitedAt).toISOString().slice(0, 19) : undefined,
          notes: entry.notes ?? undefined,
        };
        await enqueueExternalIntent(tx, {
          scopeType: "organization",
          scopeId: orgId,
          operation: "aade.clientRegistry.submit",
          provider: "aade",
          idempotencyKey: clientMutationId,
          requestHash: await canonicalRequestHash(providerRequest),
          providerIdempotencyKey: clientRegistryProviderIdempotencyKey(orgId, publicId),
          providerRequestId: publicId,
          actorUserId: session.userId,
        });
        const now = Date.now();
        const updated = await tx.update(clientRegistryEntries).set({
          dclStatus: "requested",
          dclError: null,
          updatedAt: now,
          updatedByUserId: session.userId,
          version: atomicVersionIncrement(clientRegistryEntries.version),
        }).where(and(
          eq(clientRegistryEntries.organizationId, orgId),
          eq(clientRegistryEntries.id, entry.id),
          isNull(clientRegistryEntries.deletedAt),
          ...(expectedVersion == null ? [] : [eq(clientRegistryEntries.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => findByPublicId(tx, orgId, publicId),
            safeCurrent: (current) => entryResponse(current),
          });
        }
        const requested = (await findByPublicId(tx, orgId, publicId))!;
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "client_registry_entry", before: entry, after: requested },
        );
        return {
          result: { status: "requested" as const, entryId: publicId },
          entityKinds: ["client_registry_entries", "externalIntents"],
          touchedSyncIds: [String(entry.syncId ?? entry.publicId)],
        };
      },
    );
    if (prepared.status === "submitted") {
      return { status: "submitted", dclId: prepared.dclId };
    }

    const entry = await findByPublicId(db, orgId, publicId);
    if (!entry || entry.deletedAt != null) throw new HttpError(404, "Entry not found");
    const providerRequest = {
      issuerVatNumber,
      vehiclePlate: entry.vehiclePlate,
      entryType: entry.entryType,
      enteredAtIso: new Date(entry.enteredAt).toISOString().slice(0, 19),
      exitedAtIso: entry.exitedAt ? new Date(entry.exitedAt).toISOString().slice(0, 19) : undefined,
      notes: entry.notes ?? undefined,
    };
    const claim = await beginExternalEffect({
      pool: activePool,
      scopeType: "organization",
      scopeId: orgId,
      operation: "aade.clientRegistry.submit",
      provider: "aade",
      clientMutationId,
      providerIdempotencyKey: clientRegistryProviderIdempotencyKey(orgId, publicId),
      providerRequestId: publicId,
      request: providerRequest,
      actorUserId: session.userId,
    });
    if (claim.kind === "confirmed") {
      const confirmed = await findByPublicId(db, orgId, publicId);
      return { status: "submitted", dclId: confirmed?.dclId ?? claim.intent.providerResultId };
    }

    let sendResult: Awaited<ReturnType<typeof sendClientRegistryEntry>>;
    try {
      sendResult = await sendClientRegistryEntry(env as Env, creds, providerRequest);
    } catch (error) {
      const errorCode = externalErrorCode(error, "AADE_DCL");
      await runOrgMutation(
        {
          pool: activePool,
          organizationId: orgId,
          operationName: "clientRegistry.submitEntry.unknown",
          clientMutationId: `${clientMutationId}:unknown`,
          request: { id: publicId, intentId: claim.intent.id, errorCode },
          actorUserId: session.userId,
          policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
        },
        async ({ tx }) => {
          await lockMutationResources(tx, [
            { table: "client_registry_entries", publicId },
            { table: "external_intents", publicId: claim.intent.id },
          ]);
          await markExternalIntentUnknown(tx, {
            id: claim.intent.id,
            leaseOwner: claim.leaseOwner,
            providerRequestId: publicId,
            lastErrorCode: errorCode,
          });
          const current = await findByPublicId(tx, orgId, publicId);
          if (current && current.deletedAt == null) {
            await tx.update(clientRegistryEntries).set({
              dclStatus: "unknown_reconcile",
              dclError: "AADE outcome unknown; reconciliation required",
              updatedAt: Date.now(),
              updatedByUserId: session.userId,
              version: atomicVersionIncrement(clientRegistryEntries.version),
            }).where(and(
              eq(clientRegistryEntries.organizationId, orgId),
              eq(clientRegistryEntries.id, current.id),
              isNull(clientRegistryEntries.deletedAt),
            ));
            const unknown = (await findByPublicId(tx, orgId, publicId))!;
            await logEntityActivity(
              { db: tx, session, args },
              { action: "update", entityType: "client_registry_entry", before: current, after: unknown },
            );
          }
          return {
            result: { status: "unknown_reconcile" },
            entityKinds: ["client_registry_entries", "externalIntents"],
            touchedSyncIds: [String(current?.syncId ?? publicId)],
          };
        },
      );
      throw externalOutcomeUnknown(claim, error);
    }

    const outcome = sendResult.ok ? "confirmed" : "failed";
    const result = await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: `clientRegistry.submitEntry.${outcome}`,
        clientMutationId: `${clientMutationId}:${outcome}`,
        request: { id: publicId, dclId: sendResult.dclId, errors: sendResult.errors },
        actorUserId: session.userId,
        policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
      },
      async ({ tx }) => {
        await lockMutationResources(tx, [
          { table: "client_registry_entries", publicId },
          { table: "external_intents", publicId: claim.intent.id },
        ]);
        const now = Date.now();
        if (sendResult.ok) {
          await confirmExternalIntent(tx, {
            id: claim.intent.id,
            leaseOwner: claim.leaseOwner,
            providerRequestId: publicId,
            providerResultId: sendResult.dclId,
            now,
          });
        } else {
          await failExternalIntent(tx, {
            id: claim.intent.id,
            leaseOwner: claim.leaseOwner,
            providerRequestId: publicId,
            lastErrorCode: "AADE_DCL_REJECTED",
            now,
          });
        }
        const current = await findByPublicId(tx, orgId, publicId);
        if (!current || current.deletedAt != null) throw new HttpError(404, "Entry not found");
        await tx.update(clientRegistryEntries).set(sendResult.ok ? {
          dclStatus: "submitted",
          dclId: sendResult.dclId ?? null,
          dclError: null,
          dclSubmittedAt: now,
          updatedAt: now,
          updatedByUserId: session.userId,
          version: atomicVersionIncrement(clientRegistryEntries.version),
        } : {
          dclStatus: "failed",
          dclError: sendResult.errors?.join("; ")?.slice(0, 2000),
          updatedAt: now,
          updatedByUserId: session.userId,
          version: atomicVersionIncrement(clientRegistryEntries.version),
        }).where(and(
          eq(clientRegistryEntries.organizationId, orgId),
          eq(clientRegistryEntries.id, current.id),
          isNull(clientRegistryEntries.deletedAt),
        ));
        const updated = (await findByPublicId(tx, orgId, publicId))!;
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "client_registry_entry", before: current, after: updated },
        );
        return {
          result: sendResult.ok
            ? { status: "submitted", dclId: sendResult.dclId }
            : { status: "failed", errors: sendResult.errors },
          entityKinds: ["client_registry_entries", "externalIntents"],
          touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
        };
      },
    );
    if (!sendResult.ok) {
      throw new HttpError(502, sendResult.errors?.[0] ?? "AADE transmission failed");
    }
    return result;
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const clientRegistryHandlers: Record<string, RpcHandler> = {
  "clientRegistry.listEntries": listEntries,
  "clientRegistry.registerEntry": registerEntry,
  "clientRegistry.recordExit": recordExit,
  "clientRegistry.deleteEntry": deleteEntry,
  "clientRegistry.submitEntry": submitEntry,
};

export const clientRegistryMutations = [
  "clientRegistry.registerEntry",
  "clientRegistry.recordExit",
  "clientRegistry.deleteEntry",
  "clientRegistry.submitEntry",
];
