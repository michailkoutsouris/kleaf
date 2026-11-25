// Locations domain: physical business locations (warehouse / store / office /
// garage / site) on the business file. Canonical CRUD following customers.ts:
// mutation receipts, stable LOC- public ids, soft-delete + version, History,
// and the dependent-aware delete guard (references from items/catalog/
// personnel/vehicles/ROs/appointments/POs/stock counts/register closures are
// MANUAL blockers: a mandatory field must never be silently unlinked).
import { and, asc, desc, eq, isNull, ne, or } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { guardDelete } from "../local/deleteGuard";
import { FieldError } from "../local/imports";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { locations, type Location } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler } from "./types";

const LOCATION_TYPES = new Set(["warehouse", "store", "office", "garage", "site", "other"]);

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

function locationResponse(row: Location, defaultId: string | undefined) {
  return { ...row, isDefault: row.publicId === defaultId, _id: row.id, _creationTime: row.createdAt };
}

async function findByPublicId(db: Db, organizationId: string, publicId: string): Promise<Location | null> {
  const rows = await db
    .select()
    .from(locations)
    .where(and(eq(locations.organizationId, organizationId), eq(locations.publicId, normalizePublicId(publicId))))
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
 * The default location: the live one marked default, else the oldest live one,
 * so there is exactly one while any location exists (also after the marked one
 * is deleted or an undo clears its mark). Null when there is none.
 */
async function findDefault(db: Db, organizationId: string): Promise<Location | null> {
  const [row] = await db
    .select()
    .from(locations)
    .where(NOT_DELETED(organizationId))
    .orderBy(desc(locations.isDefault), asc(locations.createdAt), asc(locations.publicId))
    .limit(1);
  return row ?? null;
}

/**
 * Enforce the mandatory location reference on entity CREATE paths: the id must
 * be present and point at a live location in THIS org (a 400 otherwise).
 * Update paths call it only when the field is supplied. Returns the normalized id.
 */
export async function requireLocation(db: Db, organizationId: string, value: unknown): Promise<string> {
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
 * org-scoped), else the default location. A business file with no location
 * gets a 400, so every new row HAS a location.
 */
export async function resolveRequiredLocation(db: Db, organizationId: string, provided: unknown): Promise<string> {
  const raw = typeof provided === "string" ? provided.trim() : "";
  if (raw) return requireLocation(db, organizationId, raw);
  const fallback = await findDefault(db, organizationId);
  if (!fallback) throw new HttpError(400, "Location is required");
  return fallback.publicId;
}

/**
 * For an import: the live location a file's cell names, by its name, code or
 * public id (ignoring case), or the default location for a blank cell. A value
 * that matches none is the row's error; no location is ever created. The
 * locations are read once, for the whole file.
 */
export async function importLocationMatcher(db: Db, organizationId: string) {
  const byKey = new Map<string, Location>();
  for (const row of await db.select().from(locations).where(NOT_DELETED(organizationId))) {
    for (const key of [row.publicId, row.code, row.name]) if (key && !byKey.has(key.toLowerCase())) byKey.set(key.toLowerCase(), row);
  }
  const fallback = await findDefault(db, organizationId);
  return (value: string | undefined) => {
    const found = value ? byKey.get(value.toLowerCase()) : fallback;
    if (found) return { locationId: found.publicId, locationName: found.name };
    throw new FieldError("location", value ? "No location has this name or code" : "This business file has no location yet");
  };
}

// ── handlers ─────────────────────────────────────────────────────────────

const listLocations: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(locations).where(NOT_DELETED(session.organizationId)).orderBy(asc(locations.name));
  const defaultId = (await findDefault(db, session.organizationId))?.publicId;
  return rows.map((row) => locationResponse(row, defaultId));
};

const getLocation: RpcHandler = async ({ db, session, args }) => {
  const id = String(args.id ?? "");
  if (!id) return null;
  const row = await findByPublicId(db, session.organizationId, id);
  if (!row || row.isActive === false || row.deletedAt != null) return null;
  return locationResponse(row, (await findDefault(db, session.organizationId))?.publicId);
};

const safeCurrent = (row: Location) => ({
  id: row.publicId,
  name: row.name,
  code: row.code,
  version: row.version,
  deletedAt: row.deletedAt,
});

