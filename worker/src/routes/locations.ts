// Locations domain — physical business locations (warehouse / store / office /
// garage / site). Canonical CRUD following customers.ts: mutation receipts,
// stable LOC- public ids, soft-delete + version, activity log, dependent-aware
// delete guard (references from items/catalog/personnel/vehicles/ROs/
// appointments/POs/stock counts/register closures are MANUAL blockers — a
// mandatory field must never be silently unlinked).
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { guardDeleteInTransaction } from "../lib/deleteGuard";
import { locations, type Location } from "../db/schema";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources, resolveConditionalWrite } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

const LOCATION_TYPES = new Set([
  "warehouse",
  "store",
  "office",
  "garage",
  "site",
  "other",
]);

// Auto-code prefixes: a location saved without a code gets the next free
// "<PREFIX>-NN" for its type (WHS-01, OFC-01, …).
const TYPE_CODE_PREFIX: Record<string, string> = {
  warehouse: "WHS",
  store: "STR",
  office: "OFC",
  garage: "GRG",
  site: "SIT",
  other: "LOC",
};

/**
 * "Default" is DERIVED, never stored per-row: the org's only active location is
 * the default; the moment there are two or more, NONE is — every record must be
 * assigned explicitly so a wrong preselection can't slip through unnoticed.
 * `isDefault` in responses is computed from the active count.
 */
function locationResponse(row: Location, isDefault: boolean) {
  return { ...row, isDefault, _id: row.id, _creationTime: row.createdAt };
}

async function findByPublicId(
  db: Db,
  organizationId: string,
  publicId: string,
): Promise<Location | null> {
  const normalized = normalizePublicId(publicId);
  const rows = await db
    .select()
    .from(locations)
    .where(
      and(
        eq(locations.organizationId, organizationId),
        eq(locations.publicId, normalized),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

const NOT_DELETED = (organizationId: string) =>
  and(
    eq(locations.organizationId, organizationId),
    isNull(locations.deletedAt),
    or(isNull(locations.isActive), eq(locations.isActive, true)),
  );

/**
 * Enforce the mandatory location reference on entity CREATE paths: the id must
 * be present and point at a live location in THIS org (an org-scoped fresh
 * read, so a foreign/deleted LOC- id is rejected with a clear 400). Update
 * paths call it only when the field is supplied. Returns the normalized id.
 */
export async function requireLocation(
  db: Db,
  organizationId: string,
  value: unknown,
): Promise<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) throw new HttpError(400, "Location is required");
  let row: Location | null = null;
  try {
    row = await findByPublicId(db, organizationId, raw);
  } catch {
    throw new HttpError(400, "Location is invalid");
  }
  if (!row || row.deletedAt != null || row.isActive === false) {
    throw new HttpError(400, "Location not found");
  }
  return row.publicId;
}

/**
 * Resolve the location for an entity CREATE: the explicit arg wins (validated
 * org-scoped). Without one, fall back ONLY when the org has exactly one active
 * location (no choice to make) — with several, guessing is dangerous, so the
 * caller gets a 400 and must pick explicitly. Keeps automated creators
 * (B.R.O. bulk ingest, appointment→RO conversion) working on single-location
 * orgs while the invariant stays "every new row HAS a location".
 */
export async function resolveRequiredLocation(
  db: Db,
  organizationId: string,
  provided: unknown,
): Promise<string> {
  const raw = typeof provided === "string" ? provided.trim() : "";
  if (raw) return requireLocation(db, organizationId, raw);
  const rows = await db
    .select()
    .from(locations)
    .where(NOT_DELETED(organizationId))
    .limit(2);
  if (rows.length !== 1) throw new HttpError(400, "Location is required");
  return rows[0].publicId;
}

/** Count the org's active locations (2 is enough to know "more than one"). */
async function activeLocationCount(
  db: Db,
  organizationId: string,
): Promise<number> {
  const rows = await db
    .select({ id: locations.id })
    .from(locations)
    .where(NOT_DELETED(organizationId))
    .limit(2);
  return rows.length;
}

// ── handlers ─────────────────────────────────────────────────────────────

const listLocations: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(locations)
    .where(NOT_DELETED(session.organizationId))
    .orderBy(asc(locations.name));
  const single = rows.length === 1;
  return rows.map((row) => locationResponse(row, single));
};

const getLocation: RpcHandler = async ({ db, session, args }) => {
  const id = String(args.id ?? "");
  if (!id) return null;
  const row = await findByPublicId(db, session.organizationId, id);
  if (!row || row.isActive === false || row.deletedAt != null) return null;
  return locationResponse(
    row,
    (await activeLocationCount(db, session.organizationId)) === 1,
  );
};

