// shortcut: the web-era location checks for modules still on Postgres. Each
// module's port to the business file switches its import to ./locations, whose
// fallback is the business file's default location; delete this file with the
// last of them.
import { and, eq, isNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { locations, type Location } from "../db/schema";
import { normalizePublicId } from "../lib/publicIds";
import { HttpError } from "../session";

async function findByPublicId(db: Db, organizationId: string, publicId: string): Promise<Location | null> {
  const rows = await db
    .select()
    .from(locations)
    .where(and(eq(locations.organizationId, organizationId), eq(locations.publicId, normalizePublicId(publicId))))
    .limit(1);
  return rows[0] ?? null;
}

/** The location id must point at a live location in this org; returns it normalized. */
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

/** The explicit location, else the org's only active location; 400 with none or several. */
export async function resolveRequiredLocation(db: Db, organizationId: string, provided: unknown): Promise<string> {
  const raw = typeof provided === "string" ? provided.trim() : "";
  if (raw) return requireLocation(db, organizationId, raw);
  const rows = await db
    .select()
    .from(locations)
    .where(
      and(
        eq(locations.organizationId, organizationId),
        isNull(locations.deletedAt),
        or(isNull(locations.isActive), eq(locations.isActive, true)),
      ),
    )
    .limit(2);
  if (rows.length !== 1) throw new HttpError(400, "Location is required");
  return rows[0].publicId;
}
