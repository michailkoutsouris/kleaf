// The one failure shape of the local service, the desktop shell and the
// window's transport: a code from ERROR_CODES, the English message (what an
// agent reads), and for a message with slots its template `key` and `params`.
// The window words a failure from these in one place (src/lib/errors.ts).
import type { AgentArea } from "./agent-access";
import type { IssuerDetail } from "./business-documents";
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
  "MUTATION_WITHOUT_RECEIPT",
  "INVALID_CHANGE_SOURCE",
  "READ_CANNOT_WRITE",
  "IDEMPOTENCY_KEY_REUSED",
  "VERSION_CONFLICT",
  "RECORD_NOT_FOUND",
  "DELETE_BLOCKED",
  "STATUS_CHANGE_REFUSED",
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

/** A row an import can't take: its row number in the file (the header is row 1), the field and why. */
export interface ImportRowError {
  row: number;
  field: string | null;
  message: string;
}

/** A group of records that depend on another (a delete's or a reversal's blockers). */
export interface Dependent {
  label: string;
  count: number;
}

/** One entry in a DELETE_BLOCKED refusal (DeleteAnalysis rows carry `key` and `kind`). */
interface DeleteBlockedItem extends Dependent {
  key?: string;
  kind?: "cascade" | "manual";
}

/** What a DELETE_BLOCKED refusal carries (service/src/local/deleteGuard.ts builds it). */
export interface DeleteBlockedDetails {
  entityType?: string;
  publicId?: string;
  blockers: DeleteBlockedItem[];
  cascadeable?: DeleteBlockedItem[];
  manual: DeleteBlockedItem[];
  canDelete?: boolean;
  canCascade?: boolean;
}

/** What a VERSION_CONFLICT carries (service/src/local/entity-store.ts builds it). */
export type VersionConflictDetails = {
  expectedVersion: number | null;
  currentVersion: number | null;
  current: { publicId: string | null; version: number; deletedAt: number | null } | null;
};

/** One argument a call got wrong (VALIDATION_ERROR). */
export interface FieldProblem {
  /** Where it is, as a path: items[0].quantity. */
  field: string;
  problem: string;
  /** What it may be, when that is a short list. */
  allowed?: readonly unknown[];
}

/** Why a grant does not allow its agent's call (AGENT_NOT_ALLOWED). */
export type NotAllowedDetails =
  | { why: "area_off"; area: AgentArea }
  | { why: "wrong_tool"; tool: string }
  /** `whole`: the operation is about money and nothing else, or needs an amount, so leaving fields out does not help. */
  | { why: "prices_off"; whole?: true }
  | { why: "reading_off" | "changing_off" | "never_for_agents" };

/** Details each error code may carry across the service, desktop shell and window boundary. */
interface ErrorDetailsMap {
  DELETE_BLOCKED: DeleteBlockedDetails;
  VERSION_CONFLICT: VersionConflictDetails;
  RECORD_NOT_FOUND: { id: string };
  /** `arguments`: what the operation takes, described for an agent (service/src/local/agent-arguments.ts). */
  VALIDATION_ERROR: { fields: FieldProblem[]; arguments?: unknown };
  /** `allowed`: the statuses a plain change may move the record to from where it is. */
  STATUS_CHANGE_REFUSED: { record: string; from: string | null; to: string; allowed: readonly string[] };
  RATE_LIMITED: { retryAfterSeconds: number };
  RPC_NOT_FOUND: { didYouMean: string[] };
  AGENT_GRANT_REFUSED: { why: "no_token" | "unknown" | "paused" };
  AGENT_NOT_ALLOWED: NotAllowedDetails;
  BUSINESS_PROFILE_INCOMPLETE: { missing: IssuerDetail[] };
  IMPORT_ROWS_INVALID: { errors: ImportRowError[] };
  IMPORT_FAILED: { errors: ImportRowError[] };
  BUSINESS_FILE_TOO_OLD: { schemaVersion: number };
  BUSINESS_FILE_TOO_NEW: { schemaVersion: number; appSchemaVersion: number };
  BUSINESS_FILE_UPGRADE_FAILED: { schemaVersion: number; appSchemaVersion: number };
  STAFF_CLOSED: { availability: string | null; notes: string | null };
}

type ErrorDetailsByCode = {
  [C in ErrorCode]: C extends keyof ErrorDetailsMap ? ErrorDetailsMap[C] : undefined;
};

/** The typed details for code `C`, or `undefined` when that code carries none. */
export type ErrorDetails<C extends ErrorCode = ErrorCode> = ErrorDetailsByCode[C];

/** One failure shape for a given code `C` (covariant in `C`, used by constructors and partial shell replies). */
export type ErrorBodyFor<C extends ErrorCode = ErrorCode> = {
  status: number;
  code: C;
  /** English, slots filled. */
  message: string;
  details?: ErrorDetails<C>;
  /** The message's template, sent when it has slots: the window translates it and fills `params`. */
  key?: string;
  params?: TranslationParams;
};

/** A failure as it crosses a process boundary (an RPC's error body, a shell reply), narrowed by `code`. */
export type ErrorBody<C extends ErrorCode = ErrorCode> = { [K in C]: ErrorBodyFor<K> }[C];

/** A failure's own message in the reader's language: its template translated and filled, else the message as a key. */
export const messageText = (body: Partial<ErrorBodyFor>, t: Translate) => t(body.key ?? body.message ?? "", body.params);
