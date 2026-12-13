// A business file on disk (ADR-0002), named once for the local service, the
// desktop shell and the window: a folder ending in .kleaf that holds these
// files (plus the database's -wal/-shm while open). No imports: the main
// process and the preload bundle it.

export const BUSINESS_FILE_EXTENSION = ".kleaf";
export const BACKUP_EXTENSION = ".kleaf-backup";

/** The files in a business file's folder. `backups` exists once a backup folder is chosen. */
export const BUSINESS_FILE = {
  database: "business.db",
  envelope: "key-envelope.json",
  backups: "backups.json",
} as const;

export type BusinessFileKind = "business-file" | "damaged" | "not-a-business-file";

/**
 * Classifies a folder from which of its two required files exist: both make a
 * business file, only one makes a damaged business file (so the service reports
 * BUSINESS_FILE_DAMAGED instead of refusing it as another folder), and neither
 * means it is not a business file.
 */
export function classifyBusinessFile(exists: (file: string) => boolean): BusinessFileKind {
  const hasEnvelope = exists(BUSINESS_FILE.envelope);
  const hasDatabase = exists(BUSINESS_FILE.database);
  if (hasEnvelope && hasDatabase) return "business-file";
  if (hasEnvelope || hasDatabase) return "damaged";
  return "not-a-business-file";
}

/** How many automatic backups are kept; older ones are deleted. */
export const AUTOMATIC_BACKUPS_KEPT = 14;

/** A business file's name as people see it: its folder's name without .kleaf. */
export const businessFileName = (path: string) =>
  (path.split(/[\\/]/).pop() ?? path).replace(new RegExp(`\\${BUSINESS_FILE_EXTENSION}$`), "");

/** `path` with the business file extension, added when the person typed a name without it. */
export const withBusinessFileExtension = (path: string) =>
  path.endsWith(BUSINESS_FILE_EXTENSION) ? path : `${path}${BUSINESS_FILE_EXTENSION}`;
