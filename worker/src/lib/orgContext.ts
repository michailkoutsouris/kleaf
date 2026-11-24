import { eq } from "drizzle-orm";
import type { Pool, PoolClient } from "@neondatabase/serverless";
import type { Auth } from "../auth";
import { resolveAuthSession } from "../session";
import type { Db } from "../db/client";
import { profiles } from "../db/schema";

/**
 * Org + user context helpers — port of convex/auth/sessionContext.ts and the
 * user-context shape built in convex/auth/httpApi.ts. Membership/organization
 * rows live in Better Auth's `member`/`organization` Postgres tables (quoted
 * camelCase columns); business preferences live in the `profiles` table.
 */

export interface NormalizedOrganization {
  id: string;
  name: string;
  slug: string;
  role: string;
  companyName: string;
  taxId: string;
  gemiNumber: string;
  gemiOffice: string;
  taxOffice: string;
  registryManaged: boolean;
  registrySource?: "gemi";
  businessProfession: string;
  street: string;
  streetNumber: string;
  city: string;
  postalCode: string;
  region: string;
}

function parseMetadata(metadata: unknown): Record<string, unknown> {
  if (!metadata) return {};
  if (typeof metadata === "string") {
    try {
      return JSON.parse(metadata) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return typeof metadata === "object"
    ? (metadata as Record<string, unknown>)
    : {};
}

export function normalizeOrganization(
  row: Record<string, any> | null,
  role: string,
): NormalizedOrganization {
  const metadata = parseMetadata(row?.metadata);
  const legacyTaxOffice = String(metadata.taxOffice || "");
  const registrySource =
    metadata.registrySource === "gemi" ? ("gemi" as const) : undefined;

  return {
    id: row?.id || "",
    name: row?.name || "",
    slug: row?.slug || "",
    role: role || "viewer",
    companyName: String(metadata.companyName || row?.name || ""),
    taxId: String(metadata.taxId || ""),
    gemiNumber: String(metadata.gemiNumber || ""),
    gemiOffice: String(metadata.gemiOffice || legacyTaxOffice),
    taxOffice: legacyTaxOffice,
    registryManaged:
      metadata.registryManaged === true || metadata.registryManaged === "true",
    ...(registrySource ? { registrySource } : {}),
    businessProfession: String(metadata.businessProfession || ""),
    street: String(metadata.street || ""),
    streetNumber: String(metadata.streetNumber || ""),
    city: String(metadata.city || ""),
    postalCode: String(metadata.postalCode || ""),
    region: String(metadata.region || ""),
  };
}

export async function resolveOrganizations(
  pool: Pool,
  userId: string,
): Promise<NormalizedOrganization[]> {
  const { rows: members } = await pool.query(
    'SELECT "organizationId", "role" FROM "member" WHERE "userId" = $1',
    [userId],
  );
  const out: NormalizedOrganization[] = [];
  for (const m of members) {
    const { rows } = await pool.query(
      'SELECT * FROM "organization" WHERE "id" = $1 LIMIT 1',
      [m.organizationId],
    );
    out.push(normalizeOrganization(rows[0] ?? null, m.role || "viewer"));
  }
  return out;
}

export interface UserContext {
  user: {
    id: string;
    email: string;
    name?: string | null;
    image?: string | null;
    firstName?: string | null;
    lastName?: string | null;
  };
  activeOrganizationId: string | null;
  preferences: typeof profiles.$inferSelect | null;
  organizations: NormalizedOrganization[];
  activeOrganization: NormalizedOrganization | null;
}

export async function resolveUserContext(
  auth: Auth,
  pool: Pool,
  db: Db,
  headers: Headers,
): Promise<UserContext | null> {
  const session = await resolveAuthSession(auth, headers);
  if (!session?.user) return null;

  const user = session.user as UserContext["user"];
  const activeOrganizationId =
    (session.session as { activeOrganizationId?: string | null })
      .activeOrganizationId ?? null;

  const organizations = await resolveOrganizations(pool, user.id);
  const activeOrganization =
    organizations.find((o) => o.id === activeOrganizationId) ||
    organizations[0] ||
    null;

  const prefRows = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, user.id))
    .limit(1);

  return {
    user,
    activeOrganizationId,
    preferences: prefRows[0] ?? null,
    organizations,
    activeOrganization,
  };
}

function fallbackNameParts(name: unknown): string[] {
  return typeof name === "string"
    ? name.trim().split(/\s+/).filter(Boolean)
    : [];
}

