// The one failure shape of the local service, the desktop shell and the
// window's transport: a code from ERROR_CODES, the English message (what an
// agent reads), and for a message with slots its template `key` and `params`.
// The window words a failure from these in one place (src/lib/errors.ts).
import type { Translate, TranslationParams } from "./i18n-core";

/** Every code a failure can carry. AGENTS.md names each (service/tests/error-codes-documented.test.ts). */
export const ERROR_CODES = [
  // The open business file and its lifecycle
  "LOCKED",
  "NO_BUSINESS_FILE",
  "NOT_A_BUSINESS_FILE",
  "BUSINESS_FILE_EXISTS",
  "BUSINESS_FILE_DAMAGED",
  "BUSINESS_FILE_TOO_NEW",
  "BUSINESS_FILE_TOO_OLD",
  "BUSINESS_FILE_UPGRADE_FAILED",
  "PASSPHRASE_REQUIRED",
  "PASSPHRASE_TOO_SHORT",
  "WRONG_PASSPHRASE",
  "WRONG_RECOVERY_KEY",
  "WRONG_KEYRING_SECRET",
  "RECOVERY_KEY_NOT_ISSUED",
  "UNKNOWN_BUSINESS_COUNTRY",
  "BUSINESS_CURRENCY_REQUIRED",
  // Backups
  "NO_BACKUP_FOLDER",
  "BACKUP_FOLDER_UNAVAILABLE",
  "BACKUP_FAILED",
  "BACKUP_NOT_FOUND",
  "BACKUP_DAMAGED",
  "BACKUP_SETTINGS_DAMAGED",
  "BACKUP_VERSION_UNSUPPORTED",
  "NOT_A_BACKUP",
  // Dispatch and the mutation contract
  "RPC_NOT_FOUND",
  "VALIDATION_ERROR",
  "MUTATION_IDENTITY_REQUIRED",
  "INVALID_CHANGE_SOURCE",
  "READ_CANNOT_WRITE",
  "MUTATION_IN_PROGRESS",
  "RECEIPT_CLAIM_FAILED",
  "RECEIPT_STATE_CONFLICT",
  "IDEMPOTENCY_KEY_REUSED",
  "VERSION_CONFLICT",
  "RECORD_NOT_FOUND",
  "DELETE_BLOCKED",
  "HTTP_ERROR",
  "INTERNAL_ERROR",
  // Records
  "BUSINESS_PROFILE_INCOMPLETE",
  "IMPORT_ROWS_INVALID",
  "IMPORT_FAILED",
  "SLOT_TAKEN",
  "STAFF_CLOSED",
  // Adapters and agents
  "NOT_FOUND",
  "FORBIDDEN",
  "UNSUPPORTED_MEDIA_TYPE",
  "RATE_LIMITED",
  "TOOL_NOT_FOUND",
  "AGENT_GRANT_REFUSED",
  "AGENT_NOT_ALLOWED",
  "CONNECTOR_UNSUPPORTED",
  "CONNECTOR_FOLDER_UNSAFE",
  "CONNECTOR_PIPE_REFUSED",
  // The desktop shell
  "SERVICE_STOPPED",
  "NO_UPDATE_READY",
  "KEYRING_UNAVAILABLE",
  "KEYRING_FILE_DAMAGED",
  "KEYRING_ENTRY_MISSING",
  "KEYRING_CHANGED",
  "KEYRING_AFTER_LOCK",
  // The window's transport: the service did not answer
  "SERVICE_UNREACHABLE",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);

/** A failure as it crosses a process boundary (an RPC's error body, a shell reply). */
export type ErrorBody = {
  status: number;
  code: ErrorCode;
  /** English, slots filled. */
  message: string;
  details?: Record<string, unknown>;
  /** The message's template, sent when it has slots: the window translates it and fills `params`. */
  key?: string;
  params?: TranslationParams;
};

/** A failure's own message in the reader's language: its template translated and filled, else the message as a key. */
export const messageText = (body: Partial<ErrorBody>, t: Translate) => t(body.key ?? body.message ?? "", body.params);

/** What a VERSION_CONFLICT carries (service/src/local/entity-store.ts builds it). */
export type VersionConflictDetails = {
  expectedVersion: number | null;
  currentVersion: number | null;
  current: { publicId: string | null; version: number; deletedAt: string | null } | null;
};