const upsertLocation: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const type = String(args.type ?? "warehouse");
  if (!LOCATION_TYPES.has(type)) throw new HttpError(400, "Invalid location type");
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Location name is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool, organizationId, operationName: "locations.upsertLocation",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        {
          table: "locations",
          publicId: args.id
            ? normalizePublicId(String(args.id))
            : String(args.syncId ?? args.clientMutationId),
        },
        { table: "locations_code", publicId: type },
      ]);
      const existing = args.id ? await findByPublicId(tx, organizationId, String(args.id)) : null;
      if (existing?.deletedAt != null) throw new HttpError(409, "Location was deleted");
      let code = typeof args.code === "string" ? args.code.trim() : "";
      if (!code) {
        const prefix = TYPE_CODE_PREFIX[type] ?? "LOC";
        const rows = await tx.select({ code: locations.code }).from(locations).where(NOT_DELETED(organizationId));
        const pattern = new RegExp(`^${prefix}-(\\d+)$`, "i");
        const max = rows.reduce((value, row) => {
          const match = row.code ? pattern.exec(row.code.trim()) : null;
          return match ? Math.max(value, Number(match[1])) : value;
        }, 0);
        code = `${prefix}-${String(max + 1).padStart(2, "0")}`;
      }
      const payload = {
        name, code, type,
        address: args.address?.trim() || null, city: args.city?.trim() || null,
        postalCode: args.postalCode?.trim() || null, region: args.region?.trim() || null,
        country: args.country?.trim() || null, phone: args.phone?.trim() || null,
        email: args.email?.trim() || null, notes: args.notes?.trim() || null, isActive: true as const,
      };
      const now = Date.now();
      let saved: Location;
      if (existing) {
        const updated = await tx.update(locations).set({
          ...payload, ...(args.syncId ? { syncId: args.syncId } : {}),
          version: atomicVersionIncrement(locations.version), updatedAt: now, updatedByUserId: userId,
        }).where(and(
          eq(locations.organizationId, organizationId), eq(locations.publicId, existing.publicId), isNull(locations.deletedAt),
          ...(expectedVersion == null ? [] : [eq(locations.version, expectedVersion)]),
        )).returning();
        saved = expectedVersion == null ? updated[0]! : await resolveConditionalWrite({
          updated, expectedVersion, loadCurrent: () => findByPublicId(tx, organizationId, existing.publicId),
          safeCurrent: (row) => ({ id: row.publicId, name: row.name, code: row.code, version: row.version, deletedAt: row.deletedAt }),
        });
      } else {
        const publicId = args.id ? normalizePublicId(String(args.id)) : await allocatePublicId("locations", async (candidate) => (await findByPublicId(tx, organizationId, candidate)) !== null);
        saved = (await tx.insert(locations).values({
          organizationId, publicId, createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload,
        }).returning())[0]!;
      }
      await logEntityActivity({ db: tx, session, args }, existing
        ? { action: "update", entityType: "location", before: existing, after: saved }
        : { action: "create", entityType: "location", before: null, after: saved });
      return {
        result: locationResponse(saved, (await activeLocationCount(tx, organizationId)) === 1),
        entityKinds: ["locations"], touchedSyncIds: [String(saved.syncId ?? saved.publicId)],
      };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteLocation: RpcHandler = async ({ env, session, args, pool }) => {
  const { organizationId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool,
      organizationId,
      operationName: "locations.deleteLocation",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      const publicId = normalizePublicId(String(args.id));
      await lockMutationResources(tx, [{ table: "locations", publicId }]);
      const existing = await findByPublicId(tx, organizationId, publicId);
      const result = { success: true };
      if (!existing) {
        return {
          result,
          entityKinds: ["locations"],
          touchedSyncIds: [String(args.syncId ?? publicId)],
        };
      }
      if (existing.deletedAt != null || existing.isActive === false) {
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => findByPublicId(tx, organizationId, publicId),
            safeCurrent: (row) => ({
              id: row.publicId,
              name: row.name,
              code: row.code,
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        return {
          result,
          entityKinds: ["locations"],
          touchedSyncIds: [String(existing.syncId ?? args.syncId ?? publicId)],
        };
      }

      const now = Date.now();
      // Every reference is a MANUAL blocker: locationId is mandatory on its
      // dependents, so we never auto-unlink — the user reassigns them first.
      await guardDeleteInTransaction(
        tx,
        organizationId,
        "location",
        publicId,
        Boolean(args.cascade),
        { userId },
        now,
      );
      const updated = await tx.update(locations).set({
        isActive: false,
        deletedAt: now,
        deletedByUserId: userId,
        version: atomicVersionIncrement(locations.version),
        updatedAt: now,
        updatedByUserId: userId,
      }).where(and(
        eq(locations.organizationId, organizationId),
        eq(locations.publicId, publicId),
        isNull(locations.deletedAt),
        ...(expectedVersion == null ? [] : [eq(locations.version, expectedVersion)]),
      )).returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => findByPublicId(tx, organizationId, publicId),
          safeCurrent: (row) => ({
            id: row.publicId,
            name: row.name,
            code: row.code,
            version: row.version,
            deletedAt: row.deletedAt,
          }),
        });
      }
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "location", before: existing, after: null },
      );
      return {
        result,
        entityKinds: ["locations"],
        touchedSyncIds: [String(existing.syncId ?? args.syncId ?? publicId)],
      };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const locationHandlers: Record<string, RpcHandler> = {
  "locations.listLocations": listLocations,
  "locations.getLocation": getLocation,
  "locations.upsertLocation": upsertLocation,
  "locations.deleteLocation": deleteLocation,
};

export const locationMutations = [
  "locations.upsertLocation",
  "locations.deleteLocation",
];
