// Supplier handlers on the business file (ADR-0002): supplier records with
// their contacts, notes, hand-typed addresses and avatars (attachment rows).
import { and, eq, isNull, sql } from "drizzle-orm";

import { normalizeCountryToAlpha3, normalizePhoneToE164 } from "../lib/geo";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { normalizeCurrencyCode, toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { guardDelete, hasTable } from "../local/deleteGuard";
import { fileUrl, replaceFile } from "../local/files";
import { checkImportRows as checkRows, FieldError, runImport, type ImportRequest } from "../local/imports";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { inventorySupplierContacts, inventorySuppliers, type InventorySupplier as Supplier } from "../local/schema";
import { HttpError } from "../session";
import { inventorySchemas } from "../validation/inventory";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcHandler } from "./types";

type Contact = typeof inventorySupplierContacts.$inferSelect;

const iso = (ms?: number | null) => new Date(Number(ms ?? Date.now())).toISOString();

async function getSupplier(db: LocalDb, organizationId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [row] = await db
    .select()
    .from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.organizationId, organizationId), eq(inventorySuppliers.publicId, norm)))
    .limit(1);
  return row && row.deletedAt == null ? row : null;
}

/** Whether a public id is already used in this table, for allocatePublicId. */
const publicIdTaken =
  (db: LocalDb, table: typeof inventorySuppliers | typeof inventorySupplierContacts, organizationId: string) =>
  async (candidate: string) =>
    (
      await db
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.organizationId, organizationId), eq(table.publicId, candidate)))
        .limit(1)
    ).length > 0;

function mapContact(c: Contact) {
  return {
    id: c.publicId,
    name: c.fullName,
    role: c.role ?? undefined,
    email: c.email ?? undefined,
    phone: c.phone ?? undefined,
    mobile: c.mobile ?? undefined,
    isPrimary: Boolean(c.isPrimary),
    notes: c.notes ?? undefined,
  };
}

function supplierBase(s: Supplier) {
  return {
    id: s.publicId,
    name: s.companyName,
    legalName: s.tradeName ?? undefined,
    taxId: s.taxId ?? undefined,
    taxOffice: s.taxOffice ?? undefined,
    email: s.email ?? undefined,
    phone: s.phone ?? undefined,
    mobile: s.mobile ?? undefined,
    website: s.website ?? undefined,
    address: s.address ?? undefined,
    city: s.city ?? undefined,
    postalCode: s.postalCode ?? undefined,
    country: s.country ?? undefined,
    status: s.isActive === false ? "inactive" : "active",
    supplierType: s.supplierType ?? "wholesaler",
    paymentTerms: s.paymentTerms ?? "net_30",
    paymentMethod: s.paymentMethod ?? "bank_transfer",
    creditLimit: s.creditLimit ?? undefined,
    currency: normalizeCurrencyCode(s.currency),
    bankName: s.bankName ?? undefined,
    bankIban: s.bankIban ?? undefined,
    rating: s.rating ?? undefined,
    notes: s.notes ?? undefined,
    avatarUrl: fileUrl(s.avatarKey),
    createdAt: iso(s.createdAt),
    updatedAt: iso(s.updatedAt ?? s.createdAt),
    version: s.version,
  };
}

// shortcut: inventory items, catalog product links and purchase orders are not
// on the business file until their modules are ported, and a missing table
// counts nothing (as in ../local/deleteGuard.ts). Read them through Drizzle
// once "Catalog", "Inventory items" and "Purchase orders" on SQLite land.
const DEPENDENT_COUNTS = [
  { key: "itemCount", table: "inventory_items", column: "primary_supplier_id", where: "" },
  { key: "productCount", table: "product_service_suppliers", column: "supplier_id", where: "" },
  {
    key: "openOrderCount",
    table: "purchase_orders",
    column: "supplier_id",
    where: " AND coalesce(status, '') NOT IN ('cancelled', 'closed')",
  },
] as const;
type DependentCounts = Record<(typeof DEPENDENT_COUNTS)[number]["key"], number>;

