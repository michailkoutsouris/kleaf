import { Packr, Unpackr } from "msgpackr";

import { t } from "@/lib/i18n";
import { queryClient } from "@/lib/query-client";
import {
  createClientMutationId,
  getRpcScopeContext,
  RpcError,
} from "@/lib/rpc-client";

const organizationHeaders = (): Record<string, string> => {
  const organizationId = getRpcScopeContext().organizationId;
  return organizationId
    ? { "X-Korvin-Organization-Id": organizationId }
    : {};
};

const assertOrganizationResponse = (response: Response): void => {
  const responseOrganizationId = response.headers.get(
    "X-Korvin-Organization-Id",
  );
  const activeOrganizationId = getRpcScopeContext().organizationId;
  if (
    responseOrganizationId &&
    activeOrganizationId &&
    responseOrganizationId !== activeOrganizationId
  ) {
    throw new RpcError({
      status: 409,
      code: "ORG_CONTEXT_CHANGED",
      message: t("The active organization changed. Refresh and try again."),
    });
  }
};

const packr = new Packr();
const unpackr = new Unpackr();

/**
 * Drop all client-side cached server data so the next load re-hydrates from the
 * server. Clears the in-memory TanStack Query cache and best-effort deletes any
 * stale legacy IndexedDB from the retired local-first engine.
 */
async function clearCachedServerState(): Promise<void> {
  queryClient.clear();
  try {
    indexedDB.deleteDatabase("lmkorvin-local-sync");
  } catch {
    // Best-effort — the legacy DB (retired local-first engine) may not exist.
  }
}

/**
 * Backup format version (the msgpack payload). v2 = full org snapshot, imported
 * additively across any org (publicIds preserved). The file on disk is always
 * AES-GCM encrypted with the user's password (see {@link encryptBackup}).
 */
export const CURRENT_BACKUP_VERSION = 2;

export interface BackupData {
  version: number;
  exportedAt?: number;
  organizationId?: string;
  organizationName?: string;
  /** `{ tableName: rows[] }` for every backupable org-scoped table. */
  tables: Record<string, Array<Record<string, unknown>>>;
}

export interface ImportConflict {
  table: string;
  publicId: string;
  label: string;
  existing: Record<string, unknown>;
  incoming: Record<string, unknown>;
}

export interface ImportAnalysis {
  adds: number;
  identical: number;
  conflicts: ImportConflict[];
}

export type ImportDecision = "existing" | "imported" | "both";
/** `{ [table]: { [publicId]: decision } }` */
export type ImportDecisionMap = Record<string, Record<string, ImportDecision>>;

const errorFromResponse = async (
  response: Response,
  fallback: string,
): Promise<Error> => {
  const payload = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return new Error(payload?.error || fallback);
};

/* ── Encryption (AES-GCM, key derived from the password via PBKDF2) ───────── */

// File layout: magic "LMKE" (4) | version (1) | salt (16) | iv (12) | ciphertext
const ENC_MAGIC = [0x4c, 0x4d, 0x4b, 0x45]; // "LMKE"
const ENC_VERSION = 1;
const ENC_HEADER_LEN = 4 + 1 + 16 + 12;
const PBKDF2_ITERATIONS = 210_000;

const deriveAesKey = async (password: string, salt: Uint8Array<ArrayBuffer>) => {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
};

const encryptBackup = async (
  packed: Uint8Array<ArrayBuffer>,
  password: string,
): Promise<Uint8Array> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, packed),
  );
  const out = new Uint8Array(ENC_HEADER_LEN + cipher.length);
  out.set(ENC_MAGIC, 0);
  out[4] = ENC_VERSION;
  out.set(salt, 5);
  out.set(iv, 21);
  out.set(cipher, ENC_HEADER_LEN);
  return out;
};

const decryptBackup = async (
  file: Uint8Array,
  password: string,
): Promise<Uint8Array> => {
  const validHeader =
    file.length > ENC_HEADER_LEN &&
    ENC_MAGIC.every((b, i) => file[i] === b);
  if (!validHeader) {
    throw new Error(t("This file isn't a valid LM Korvin backup (.lmkorvin)"));
  }
  const salt = file.slice(5, 21);
  const iv = file.slice(21, ENC_HEADER_LEN);
  const cipher = file.slice(ENC_HEADER_LEN);
  const key = await deriveAesKey(password, salt);
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher),
    );
  } catch {
    throw new Error(t("Wrong password, or the backup file is corrupted"));
  }
};

/* ── Export / import ──────────────────────────────────────────────────────── */

/**
 * Export the whole organization → an encrypted `.lmkorvin` file. A password is
 * required (the snapshot can contain customer/financial data).
 */
