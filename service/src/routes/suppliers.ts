// Supplier handlers on the business file (ADR-0002): supplier records with
// their contacts, notes, hand-typed addresses and avatars (attachment rows).
import { and, eq, isNull, sql } from "drizzle-orm";

import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { normalizePhoneToE164 } from "../../../src/shared/phone";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { OPEN_PURCHASE_ORDER_STATUSES, SUPPLIER_DEFAULTS } from "../../../src/shared/vocabularies";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { guardDelete } from "../local/deleteGuard";
import { fileUrl, replaceFile } from "../local/files";
import { checkImportRows as checkRows, FieldError, runImport, type ImportRequest } from "../local/imports";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { inventorySupplierContacts, inventorySuppliers, type InventorySupplier as Supplier } from "../local/schema";
import { HttpError } from "../session";
import { inventorySchemas } from "../validation/inventory";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcHandler } from "./types";

type Contact = typeof inventorySupplierContacts.$inferSelect;

const iso = (ms?: number | null) => new Date(Number(ms ?? Date.now())).toISOString();

async function getSupplier(db: LocalDb, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const [row] = await db
    .select()
    .from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.publicId, norm)))
    .limit(1);
  return row && row.deletedAt == null ? row : null;
}

/** Whether a public id is already used in this table, for allocatePublicId. */
const publicIdTaken =
  (db: LocalDb, table: typeof inventorySuppliers | typeof inventorySupplierContacts) =>
  async (candidate: string) =>
    (
      await db
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.publicId, candidate)))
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
    supplierType: s.supplierType ?? SUPPLIER_DEFAULTS.type,
    paymentTerms: s.paymentTerms ?? SUPPLIER_DEFAULTS.paymentTerms,
    paymentMethod: s.paymentMethod ?? SUPPLIER_DEFAULTS.paymentMethod,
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

// The other modules' tables that refer to a supplier, counted per supplier.
const DEPENDENT_COUNTS = [
  { key: "itemCount", table: "inventory_items", column: "primary_supplier_id", where: "" },
  { key: "productCount", table: "product_service_suppliers", column: "supplier_id", where: "" },
  {
    key: "openOrderCount",
    table: "purchase_orders",
    column: "supplier_id",
    where: ` AND status IN (${OPEN_PURCHASE_ORDER_STATUSES.map((status) => `'${status}'`).join(",")})`,
  },
] as const;
type DependentCounts = Record<(typeof DEPENDENT_COUNTS)[number]["key"], number>;