/** Each supplier's live items, catalog product links and open purchase orders. */
function dependentCounts(db: LocalDb, organizationId: string): (publicId: string) => DependentCounts {
  const byKey = new Map<string, Map<string, number>>();
  for (const { key, table, column, where } of DEPENDENT_COUNTS) {
    if (!hasTable(db, table)) continue;
    const rows = db.all<{ supplier: string; n: number }>(sql`
      SELECT ${sql.raw(column)} AS supplier, count(*) AS n FROM ${sql.raw(table)}
      WHERE organization_id = ${organizationId} AND deleted_at IS NULL${sql.raw(where)}
      GROUP BY 1`);
    byKey.set(key, new Map(rows.map((r) => [r.supplier, Number(r.n)])));
  }
  return (publicId) =>
    Object.fromEntries(
      DEPENDENT_COUNTS.map(({ key }) => [key, byKey.get(key)?.get(publicId) ?? 0]),
    ) as DependentCounts;
}

/** The full supplier (get and save): its contacts, primary first, and its dependent counts. */
async function mapSupplier(db: LocalDb, s: Supplier) {
  const contacts = await db
    .select()
    .from(inventorySupplierContacts)
    .where(
      and(
        eq(inventorySupplierContacts.organizationId, s.organizationId),
        eq(inventorySupplierContacts.supplierId, s.publicId),
        isNull(inventorySupplierContacts.deletedAt),
      ),
    );
  return {
    ...supplierBase(s),
    contacts: contacts
      .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false))
      .map(mapContact),
    ...dependentCounts(db, s.organizationId)(s.publicId),
  };
}

async function liveSuppliers(db: LocalDb, organizationId: string) {
  return db
    .select()
    .from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.organizationId, organizationId), isNull(inventorySuppliers.deletedAt)));
}

const listInventorySuppliers: LocalRpcHandler = async ({ db, session, args }) => {
  const q = String(args.q ?? "").trim().toLowerCase();
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 500)), 1), 500);
  let suppliers = await liveSuppliers(db, session.organizationId);
  if (args.status) {
    const wantActive = args.status === "active";
    suppliers = suppliers.filter((s) => (s.isActive !== false) === wantActive);
  }
  if (q) {
    suppliers = suppliers.filter((s) =>
      [s.publicId, s.companyName, s.taxId, s.email].filter(Boolean).join(" ").toLowerCase().includes(q),
    );
  }
  const counts = dependentCounts(db, session.organizationId);
  return suppliers
    .sort((l, r) => l.companyName.localeCompare(r.companyName))
    .slice(0, limit)
    .map((s) => ({ ...supplierBase(s), ...counts(s.publicId) }));
};

// Server-paginated suppliers (cursor = numeric offset).
const listInventorySuppliersPage: LocalRpcHandler = async ({ db, session, args }) => {
  const search = String(args.search ?? "").trim().toLowerCase();
  const sortField = String(args.sortField ?? "name");
  const sortOrder = args.sortOrder === "desc" ? "desc" : "asc";
  const paginationOpts = (args.paginationOpts ?? {}) as { numItems?: number; cursor?: string | null };
  const numItems = Math.min(Math.max(Math.trunc(Number(paginationOpts.numItems ?? 25)), 1), 200);
  const offset = Math.max(0, Math.trunc(Number(paginationOpts.cursor ?? 0)) || 0);

  const counts = dependentCounts(db, session.organizationId);
  let mapped = (await liveSuppliers(db, session.organizationId)).map((s) => ({
    ...supplierBase(s),
    ...counts(s.publicId),
  }));
  if (args.status) {
    const isActive = args.status === "active";
    mapped = mapped.filter((s) => (s.status !== "inactive") === isActive);
  }
  if (args.supplierType) mapped = mapped.filter((s) => s.supplierType === args.supplierType);
  if (args.ratingMin !== undefined) mapped = mapped.filter((s) => Number(s.rating ?? 0) >= Number(args.ratingMin));
  if (search) {
    mapped = mapped.filter((s) =>
      [s.id, s.name, s.legalName, s.taxId, s.email].filter(Boolean).join(" ").toLowerCase().includes(search),
    );
  }

  const sortVal = (s: (typeof mapped)[number]) =>
    sortField === "id"
      ? s.id
      : sortField === "supplierType"
        ? s.supplierType
        : sortField === "rating"
          ? Number(s.rating ?? 0)
          : sortField === "openOrders" || sortField === "openOrderCount"
            ? Number(s.openOrderCount ?? 0)
            : s.name;
  mapped.sort((l, r) => {
    const lv = sortVal(l);
    const rv = sortVal(r);
    const cmp = typeof lv === "number" && typeof rv === "number" ? lv - rv : String(lv).localeCompare(String(rv));
    return sortOrder === "desc" ? -cmp : cmp;
  });

  const page = mapped.slice(offset, offset + numItems);
  const nextOffset = offset + page.length;
  const isDone = nextOffset >= mapped.length;
  return { page, isDone, continueCursor: isDone ? "" : String(nextOffset) };
};

