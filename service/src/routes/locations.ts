// Locations domain: physical business locations (warehouse / store / office /
// garage / site) on the business file. Canonical CRUD following customers.ts:
// mutation receipts, stable LOC- public ids, soft-delete + version, History,
// and the dependent-aware delete guard (references from items/catalog/
// personnel/vehicles/ROs/appointments/POs/stock counts/register closures are
// MANUAL blockers: a mandatory field must never be silently unlinked).
import { and, asc, desc, eq, isNull, ne, or } from "drizzle-orm";

import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { FieldError } from "../local/imports";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { locations, type Location } from "../local/schema";
import { HttpError } from "../session";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { LOCATION_TYPES } from "../../../src/shared/vocabularies";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { findByPublicId, softDelete } from "../local/entity-store";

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
  return { ...row, isDefault: row.publicId === defaultId };
}

const NOT_DELETED = () =>
  and(
    isNull(locations.deletedAt),
    or(isNull(locations.isActive), eq(locations.isActive, true)),
  );

/**
 * The default location: the live one marked default, else the oldest live one,
 * so there is exactly one while any location exists (also after the marked one
 * is deleted or an undo clears its mark). Null when there is none.
 */
async function findDefault(db: Db): Promise<Location | null> {
  const [row] = await db
    .select()
    .from(locations)
    .where(NOT_DELETED())
    .orderBy(desc(locations.isDefault), asc(locations.createdAt), asc(locations.publicId))
    .limit(1);
  return row ?? null;
}

/**
 * A location id a caller names: it must point at a live location (a 400
 * otherwise). Returns the normalized id.
 */
export async function requireLocation(db: Db, value: unknown): Promise<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) throw new HttpError(400, "Location is required");
  if (!safeNormalizePublicId(raw)) throw new HttpError(400, "Location is invalid");
  const row = await findByPublicId(db, locations, raw);
  if (!row || row.deletedAt != null || row.isActive === false) {
    throw new HttpError(400, "Location not found");
  }
  return row.publicId;
}

/** An edit's location: the validated id when the caller sent one, else undefined (keep the current one). */
export async function optionalLocation(db: Db, value: unknown): Promise<string | undefined> {
  return value != null && String(value).trim() !== "" ? requireLocation(db, value) : undefined;
}

/**
 * The location for a new record, the one rule every create uses: the id the
 * caller sent (validated), else the first location the record inherits (its
 * vehicle's, its staff member's, its item's), else the default location. A file
 * with no location is a 400, so every new row has one.
 */
export async function resolveLocation(
  db: Db,
  provided: unknown,
  ...inherited: Array<string | null | undefined>
): Promise<string> {
  const explicit = await optionalLocation(db, provided);
  if (explicit) return explicit;
  const fromRecord = inherited.find((id) => id);
  if (fromRecord) return fromRecord;
  const fallback = await findDefault(db);
  if (!fallback) throw new HttpError(400, "Location is required");
  return fallback.publicId;
}

/**
 * For an import: the live location a file's cell names, by its name, code or
 * public id (ignoring case), or the default location for a blank cell. A value
 * that matches none is the row's error; no location is ever created. The
 * locations are read once, for the whole file.
 */
export async function importLocationMatcher(db: Db) {
  const byKey = new Map<string, Location>();
  for (const row of await db.select().from(locations).where(NOT_DELETED())) {
    for (const key of [row.publicId, row.code, row.name]) if (key && !byKey.has(key.toLowerCase())) byKey.set(key.toLowerCase(), row);
  }
  const fallback = await findDefault(db);
  return (value: string | undefined) => {
    const found = value ? byKey.get(value.toLowerCase()) : fallback;
    if (found) return { locationId: found.publicId, locationName: found.name };
    throw new FieldError("location", value ? "No location has this name or code" : "This business file has no location yet");
  };
}

// ── handlers ─────────────────────────────────────────────────────────────

const listLocations = defineHandler(async ({ db, session }) => {
  const rows = await db.select().from(locations).where(NOT_DELETED()).orderBy(asc(locations.name));
  const defaultId = (await findDefault(db))?.publicId;
  return rows.map((row) => locationResponse(row, defaultId));
});

const getLocation = defineHandler(async ({ db, session, args }) => {
  const id = String(args.id ?? "");
  if (!id) return null;
  const row = await findByPublicId(db, locations, id);
  if (!row || row.isActive === false || row.deletedAt != null) return null;
  return locationResponse(row, (await findDefault(db))?.publicId);
});

const safeCurrent = (row: Location) => ({
  id: row.publicId,
  name: row.name,
  code: row.code,
  version: row.version,
  deletedAt: row.deletedAt,
});

const upsertLocation = defineHandler(async ({ pool, session, args }) => {
  const type = String(args.type ?? "warehouse");
  if (!isEnumValue(LOCATION_TYPES, type)) throw new HttpError(400, "Invalid location type");
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Location name is required");
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await findByPublicId(tx, locations, String(args.id)) : null;
      if (existing?.deletedAt != null) throw new HttpError(409, "Location was deleted");
      let code = typeof args.code === "string" ? args.code.trim() : "";
      if (!code) {
        const prefix = TYPE_CODE_PREFIX[type] ?? "LOC";
        const rows = await tx.select({ code: locations.code }).from(locations).where(NOT_DELETED());
        const pattern = new RegExp(`^${prefix}-(\\d+)$`, "i");
        const max = rows.reduce((value, row) => {
          const match = row.code ? pattern.exec(row.code.trim()) : null;
          return match ? Math.max(value, Number(match[1])) : value;
        }, 0);
        code = `${prefix}-${String(max + 1).padStart(2, "0")}`;
      }
      // Only ever set: the default changes by choosing another location.
      const makeDefault = args.isDefault === true || (!existing && !(await findDefault(tx)));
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
            version: atomicVersionIncrement(locations.version),
            updatedAt: now,
          })
          .where(
            and(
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
                loadCurrent: () => findByPublicId(tx, locations, existing.publicId),
                safeCurrent,
              });
      } else {
        const publicId = args.id
          ? normalizePublicId(String(args.id))
          : allocatePublicId(tx, "locations");
        saved = (
          await tx
            .insert(locations)
            .values({
              publicId,
              createdAt: now,
              ...buildCreateSyncFields({ now }),
              ...payload,
            })
            .returning()
        )[0]!;
      }
      if (makeDefault) {
        await tx
          .update(locations)
          .set({ isDefault: false, version: atomicVersionIncrement(locations.version), updatedAt: now })
          .where(
            and(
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
        result: locationResponse(saved, (await findDefault(tx))?.publicId),
      };
    },
  );
});

const deleteLocation = defineHandler(async ({ session, args, pool }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    // Every reference is a MANUAL blocker: locationId is mandatory on its
    // dependents, so we never auto-unlink; the owner reassigns them first.
    await softDelete({ db: tx, session, args }, locations, { id: args.id, expectedVersion, what: "Location", entityType: "location" });
    return { result: { success: true } };
  }));

export const locationHandlers = {
  "locations.listLocations": listLocations,
  "locations.getLocation": getLocation,
  "locations.upsertLocation": upsertLocation,
  "locations.deleteLocation": deleteLocation,
} satisfies RpcTable<RpcHandler>;