export const exportData = async (password: string): Promise<Uint8Array> => {
  if (!password) throw new Error(t("A password is required to export"));
  const response = await fetch("/api/organization/export-data", {
    credentials: "include",
    headers: organizationHeaders(),
  });
  assertOrganizationResponse(response);
  if (!response.ok) {
    throw await errorFromResponse(response, t("Failed to export data"));
  }
  const backup = (await response.json()) as BackupData;
  // msgpackr types pack() as Buffer; at runtime it's a plain Uint8Array here.
  return encryptBackup(packr.pack(backup) as unknown as Uint8Array<ArrayBuffer>, password);
};

/**
 * Decrypt + decode an LM Korvin backup file with its password.
 */
export const importData = async (
  fileData: ArrayBuffer,
  password: string,
): Promise<BackupData> => {
  if (!password) throw new Error(t("Enter the backup's password"));
  const decrypted = await decryptBackup(new Uint8Array(fileData), password);
  let backup: BackupData;
  try {
    backup = unpackr.unpack(decrypted) as BackupData;
  } catch {
    throw new Error(t("Couldn't read the backup after decryption"));
  }
  if (
    !backup ||
    typeof backup !== "object" ||
    typeof backup.version !== "number" ||
    backup.version < CURRENT_BACKUP_VERSION ||
    typeof backup.tables !== "object" ||
    backup.tables === null
  ) {
    throw new Error(
      t("This backup was created by an older, incompatible version and can't be imported"),
    );
  }
  return backup;
};

/**
 * Phase 1: classify a backup against the current org (adds / identical /
 * conflicts) without writing anything.
 */
export const analyzeImport = async (
  backupData: BackupData,
): Promise<ImportAnalysis> => {
  const response = await fetch("/api/organization/import-analyze", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...organizationHeaders(),
    },
    body: JSON.stringify({ tables: backupData.tables }),
  });
  assertOrganizationResponse(response);
  if (!response.ok) {
    throw await errorFromResponse(response, t("Failed to analyze backup"));
  }
  return (await response.json()) as ImportAnalysis;
};

/**
 * Phase 2: additively merge a backup using the user's conflict decisions, then
 * clear the local-first cache so the next load re-hydrates from the server.
 */
export const applyImport = async (
  backupData: BackupData,
  decisions: ImportDecisionMap,
): Promise<{ added: number; replaced: number; copied: number; skipped: number }> => {
  const response = await fetch("/api/organization/import-apply", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": createClientMutationId(),
      ...organizationHeaders(),
    },
    body: JSON.stringify({ tables: backupData.tables, decisions }),
  });
  assertOrganizationResponse(response);
  if (!response.ok) {
    throw await errorFromResponse(response, t("Failed to import backup"));
  }
  const result = (await response.json()) as {
    added: number;
    replaced: number;
    copied: number;
    skipped: number;
  };
  await clearCachedServerState();
  return result;
};

/**
 * Delete ALL of the organization's business data (every org-scoped table) while
 * keeping the organization itself and its settings. Clears the local-first
 * cache afterwards so the wiped data doesn't resurrect from IndexedDB.
 */
export const deleteAllData = async (): Promise<void> => {
  const response = await fetch("/api/organization/data", {
    method: "DELETE",
    credentials: "include",
    headers: {
      "Idempotency-Key": createClientMutationId(),
      ...organizationHeaders(),
    },
  });
  assertOrganizationResponse(response);
  if (!response.ok) {
    throw await errorFromResponse(response, t("Failed to delete data"));
  }
  await clearCachedServerState();
};

/**
 * Delete the current organization and all associated organization-scoped data.
 */
export const deleteOrganizationAndData = async (): Promise<void> => {
  const response = await fetch("/api/organization/delete-with-data", {
    method: "DELETE",
    credentials: "include",
    headers: {
      "Idempotency-Key": createClientMutationId(),
      ...organizationHeaders(),
    },
  });
  assertOrganizationResponse(response);
  if (!response.ok) {
    throw await errorFromResponse(response, t("Failed to delete organization"));
  }
  await clearCachedServerState();
};

/** Create a downloadable blob from packed (encrypted) backup data. */
export const createBackupBlob = (data: Uint8Array): Blob => {
  const array = Array.from(data);
  return new Blob([new Uint8Array(array)], {
    type: "application/octet-stream",
  });
};

/** backup-MM-DD-YYYY-hhmmss.lmkorvin */
export const generateBackupFilename = (): string => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const year = now.getFullYear();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  return `backup-${month}-${day}-${year}-${hours}${minutes}${seconds}.lmkorvin`;
};
