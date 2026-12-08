// The service's side of public ids: drawing a collision-free one for a table,
// and seeding the draw for the sample business file. The shape, the prefixes
// and the normalizers are src/shared/public-ids.ts, which the window uses too.
import { PUBLIC_ID_PREFIXES, publicIdWith, type PublicIdTableName } from "../../../src/shared/public-ids";

export {
  PUBLIC_ID_PATTERN,
  PUBLIC_ID_PREFIXES,
  normalizePublicId,
  safeNormalizePublicId,
  type PublicIdTableName,
} from "../../../src/shared/public-ids";

const MAX_PUBLIC_ID_ATTEMPTS = 32;

let fillRandom = (bytes: Uint8Array) => crypto.getRandomValues(bytes);

/**
 * Draws public ids from `next` (uniform in [0, 1)) instead of the system's
 * random source until the returned restore runs: the sample business file's
 * seeded ids (src/local/sample-business.ts). Public ids are not secrets.
 */
export function drawPublicIdsFrom(next: () => number) {
  const previous = fillRandom;
  fillRandom = (bytes) => bytes.map(() => Math.floor(next() * 256));
  return () => void (fillRandom = previous);
}

export function generatePublicIdCandidate(tableName: PublicIdTableName) {
  return publicIdWith(PUBLIC_ID_PREFIXES[tableName], (bytes) => fillRandom(bytes));
}

/**
 * Allocate a collision-free public id. `exists` checks whether a candidate is
 * already taken (org-scoped lookup lives in the caller so this stays storage
 * agnostic and reusable across tables).
 */
export async function allocatePublicId(
  tableName: PublicIdTableName,
  exists: (candidate: string) => Promise<boolean>,
) {
  for (let attempt = 0; attempt < MAX_PUBLIC_ID_ATTEMPTS; attempt += 1) {
    const candidate = generatePublicIdCandidate(tableName);
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
  throw new Error(`Unable to allocate public ID for ${tableName}`);
}