const upsertLocation: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const type = String(args.type ?? "warehouse");
  if (!LOCATION_TYPES.has(type)) throw new HttpError(400, "Invalid location type");
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Location name is required");
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "locations.upsertLocation",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [
        {
          table: "locations",
          publicId: args.id ? normalizePublicId(String(args.id)) : String(args.syncId ?? args.clientMutationId),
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
      // Only ever set: the default changes by choosing another location.
      const makeDefault = args.isDefault === true || (!existing && !(await findDefault(tx, organizationId)));
      const payload = {
        name,
        code,
        type,
        address: args.address?.trim() || null,
        city: args.city?.trim() || null,
        postalCode: args.postalCode?.trim() || null,
        region: args.region?.trim() || null,
        country: args.country?.trim() || null,
        phone: args.phone?.trim() || null,
        email: args.email?.trim() || null,
        notes: args.notes?.trim() || null,
        isActive: true as const,
        ...(makeDefault ? { isDefault: true } : {}),
      };
      const now = Date.now();
      let saved: Location;
      if (existing) {
        const updated = await tx
          .update(locations)
          .set({
            ...payload,
            ...(args.syncId ? { syncId: args.syncId } : {}),
            version: atomicVersionIncrement(locations.version),
            updatedAt: now,
            updatedByUserId: userId,
          })
          .where(
            and(
              eq(locations.organizationId, organizationId),
              eq(locations.publicId, existing.publicId),
              isNull(locations.deletedAt),
              ...(expectedVersion == null ? [] : [eq(locations.version, expectedVersion)]),
            ),
          )
          .returning();
        saved =
          expectedVersion == null
            ? updated[0]!
            : await resolveConditionalWrite({
                updated,
                expectedVersion,
                loadCurrent: () => findByPublicId(tx, organizationId, existing.publicId),
                safeCurrent,
              });
      } else {
        const publicId = args.id
          ? normalizePublicId(String(args.id))
          : await allocatePublicId(
              "locations",
              async (candidate) => (await findByPublicId(tx, organizationId, candidate)) !== null,
            );
        saved = (
          await tx
            .insert(locations)
            .values({
              organizationId,
              publicId,
              createdAt: now,
              ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
              ...payload,
            })
            .returning()
        )[0]!;
      }
      if (makeDefault) {
        await tx
          .update(locations)
          .set({ isDefault: false, version: atomicVersionIncrement(locations.version), updatedAt: now, updatedByUserId: userId })
          .where(
            and(
              eq(locations.organizationId, organizationId),
              ne(locations.publicId, saved.publicId),
              eq(locations.isDefault, true),
            ),
          );
      }
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "location", before: existing, after: saved }
          : { action: "create", entityType: "location", before: null, after: saved },
      );
      return {
        result: locationResponse(saved, (await findDefault(tx, organizationId))?.publicId),
        entityKinds: ["locations"],
        touchedSyncIds: [String(saved.syncId ?? saved.publicId)],
      };
    },
  );
};

const deleteLocation: RpcHandler = async ({ session, args, pool }) => {
  const { organizationId, userId } = session;
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "locations.deleteLocation",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      const publicId = normalizePublicId(String(args.id));
      await lockMutationResources(tx, [{ table: "locations", publicId }]);
      const existing = await findByPublicId(tx, organizationId, publicId);
      const result = { success: true };
      if (!existing) {
        return { result, entityKinds: ["locations"], touchedSyncIds: [String(args.syncId ?? publicId)] };
      }
      if (existing.deletedAt != null || existing.isActive === false) {
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => findByPublicId(tx, organizationId, publicId),
            safeCurrent,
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
      // dependents, so we never auto-unlink; the owner reassigns them first.
      guardDelete(tx, organizationId, "location", publicId, Boolean(args.cascade), { userId }, now);
      const updated = await tx
        .update(locations)
        .set({
          isActive: false,
          deletedAt: now,
          deletedByUserId: userId,
          version: atomicVersionIncrement(locations.version),
          updatedAt: now,
          updatedByUserId: userId,
        })
        .where(
          and(
            eq(locations.organizationId, organizationId),
            eq(locations.publicId, publicId),
            isNull(locations.deletedAt),
            ...(expectedVersion == null ? [] : [eq(locations.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => findByPublicId(tx, organizationId, publicId),
          safeCurrent,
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
    },
  );
};

export const locationHandlers: Record<string, RpcHandler> = {
  "locations.listLocations": listLocations,
  "locations.getLocation": getLocation,
  "locations.upsertLocation": upsertLocation,
  "locations.deleteLocation": deleteLocation,
};

export const locationMutations = ["locations.upsertLocation", "locations.deleteLocation"];