// Mirrors buildUserContextResponse in convex/auth/httpApi.ts.
export function buildUserContextResponse(ctx: UserContext) {
  const parts = fallbackNameParts(
    [ctx.user.firstName, ctx.user.lastName].filter(Boolean).join(" ") ||
      ctx.user.name ||
      "",
  );
  return {
    userId: ctx.user.id,
    email: ctx.user.email,
    first_name: ctx.user.firstName || parts[0] || "",
    last_name: ctx.user.lastName || parts.slice(1).join(" ") || "",
    theme: ctx.preferences?.theme || "light",
    language: ctx.preferences?.language || "el",
    borderRadius: ctx.preferences?.borderRadius || "rounded",
    pinnedOperations: ctx.preferences?.pinnedOperations || [],
    preferencesVersion: Number(ctx.preferences?.version ?? 0),
    avatarUrl: ctx.user.image || null,
    activeOrganizationId: ctx.activeOrganization?.id || null,
    hasOrganization: ctx.organizations.length > 0,
    organization: ctx.activeOrganization,
    organizations: ctx.organizations,
  };
}

// Org-scoped business tables to purge on "delete organization with data".
// Excludes global (productServiceTemplates) and user-scoped tables.
export const ORG_SCOPED_TABLES = [
  "settings",
  "suppliers",
  "bills",
  "products_services",
  "customers",
  "personnel",
  "sales",
  "register_closures",
  "customer_sales",
  "customer_sale_items",
  "customer_sale_item_stock_impacts",
  "bookings",
  "booking_documents",
  "accommodation_config",
  "tax_submissions",
  "mydata_submissions",
  "platform_credentials",
  "platform_sync_logs",
  "platform_webhooks",
  "webhook_events",
  "processed_emails",
  "inventory_suppliers",
  "inventory_supplier_contacts",
  "inventory_categories",
  "inventory_items",
  "inventory_item_suppliers",
  "inventory_stock_movements",
  "inventory_stock_counts",
  "inventory_stock_count_items",
  "product_inventory_components",
  "product_service_suppliers",
  "product_service_bundle_components",
  "invoices",
  "purchase_orders",
  "purchase_order_items",
  "purchase_order_receipts",
  "purchase_order_receipt_items",
  "vehicles",
  "repair_orders",
  "repair_order_items",
  "service_appointments",
  "vehicle_sales_listings",
  "rental_agreements",
  "calendar_events",
  "calendar_sources",
  "domain_events",
  "activity_log",
  "feature_requests",
  "bug_reports",
  "mutation_receipts",
] as const;

export async function deleteOrganizationData(
  pool: Pool,
  organizationId: string,
  transactionClient?: PoolClient,
) {
  const queryable = transactionClient ?? pool;
  for (const table of ORG_SCOPED_TABLES) {
    // A surrounding fail-closed executor owns the current receipt. Deleting it
    // before completion would make the bulk mutation impossible to commit.
    if (transactionClient && table === "mutation_receipts") continue;
    // table names are from a fixed allow-list above (not user input)
    await queryable.query(
      `DELETE FROM "${table}" WHERE "organization_id" = $1`,
      [organizationId],
    );
  }
}

/**
 * Tables excluded from a PORTABLE backup (export/import):
 *  - `mutation_receipts` — idempotency receipts must never travel (would break
 *    dedup of replayed mutations on the restored org).
 *  - logs/events (`domain_events`, `platform_sync_logs`, `webhook_events`,
 *    `processed_emails`) — operational, no business state.
 *  - `platform_credentials` / `platform_webhooks` — hold OAuth tokens/secrets;
 *    never write secrets into a user-downloadable file.
 * They're still purged by {@link deleteOrganizationData} (full org delete).
 */
const BACKUP_SKIP_TABLES = new Set<string>([
  "mutation_receipts",
  "domain_events",
  "activity_log",
  "platform_sync_logs",
  "webhook_events",
  "processed_emails",
  "platform_credentials",
  "platform_webhooks",
]);

/** Org-scoped tables captured in a portable backup snapshot. */
export const BACKUP_TABLES = ORG_SCOPED_TABLES.filter(
  (table) => !BACKUP_SKIP_TABLES.has(table),
);

export type OrganizationBackupTables = Record<
  string,
  Array<Record<string, unknown>>
>;