const listCoreSuppliers: LocalRpcHandler = async ({ db, session }) =>
  (await liveSuppliers(db, session.organizationId))
    .sort((l, r) => l.companyName.localeCompare(r.companyName))
    .map((s) => ({
      id: s.publicId,
      name: s.companyName,
      taxId: s.taxId ?? "",
      phone: s.phone ?? undefined,
      email: s.email ?? undefined,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt ?? s.createdAt,
      version: s.version ?? 1,
    }));

/** What a supplier save stores from its arguments; the caller adds the business currency when none is named. */
function supplierFields(args: Record<string, any>) {
  return {
    companyName: String(args.name ?? "").trim(),
    tradeName: toOptionalString(args.legalName),
    taxId: toOptionalString(args.taxId),
    taxOffice: toOptionalString(args.taxOffice),
    email: toOptionalString(args.email),
    phone: toOptionalString(args.phone),
    mobile: toOptionalString(args.mobile),
    website: toOptionalString(args.website),
    address: toOptionalString(args.address),
    city: toOptionalString(args.city),
    postalCode: toOptionalString(args.postalCode),
    country: toOptionalString(args.country),
    supplierType: toOptionalString(args.supplierType) ?? "wholesaler",
    paymentTerms: toOptionalString(args.paymentTerms) ?? "net_30",
    paymentMethod: toOptionalString(args.paymentMethod) ?? "bank_transfer",
    creditLimit: args.creditLimit ?? null,
    currency: normalizeCurrencyCode(args.currency),
    bankName: toOptionalString(args.bankName),
    bankIban: toOptionalString(args.bankIban),
    rating: args.rating ?? null,
    notes: toOptionalString(args.notes),
    isActive: args.status !== "inactive",
  };
}

const getInventorySupplier: LocalRpcHandler = async ({ db, session, args }) => {
  const s = await getSupplier(db, session.organizationId, String(args.id));
  return s ? mapSupplier(db, s) : null;
};