/** Each supplier's live items, catalog product links and open purchase orders. */
function dependentCounts(db: LocalDb): (publicId: string) => DependentCounts {
  const byKey = new Map<string, Map<string, number>>();
  for (const { key, table, column, where } of DEPENDENT_COUNTS) {
    const rows = db.all<{ supplier: string; n: number }>(sql`
      SELECT ${sql.raw(column)} AS supplier, count(*) AS n FROM ${sql.raw(table)}
      WHERE deleted_at IS NULL${sql.raw(where)}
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
        eq(inventorySupplierContacts.supplierId, s.publicId),
        isNull(inventorySupplierContacts.deletedAt),
      ),
    );
  return {
    ...supplierBase(s),
    contacts: contacts
      .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false))
      .map(mapContact),
    ...dependentCounts(db)(s.publicId),
  };
}

async function liveSuppliers(db: LocalDb) {
  return db
    .select()
    .from(inventorySuppliers)
    .where(and(isNull(inventorySuppliers.deletedAt)));
}

const listInventorySuppliers: LocalRpcHandler = async ({ db, session, args }) => {
  const q = String(args.q ?? "").trim().toLowerCase();
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 500)), 1), 500);
  let suppliers = await liveSuppliers(db);
  if (args.status) {
    const wantActive = args.status === "active";
    suppliers = suppliers.filter((s) => (s.isActive !== false) === wantActive);
  }
  if (q) {
    suppliers = suppliers.filter((s) =>
      [s.publicId, s.companyName, s.taxId, s.email].filter(Boolean).join(" ").toLowerCase().includes(q),
    );
  }
  const counts = dependentCounts(db);
  return suppliers
    .sort((l, r) => l.companyName.localeCompare(r.companyName))
    .slice(0, limit)
    .map((s) => ({ ...supplierBase(s), ...counts(s.publicId) }));
};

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
    supplierType: toOptionalString(args.supplierType) ?? SUPPLIER_DEFAULTS.type,
    paymentTerms: toOptionalString(args.paymentTerms) ?? SUPPLIER_DEFAULTS.paymentTerms,
    paymentMethod: toOptionalString(args.paymentMethod) ?? SUPPLIER_DEFAULTS.paymentMethod,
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
  const s = await getSupplier(db, String(args.id));
  return s ? mapSupplier(db, s) : null;
};

const upsertInventorySupplier: LocalRpcHandler = async ({ pool, session, args }) => {
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Supplier name is required");
  const payload = supplierFields(args);
  return await runMutation(
    {
      pool,
      operationName: "inventory.upsertInventorySupplier",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: args.id ? "optional" : "not-applicable",
    },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      const existing = requestedId ? await getSupplier(tx, requestedId) : null;
      const publicId =
        existing?.publicId ??
        requestedId ??
        (await allocatePublicId("inventorySuppliers", publicIdTaken(tx, inventorySuppliers)));
      const now = Date.now();
      // A supplier that names no currency keeps its own, or takes the business currency.
      const currency = payload.currency ?? existing?.currency ?? (await readBusinessCurrency(tx));
      if (existing) {
        const updated = await tx
          .update(inventorySuppliers)
          .set({
            ...payload,
            currency,
            updatedAt: now,
            version: atomicVersionIncrement(inventorySuppliers.version),
          })
          .where(
            and(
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
            loadCurrent: () => getSupplier(tx, publicId),
            safeCurrent: (current) => ({ id: current.publicId, name: current.companyName, version: current.version }),
          });
        }
      } else {
        await tx.insert(inventorySuppliers).values({
          publicId,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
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
            updatedAt: now,
            version: atomicVersionIncrement(inventorySupplierContacts.version),
          })
          .where(
            and(
              eq(inventorySupplierContacts.supplierId, publicId),
              isNull(inventorySupplierContacts.deletedAt),
            ),
          );
        for (const contact of args.contacts) {
          const contactName = String(contact?.name ?? "").trim();
          if (!contactName) continue;
          await tx.insert(inventorySupplierContacts).values({ publicId: await allocatePublicId(
              "inventorySupplierContacts",
              publicIdTaken(tx, inventorySupplierContacts),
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
            ...buildCreateSyncFields({ now }),
          });
        }
      }
      const supplier = await getSupplier(tx, publicId);
      if (!supplier) throw new HttpError(500, "Supplier could not be saved");
      await logEntityActivity(
        { db: tx, session, args },
        existing
          ? { action: "update", entityType: "inventory_supplier", before: existing, after: supplier }
          : { action: "create", entityType: "inventory_supplier", before: null, after: supplier },
      );
      return {
        result: await mapSupplier(tx, supplier),
      };
    },
  );
};

const deleteInventorySupplier: LocalRpcHandler = async ({ pool, session, args }) => {
  const publicId = normalizePublicId(String(args.id));
  return await runMutation(
    {
      pool,
      operationName: "inventory.deleteInventorySupplier",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const supplier = await getSupplier(tx, publicId);
      if (!supplier) throw new HttpError(404, "Supplier not found");
      const now = Date.now();
      guardDelete(tx, "inventory_supplier", supplier.publicId, args.cascade === true, now);
      await tx
        .update(inventorySupplierContacts)
        .set({
          deletedAt: now,
          updatedAt: now,
          version: atomicVersionIncrement(inventorySupplierContacts.version),
        })
        .where(
          and(
            eq(inventorySupplierContacts.supplierId, supplier.publicId),
            isNull(inventorySupplierContacts.deletedAt),
          ),
        );
      const deleted = await tx
        .update(inventorySuppliers)
        .set({
          deletedAt: now,
          updatedAt: now,
          version: atomicVersionIncrement(inventorySuppliers.version),
        })
        .where(
          and(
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
      };
    },
  );
};

const updateInventorySupplierAvatar: LocalRpcHandler = async ({ pool, session, args }) => {
  const publicId = normalizePublicId(String(args.id));
  return await runMutation(
    {
      pool,
      operationName: "inventory.updateInventorySupplierAvatar",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      expectedVersion: args.expectedVersion,
      versionPolicy: "optional",
    },
    async ({ tx, expectedVersion }) => {
      const supplier = await getSupplier(tx, publicId);
      if (!supplier) throw new HttpError(404, "Supplier not found");
      // The new file and the superseded one's removal commit with the supplier row.
      const nextKey = await replaceFile(tx, supplier.avatarKey, args.file);
      const updatedRows = await tx
        .update(inventorySuppliers)
        .set({
          avatarKey: nextKey,
          updatedAt: Date.now(),
          version: atomicVersionIncrement(inventorySuppliers.version),
        })
        .where(
          and(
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
          loadCurrent: () => getSupplier(tx, publicId),
          safeCurrent: (current) => ({ id: current.publicId, avatarKey: current.avatarKey, version: current.version }),
        });
      }
      const updated = (await getSupplier(tx, publicId))!;
      return {
        result: supplierBase(updated),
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
  return await runImport(
    { pool, session, args },
    {
      operationName: "inventory.importSuppliers",
      entityType: "supplier_import",
      check: () => checkImportRows(args),
      write: async (tx, record) => {
        const publicId = await allocatePublicId("inventorySuppliers", publicIdTaken(tx, inventorySuppliers));
        const now = Date.now();
        const fields = supplierFields(record);
        await tx.insert(inventorySuppliers).values({
          publicId,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
          ...fields,
          currency: fields.currency ?? (await readBusinessCurrency(tx)),
        });
        const supplier = await getSupplier(tx, publicId);
        await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "inventory_supplier", after: supplier });
        return publicId;
      },
    },
  );
};

export const supplierHandlers: Record<string, LocalRpcHandler> = {
  "inventory.listInventorySuppliers": listInventorySuppliers,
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