/** Read every backupable org-scoped table for one org → `{ table: rows[] }`. */
export async function exportOrganizationData(
  pool: Pool,
  organizationId: string,
): Promise<OrganizationBackupTables> {
  const out: OrganizationBackupTables = {};
  for (const table of BACKUP_TABLES) {
    const res = await pool.query(
      `SELECT * FROM "${table}" WHERE "organization_id" = $1`,
      [organizationId],
    );
    out[table] = res.rows as Array<Record<string, unknown>>;
  }
  return out;
}

/**
 * Delete org-scoped business data while keeping the organization row itself.
 * `keepSettings` preserves the `settings` row (currency/config) — used by the
 * "Delete all data" action; a full restore clears settings too and re-inserts
 * them from the backup. Runs in one transaction.
 */
export async function clearOrganizationData(
  pool: Pool,
  organizationId: string,
  options?: {
    tables?: readonly string[];
    keepSettings?: boolean;
    transactionClient?: PoolClient;
  },
) {
  const tables = (options?.tables ?? ORG_SCOPED_TABLES).filter(
    (table) =>
      table !== "mutation_receipts" &&
      !(options?.keepSettings && table === "settings"),
  );
  const ownsTransaction = !options?.transactionClient;
  const client = options?.transactionClient ?? (await pool.connect());
  try {
    if (ownsTransaction) await client.query("BEGIN");
    for (const table of tables) {
      await client.query(
        `DELETE FROM "${table}" WHERE "organization_id" = $1`,
        [organizationId],
      );
    }
    if (ownsTransaction) await client.query("COMMIT");
  } catch (error) {
    if (ownsTransaction) {
      await client.query("ROLLBACK").catch(() => undefined);
    }
    throw error;
  } finally {
    if (ownsTransaction) client.release();
  }
}

// ── Additive cross-org import (merge) ──────────────────────────────────────
//
// Import ADDS a backup's rows into the target org without wiping existing data,
// and works across orgs (preserving publicIds). Mechanics:
//  - Every imported row gets a FRESH internal `id` (UUIDs are globally unique;
//    a coexisting source org would otherwise collide). Internal-id references
//    between imported rows (e.g. `customerSaleId`) are remapped consistently via
//    a global id map, so parent/child links survive.
//  - `publicId` is PRESERVED (per-org unique → safe in any org) unless a
//    conflict is resolved as "keep both", which re-keys that row to a new
//    publicId (same prefix) and remaps references to it.
//  - A conflict = an incoming publicId that already exists in the org with
//    DIFFERENT content. Byte-identical rows are skipped automatically. The user
//    resolves each conflict: keep `existing`, take `imported` (replace), or
//    keep `both` (import as a new copy).
//  - Config tables without a publicId (settings, accommodation_config) are not
//    merged — the target org keeps its own.