const upsertInventorySupplier: LocalRpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Supplier name is required");
  const payload = supplierFields(args);
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.upsertInventorySupplier",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: {
        isolation: "serializable",
        versionPolicy: args.id ? "optional" : "not-applicable",
        externalEffects: "none",
      },
    },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      await lockMutationResources(tx, [
        { table: "inventory_suppliers", publicId: requestedId ?? String(args.syncId ?? args.clientMutationId) },
      ]);
      const existing = requestedId ? await getSupplier(tx, organizationId, requestedId) : null;
      const publicId =
        existing?.publicId ??
        requestedId ??
        (await allocatePublicId("inventorySuppliers", publicIdTaken(tx, inventorySuppliers, organizationId)));
      const now = Date.now();
      // A supplier that names no currency keeps its own, or takes the business currency.
      const currency = payload.currency ?? existing?.currency ?? (await readBusinessCurrency(tx, organizationId));
      if (existing) {
        const updated = await tx
          .update(inventorySuppliers)
          .set({
            ...payload,
            currency,
            ...(args.syncId ? { syncId: args.syncId } : {}),
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventorySuppliers.version),
          })
          .where(
            and(
              eq(inventorySuppliers.organizationId, organizationId),
              eq(inventorySuppliers.id, existing.id),
              isNull(inventorySuppliers.deletedAt),
              ...(expectedVersion == null ? [] : [eq(inventorySuppliers.version, expectedVersion)]),
            ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => getSupplier(tx, organizationId, publicId),
            safeCurrent: (current) => ({ id: current.publicId, name: current.companyName, version: current.version }),
          });
        }
      } else {
        await tx.insert(inventorySuppliers).values({
          organizationId,
          publicId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
          ...payload,
          currency,
        });
      }
      // The contacts sent replace the supplier's contacts.
      if (Array.isArray(args.contacts)) {
        await tx
          .update(inventorySupplierContacts)
          .set({
            deletedAt: now,
            deletedByUserId: userId,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventorySupplierContacts.version),
          })
          .where(
            and(
              eq(inventorySupplierContacts.organizationId, organizationId),
              eq(inventorySupplierContacts.supplierId, publicId),
              isNull(inventorySupplierContacts.deletedAt),
            ),
          );
        for (const contact of args.contacts) {
          const contactName = String(contact?.name ?? "").trim();
          if (!contactName) continue;
          await tx.insert(inventorySupplierContacts).values({
            organizationId,
            publicId: await allocatePublicId(
              "inventorySupplierContacts",
              publicIdTaken(tx, inventorySupplierContacts, organizationId),
            ),
            supplierId: publicId,
            fullName: contactName,
            role: toOptionalString(contact.role),
            email: toOptionalString(contact.email),
            phone: toOptionalString(contact.phone),
            mobile: toOptionalString(contact.mobile),
            isPrimary: Boolean(contact.isPrimary),
            notes: toOptionalString(contact.notes),
            createdAt: now,
            ...buildCreateSyncFields({ now, userId }),
          });
        }
      }
      const supplier = await getSupplier(tx, organizationId, publicId);
      if (!supplier) throw new HttpError(500, "Supplier could not be saved");
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "inventory_supplier", before: existing, after: supplier }
          : { action: "create", entityType: "inventory_supplier", before: null, after: supplier },
      );
      return {
        result: await mapSupplier(tx, supplier),
        touchedSyncIds: [String(supplier.syncId ?? args.syncId ?? supplier.publicId)],
        entityKinds: ["inventorySuppliers", "inventorySupplierContacts"],
      };
    },
  );
};

const deleteInventorySupplier: LocalRpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const publicId = normalizePublicId(String(args.id));
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.deleteInventorySupplier",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "inventory_suppliers", publicId }]);
      const supplier = await getSupplier(tx, organizationId, publicId);
      if (!supplier) throw new HttpError(404, "Supplier not found");
      const now = Date.now();
      guardDelete(tx, organizationId, "inventory_supplier", supplier.publicId, args.cascade === true, { userId }, now);
      await tx
        .update(inventorySupplierContacts)
        .set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventorySupplierContacts.version),
        })
        .where(
          and(
            eq(inventorySupplierContacts.organizationId, organizationId),
            eq(inventorySupplierContacts.supplierId, supplier.publicId),
            isNull(inventorySupplierContacts.deletedAt),
          ),
        );
      const deleted = await tx
        .update(inventorySuppliers)
        .set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventorySuppliers.version),
        })
        .where(
          and(
            eq(inventorySuppliers.organizationId, organizationId),
            eq(inventorySuppliers.id, supplier.id),
            isNull(inventorySuppliers.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventorySuppliers.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: deleted,
          expectedVersion,
          loadCurrent: async () => supplier,
          safeCurrent: (current) => ({ id: current.publicId, version: current.version, deletedAt: current.deletedAt }),
        });
      }
      await logEntityActivity(
        { db: tx, session, args },
        { action: "delete", entityType: "inventory_supplier", before: supplier, after: null },
      );
      return {
        result: { success: true },
        touchedSyncIds: [String(supplier.syncId ?? args.syncId ?? supplier.publicId)],
        entityKinds: ["inventorySuppliers", "inventorySupplierContacts"],
      };
    },
  );
};

