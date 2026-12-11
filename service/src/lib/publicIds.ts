// The service's side of public ids: drawing a collision-free one for a table.
// The shape, the prefixes and the normalizers are src/shared/public-ids.ts,
// which the window uses too.
import { eq } from "drizzle-orm";

import { PUBLIC_ID_PREFIXES, publicIdWith, type PublicIdPrefix, type PublicIdTableName } from "../../../src/shared/public-ids";
import type { LocalDb } from "../local/database";
import * as schema from "../local/schema";

export {
  PUBLIC_ID_PATTERN,
  PUBLIC_ID_PREFIXES,
  normalizePublicId,
  safeNormalizePublicId,
  type PublicIdTableName,
} from "../../../src/shared/public-ids";

/** Fills `bytes` with random values; the system's source unless a business file was opened with its own. */
export type RandomBytes = (bytes: Uint8Array) => Uint8Array;

/** A table that keeps its rows by public id (tax codes and groups are settings lists, not tables). */
export type PublicIdTable = Exclude<PublicIdTableName, "taxCodes" | "taxGroups">;

const MAX_PUBLIC_ID_ATTEMPTS = 32;

/** The id source of each open business file's write connection, when it was given one. */
const idSources = new WeakMap<LocalDb, RandomBytes>();

/**
 * Draws the public ids written through `db` from `randomBytes`: the sample
 * business file's seeded ids (the service passes the `create` option on).
 * Public ids are not secrets.
 */
export function drawPublicIdsFrom(db: LocalDb, randomBytes: RandomBytes) {
  idSources.set(db, randomBytes);
}

/**
 * A public id for a new row of `table`, checked against the ids it already
 * holds (deleted rows too). Synchronous, as SQLite is, so History undo's
 * synchronous writers can call it.
 */
export function allocatePublicId(db: LocalDb, table: PublicIdTable): string {
  const source = schema[table];
  for (let attempt = 0; attempt < MAX_PUBLIC_ID_ATTEMPTS; attempt += 1) {
    const candidate = publicIdWith(PUBLIC_ID_PREFIXES[table], idSources.get(db));
    const taken = db.select({ id: source.id }).from(source).where(eq(source.publicId, candidate)).limit(1).get();
    if (!taken) return candidate;
  }
  throw new Error(`Unable to allocate public ID for ${table}`);
}

/** `publicId` under `prefix`: a record made from another keeps its source's suffix (QUO-AB12CD34 → SAL-AB12CD34). */
export const rePrefixPublicId = (publicId: string, prefix: PublicIdPrefix) =>
  `${prefix}-${publicId.slice(publicId.indexOf("-") + 1)}`;