/** Columns ignored when testing whether two rows are "the same" (identity/meta). */
const COMPARE_IGNORE_COLUMNS = new Set([
  "id",
  // publicId is an identifier, not business content: two rows with the same
  // mandatory fields + same content but different publicIds are "identical".
  "public_id",
  "organization_id",
  "created_at",
  "updated_at",
  "sync_id",
  "version",
  "created_by_user_id",
  "updated_by_user_id",
  "deleted_at",
  "deleted_by_user_id",
]);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Deep key-sorted copy so JSON.stringify is deterministic at EVERY level.
// (A replacer ARRAY must not be used here: it whitelists keys at all nesting
// depths, so nested jsonb objects — invoice lineItems etc. — serialized as {}
// and rows differing only in nested content were judged identical.)
const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object).sort()) {
      out[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
};

const stableValue = (value: unknown): string => {
  if (value === null || value === undefined) return " ";
  if (typeof value === "object") {
    return JSON.stringify(canonicalize(value));
  }
  // Internal-id references (UUIDs) are remapped on import so they always differ
  // between a backup and the org — mask them so identity is judged on business
  // fields + publicId references (preserved). publicIds are `XXX-XXXXXXXX`, never
  // UUIDs, so they're unaffected.
  if (typeof value === "string" && UUID_RE.test(value)) return "[id]";
  return String(value);
};

const rowSignature = (row: Record<string, unknown>): string => {
  const keys = Object.keys(row)
    .filter((k) => !COMPARE_IGNORE_COLUMNS.has(k))
    .sort();
  return keys.map((k) => `${k}=${stableValue(row[k])}`).join("|");
};

// A live incoming row matching a soft-deleted existing row is a RESTORE, not
// an "identical, skip" — otherwise importing a backup can never bring deleted
// data back (deleted_at is in COMPARE_IGNORE_COLUMNS by design).
const isTombstoneRestore = (
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
): boolean => existing.deleted_at != null && incoming.deleted_at == null;

// Business tables WITHOUT a publicId column. They can't be conflict-matched,
// but they must not be silently dropped either (they were, historically):
// import them additively, deduped by full row signature. Config singletons
// (settings, accommodation_config) intentionally stay skipped — the target
// org keeps its own.
const NO_PUBLIC_ID_IMPORT_TABLES = new Set<string>([
  "booking_documents",
  "tax_submissions",
  "mydata_submissions",
]);

// Columns excluded from a row's IDENTITY (meta + the publicId itself).
const IDENTITY_IGNORE_COLUMNS = new Set([...COMPARE_IGNORE_COLUMNS, "public_id"]);

/**
 * A row's IDENTITY = its mandatory (NOT NULL) BUSINESS fields — name, sku,
 * full_name, etc. Two rows are "the same entity" when these match, regardless of
 * publicId or optional fields (contact info, notes…). Internal-id refs (UUIDs)
 * are skipped. Returns null for tables with no business identity (junction /
 * line-item tables) so the caller falls back to matching on publicId.
 */
const identityKeyOf = (
  row: Record<string, unknown>,
  notNullColumns: Set<string>,
): string | null => {
  const cols = [...notNullColumns]
    .filter((c) => !IDENTITY_IGNORE_COLUMNS.has(c))
    .sort();
  const parts: string[] = [];
  for (const col of cols) {
    const value = row[col];
    if (typeof value === "string" && UUID_RE.test(value)) continue;
    parts.push(`${col}=${stableValue(value)}`);
  }
  return parts.length ? parts.join("|") : null;
};

/** NOT NULL column names for a table (its mandatory fields). */
const notNullColumnsOf = async (
  client: {
    query: (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>;
  },
  table: string,
): Promise<Set<string>> => {
  const res = await client.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND is_nullable = 'NO'`,
    [table],
  );
  return new Set(
    res.rows.map((r) => (r as { column_name: string }).column_name),
  );
};

const SUFFIX_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
/** A fresh publicId keeping the original 3-letter prefix (for "keep both"). */
const newPublicIdLike = (publicId: string): string => {
  const dash = publicId.indexOf("-");
  const prefix = dash > 0 ? publicId.slice(0, dash) : "GEN";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let suffix = "";
  for (let i = 0; i < 8; i += 1) suffix += SUFFIX_CHARS[bytes[i] % SUFFIX_CHARS.length];
  return `${prefix}-${suffix}`;
};

const rowLabel = (row: Record<string, unknown>): string => {
  for (const key of [
    "full_name",
    "name",
    "item_name",
    "company_name",
    "template_name",
    "title",
    "guest_name",
    "license_plate",
  ]) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return String(row.public_id ?? "");
};

export interface ImportConflict {
  table: string;
  publicId: string;
  label: string;
  existing: Record<string, unknown>;
  incoming: Record<string, unknown>;
}

export interface ImportAnalysis {
  /** Rows that will be added (no existing publicId in the org). */
  adds: number;
  /** Rows skipped because an identical row already exists. */
  identical: number;
  conflicts: ImportConflict[];
}

/** Per-table, per-publicId user decision for conflicts. */
export type ImportDecision = "existing" | "imported" | "both";
export type ImportDecisionMap = Record<string, Record<string, ImportDecision>>;

/**
 * Phase 1: classify a backup against the target org without writing anything —
 * counts adds + auto-skipped identical rows, and returns the conflicts the user
 * must resolve.
 */
export async function analyzeImport(
  pool: Pool,
  organizationId: string,
  tables: OrganizationBackupTables,
): Promise<ImportAnalysis> {
  let adds = 0;
  let identical = 0;
  const conflicts: ImportConflict[] = [];

  for (const table of BACKUP_TABLES) {
    const rows = tables[table];
    if (!Array.isArray(rows) || rows.length === 0) continue;

    const res = await pool.query(
      `SELECT * FROM "${table}" WHERE "organization_id" = $1`,
      [organizationId],
    );
    const hasPublicId = res.fields.some((f) => f.name === "public_id");
    if (!hasPublicId) {
      // Config singletons aren't merged; publicId-less business tables import
      // additively, deduped by full row signature.
      if (NO_PUBLIC_ID_IMPORT_TABLES.has(table)) {
        const sigs = new Set(
          (res.rows as Array<Record<string, unknown>>).map(rowSignature),
        );
        for (const row of rows) {
          if (!row || typeof row !== "object") continue;
          const sig = rowSignature(row);
          if (sigs.has(sig)) identical += 1;
          else {
            sigs.add(sig);
            adds += 1;
          }
        }
      }
      continue;
    }

    // Match on the table's mandatory (NOT NULL) business fields; fall back to
    // publicId for tables that have no meaningful business identity.
    const notNullColumns = await notNullColumnsOf(pool, table);
    const existingByIdentity = new Map<string, Record<string, unknown>>();
    const existingByPub = new Map<string, Record<string, unknown>>();
    for (const r of res.rows as Array<Record<string, unknown>>) {
      if (r.public_id != null) existingByPub.set(String(r.public_id), r);
      const ik = identityKeyOf(r, notNullColumns);
      if (ik && !existingByIdentity.has(ik)) existingByIdentity.set(ik, r);
    }

    for (const row of rows) {
      if (!row || typeof row !== "object" || row.public_id == null) continue;
      // Same publicId = literally the same record (even if a mandatory field
      // changed); otherwise same identity = a duplicate with a different id.
      const ik = identityKeyOf(row, notNullColumns);
      const existing =
        existingByPub.get(String(row.public_id)) ??
        (ik ? existingByIdentity.get(ik) : undefined);
      if (!existing) {
        adds += 1;
        continue;
      }
      if (rowSignature(existing) === rowSignature(row)) {
        // Same content, but the org's copy is soft-deleted and the backup's is
        // live → the import will restore it (counted as an add).
        if (isTombstoneRestore(existing, row)) adds += 1;
        else identical += 1;
        continue;
      }
      conflicts.push({
        table,
        publicId: String(row.public_id),
        label: rowLabel(row),
        existing,
        incoming: row,
      });
    }
  }

  return { adds, identical, conflicts };
}

/**
 * Phase 2: apply the backup additively using the user's conflict decisions, in
 * one transaction. Returns counts by action.
 */
export async function applyImport(
  pool: Pool,
  organizationId: string,
  tables: OrganizationBackupTables,
  decisions: ImportDecisionMap,
  transactionClient?: PoolClient,
): Promise<{ added: number; replaced: number; copied: number; skipped: number }> {
  // Global remap: every imported internal id → a fresh UUID.
  const idMap = new Map<string, string>();
  for (const table of BACKUP_TABLES) {
    for (const row of tables[table] ?? []) {
      if (row && typeof row === "object" && row.id != null) {
        idMap.set(String(row.id), crypto.randomUUID());
      }
    }
  }
  // "Keep both" rows get a fresh publicId; references to them remap too.
  const pubMap = new Map<string, string>();
  for (const table of BACKUP_TABLES) {
    const tableDecisions = decisions[table] ?? {};
    for (const row of tables[table] ?? []) {
      if (!row || typeof row !== "object" || row.public_id == null) continue;
      const pub = String(row.public_id);
      if (tableDecisions[pub] === "both") pubMap.set(pub, newPublicIdLike(pub));
    }
  }
  const remapValue = (value: unknown): unknown => {
    if (typeof value !== "string") return value;
    if (idMap.has(value)) return idMap.get(value);
    if (pubMap.has(value)) return pubMap.get(value);
    return value;
  };

  const ownsTransaction = !transactionClient;
  const client = transactionClient ?? (await pool.connect());
  let added = 0;
  let replaced = 0;
  let copied = 0;
  let skipped = 0;
  try {
    if (ownsTransaction) await client.query("BEGIN");
    for (const table of BACKUP_TABLES) {
      const rows = tables[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const colRes = await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = $1`,
        [table],
      );
      const validColumns = new Set(
        colRes.rows.map((r) => (r as { column_name: string }).column_name),
      );
      const hasPublicId = validColumns.has("public_id");
      // Match incoming rows by their mandatory (NOT NULL) business fields
      // (identity), falling back to publicId — same rule as analyze. "Replace"
      // removes the MATCHED existing row (by ITS publicId, which may differ).
      const notNullColumns = hasPublicId
        ? await notNullColumnsOf(client, table)
        : new Set<string>();
      const existingByIdentity = new Map<string, Record<string, unknown>>();
      const existingByPub = new Map<string, Record<string, unknown>>();
      const existingSignatures = new Set<string>();
      if (hasPublicId || NO_PUBLIC_ID_IMPORT_TABLES.has(table)) {
        const exRes = await client.query(
          `SELECT * FROM "${table}" WHERE "organization_id" = $1`,
          [organizationId],
        );
        for (const r of exRes.rows as Array<Record<string, unknown>>) {
          if (r.public_id != null) existingByPub.set(String(r.public_id), r);
          const ik = identityKeyOf(r, notNullColumns);
          if (ik && !existingByIdentity.has(ik)) existingByIdentity.set(ik, r);
          if (!hasPublicId) existingSignatures.add(rowSignature(r));
        }
      }
      const tableDecisions = decisions[table] ?? {};

      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        if (!hasPublicId || row.public_id == null) {
          // Config singletons: org keeps its own. publicId-less business
          // tables: import additively, deduped by full row signature.
          if (!NO_PUBLIC_ID_IMPORT_TABLES.has(table)) {
            skipped += 1;
            continue;
          }
          const sig = rowSignature(row);
          if (existingSignatures.has(sig)) {
            skipped += 1;
            continue;
          }
          existingSignatures.add(sig);
          const cols = Object.keys(row).filter((c) => validColumns.has(c));
          if (validColumns.has("organization_id") && !cols.includes("organization_id")) {
            cols.push("organization_id");
          }
          if (cols.length === 0) {
            skipped += 1;
            continue;
          }
          const values = cols.map((col) => {
            if (col === "organization_id") return organizationId;
            const remapped = remapValue((row as Record<string, unknown>)[col]);
            return remapped !== null && typeof remapped === "object"
              ? JSON.stringify(remapped)
              : remapped;
          });
          const colSql = cols.map((c) => `"${c}"`).join(", ");
          const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
          await client.query(
            `INSERT INTO "${table}" (${colSql}) VALUES (${placeholders})`,
            values,
          );
          added += 1;
          continue;
        }
        const pub = String(row.public_id);
        const ik = identityKeyOf(row, notNullColumns);
        const matched =
          existingByPub.get(pub) ??
          (ik ? existingByIdentity.get(ik) : undefined);
        let action: "add" | "replace" | "copy" = "add";
        let replaceTargetPub: string | null = null;
        if (matched) {
          if (rowSignature(matched) === rowSignature(row)) {
            // Same content: skip — unless the org's copy is soft-deleted and
            // the backup's is live, which is a restore (replace in place).
            if (isTombstoneRestore(matched, row)) {
              action = "replace";
              replaceTargetPub = String(matched.public_id);
            } else {
              skipped += 1;
              continue;
            }
          } else {
            const decision = tableDecisions[pub] ?? "existing";
            if (decision === "existing") {
              skipped += 1;
              continue;
            }
            if (decision === "both") {
              action = "copy";
            } else {
              action = "replace";
              replaceTargetPub = String(matched.public_id);
            }
          }
        }

        if (action === "replace" && replaceTargetPub) {
          await client.query(
            `DELETE FROM "${table}" WHERE "organization_id" = $1 AND "public_id" = $2`,
            [organizationId, replaceTargetPub],
          );
          // Identity matches can pair rows with DIFFERENT publicIds. Existing
          // org rows keep referencing the matched row's publicId, so the
          // replacement row must keep that publicId (and incoming references
          // to the backup's publicId remap to it — parents are imported before
          // children in BACKUP_TABLES order).
          if (replaceTargetPub !== pub) pubMap.set(pub, replaceTargetPub);
        }

        const cols = Object.keys(row).filter((c) => validColumns.has(c));
        // Always force organization_id, even if the backup row omits it (real
        // SELECT * rows include it; a partial/hand-made one must not insert NULL).
        if (
          validColumns.has("organization_id") &&
          !cols.includes("organization_id")
        ) {
          cols.push("organization_id");
        }
        if (cols.length === 0) {
          skipped += 1;
          continue;
        }
        const values = cols.map((col) => {
          if (col === "organization_id") return organizationId;
          const remapped = remapValue((row as Record<string, unknown>)[col]);
          return remapped !== null && typeof remapped === "object"
            ? JSON.stringify(remapped)
            : remapped;
        });
        const colSql = cols.map((c) => `"${c}"`).join(", ");
        const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
        await client.query(
          `INSERT INTO "${table}" (${colSql}) VALUES (${placeholders})`,
          values,
        );
        if (action === "add") added += 1;
        else if (action === "replace") replaced += 1;
        else copied += 1;
      }
    }
    if (ownsTransaction) await client.query("COMMIT");
  } catch (error) {
    if (ownsTransaction) {
      await client.query("ROLLBACK").catch(() => undefined);
    }
    throw error;
  } finally {
    if (ownsTransaction) client.release();
  }
  return { added, replaced, copied, skipped };
}