const updateInventorySupplierAvatar: LocalRpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const publicId = normalizePublicId(String(args.id));
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.updateInventorySupplierAvatar",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "inventory_suppliers", publicId }]);
      const supplier = await getSupplier(tx, organizationId, publicId);
      if (!supplier) throw new HttpError(404, "Supplier not found");
      // The new file and the superseded one's removal commit with the supplier row.
      const nextKey = await replaceFile(tx, organizationId, supplier.avatarKey, args.file);
      const updatedRows = await tx
        .update(inventorySuppliers)
        .set({
          avatarKey: nextKey,
          updatedAt: Date.now(),
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventorySuppliers.version),
        })
        .where(
          and(
            eq(inventorySuppliers.organizationId, organizationId),
            eq(inventorySuppliers.id, supplier.id),
            isNull(inventorySuppliers.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventorySuppliers.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: updatedRows,
          expectedVersion,
          loadCurrent: () => getSupplier(tx, organizationId, publicId),
          safeCurrent: (current) => ({ id: current.publicId, avatarKey: current.avatarKey, version: current.version }),
        });
      }
      const updated = (await getSupplier(tx, organizationId, publicId))!;
      return {
        result: supplierBase(updated),
        touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
        entityKinds: ["inventorySuppliers"],
      };
    },
  );
};

// ── import from a file ───────────────────────────────────────────────────

const IMPORT_FIELDS = [
  "name",
  "legalName",
  "taxId",
  "taxOffice",
  "email",
  "phone",
  "mobile",
  "website",
  "address",
  "city",
  "postalCode",
  "country",
  "notes",
] as const;

/**
 * A row's supplier as the supplier form saves it: a name is required, the
 * country is stored as its ISO alpha-3 code, phones as E.164 when they parse
 * and the email in lower case.
 */
function importedSupplier(values: Record<string, string>) {
  if (!values.name) throw new FieldError("name", "Supplier name is required");
  const country = values.country ? normalizeCountryToAlpha3(values.country) : undefined;
  if (values.country && !country) throw new FieldError("country", "Supplier country is invalid");
  const phone = (value: string | undefined) => (value ? (normalizePhoneToE164(value, { country }) ?? value) : undefined);
  return { ...values, email: values.email?.toLowerCase(), country, phone: phone(values.phone), mobile: phone(values.mobile) };
}

const checkImportRows = (args: Record<string, any>) =>
  checkRows(args as ImportRequest, IMPORT_FIELDS, inventorySchemas["inventory.upsertInventorySupplier"], importedSupplier);

/** inventory.getSupplierImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getSupplierImportPreview: LocalRpcHandler = async ({ args }) => {
  const { records, errors } = await checkImportRows(args);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
};

/** inventory.importSuppliers: every row as a supplier, each in History, in one write transaction, or none. */
const importSuppliers: LocalRpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  return await runImport(
    { pool, session, args },
    {
      operationName: "inventory.importSuppliers",
      entityType: "supplier_import",
      entityKinds: ["inventorySuppliers"],
      check: () => checkImportRows(args),
      write: async (tx, record) => {
        const publicId = await allocatePublicId("inventorySuppliers", publicIdTaken(tx, inventorySuppliers, organizationId));
        const now = Date.now();
        const fields = supplierFields(record);
        await tx.insert(inventorySuppliers).values({
          organizationId,
          publicId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: publicId }),
          ...fields,
          currency: fields.currency ?? (await readBusinessCurrency(tx, organizationId)),
        });
        const supplier = await getSupplier(tx, organizationId, publicId);
        await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "inventory_supplier", after: supplier });
        return publicId;
      },
    },
  );
};

export const supplierHandlers: Record<string, LocalRpcHandler> = {
  "inventory.listInventorySuppliers": listInventorySuppliers,
  "inventory.listInventorySuppliersPage": listInventorySuppliersPage,
  "inventory.listCoreSuppliers": listCoreSuppliers,
  "inventory.getInventorySupplier": getInventorySupplier,
  "inventory.upsertInventorySupplier": upsertInventorySupplier,
  "inventory.deleteInventorySupplier": deleteInventorySupplier,
  "inventory.updateInventorySupplierAvatar": updateInventorySupplierAvatar,
  "inventory.getSupplierImportPreview": getSupplierImportPreview,
  "inventory.importSuppliers": importSuppliers,
};

export const supplierMutations = [
  "inventory.upsertInventorySupplier",
  "inventory.deleteInventorySupplier",
  "inventory.updateInventorySupplierAvatar",
  "inventory.importSuppliers",
];
