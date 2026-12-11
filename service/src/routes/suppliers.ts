// Supplier handlers on the business file (ADR-0002): supplier records with
// their contacts, notes, hand-typed addresses and avatars (attachment rows).
import { and, eq, isNull, sql } from "drizzle-orm";

import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { SUPPLIER_DEFAULTS, SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "../../../src/shared/vocabularies";
import { isEnumValue } from "../../../src/shared/vocabulary";
import { descriptorFor } from "../lib/activity";
import { iso, toOptionalPhone, toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { fileUrl, replaceFile } from "../local/files";
import { checkImportRows as checkRows, FieldError, runImport, type ImportRequest } from "../local/imports";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { inventorySupplierContacts, inventorySuppliers, type InventorySupplier as Supplier } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { inventorySchemas } from "../validation/inventory";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";
import { findForUpsert, findLive, requireRecord, softDelete, updateVersioned } from "../local/entity-store";

type Contact = typeof inventorySupplierContacts.$inferSelect;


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
    status: s.isActive === false ? ("inactive" as const) : ("active" as const),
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

// The supplier's delete blockers (ENTITY_REGISTRY), counted per supplier, by the list field that shows them.
const DEPENDENT_COUNTS = { itemCount: "items", productCount: "product_links", openOrderCount: "open_pos" } as const;
type DependentCounts = Record<keyof typeof DEPENDENT_COUNTS, number>;

/** Each supplier's live items, catalog product links and open purchase orders, in one read. */
function dependentCounts(db: LocalDb): (publicId: string) => DependentCounts {
  const rules = descriptorFor("inventory_supplier")!.deleteBlockers!;
  // Each rule's `$1` (the supplier) becomes the outer row's id: one correlated count per rule.
  const columns = Object.entries(DEPENDENT_COUNTS).map(([field, key]) => {
    const rule = rules.find((r) => r.key === key)!;
    return sql.raw(`(SELECT count(*) FROM "${rule.table}" WHERE ${rule.where.replaceAll("$1", "s.public_id")}) AS "${field}"`);
  });
  const rows = db.all<{ supplier: string } & DependentCounts>(sql`
    SELECT s.public_id AS supplier, ${sql.join(columns, sql.raw(", "))}
    FROM inventory_suppliers s WHERE s.deleted_at IS NULL`);
  const bySupplier = new Map(rows.map(({ supplier, ...counts }) => [supplier, counts]));
  const none = Object.fromEntries(Object.keys(DEPENDENT_COUNTS).map((field) => [field, 0])) as DependentCounts;
  return (publicId) => bySupplier.get(publicId) ?? none;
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

export const listInventorySuppliers = defineHandler("inventory.listInventorySuppliers", async ({ db, args }) => {
  const q = String(args.q ?? "").trim().toLowerCase();
  const limit = args.limit ?? 500;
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
});

/** What a supplier save stores from its arguments; the caller adds the business currency when none is named. */
function supplierFields(args: Record<string, any>, businessCountry: string) {
  return {
    companyName: String(args.name ?? "").trim(),
    tradeName: toOptionalString(args.legalName),
    taxId: toOptionalString(args.taxId),
    taxOffice: toOptionalString(args.taxOffice),
    email: toOptionalString(args.email),
    phone: toOptionalPhone(args.phone, { country: args.country, businessCountry }),
    mobile: toOptionalPhone(args.mobile, { country: args.country, businessCountry }),
    website: toOptionalString(args.website),
    address: toOptionalString(args.address),
    city: toOptionalString(args.city),
    postalCode: toOptionalString(args.postalCode),
    country: toOptionalString(args.country),
    // The schema checked them; an imported row has none.
    supplierType: isEnumValue(SUPPLIER_TYPES, args.supplierType) ? args.supplierType : SUPPLIER_DEFAULTS.type,
    paymentTerms: isEnumValue(SUPPLIER_PAYMENT_TERMS, args.paymentTerms) ? args.paymentTerms : SUPPLIER_DEFAULTS.paymentTerms,
    paymentMethod: isEnumValue(SUPPLIER_PAYMENT_METHODS, args.paymentMethod) ? args.paymentMethod : SUPPLIER_DEFAULTS.paymentMethod,
    creditLimit: args.creditLimit ?? null,
    currency: normalizeCurrencyCode(args.currency),
    bankName: toOptionalString(args.bankName),
    bankIban: toOptionalString(args.bankIban),
    rating: args.rating ?? null,
    notes: toOptionalString(args.notes),
    isActive: args.status !== "inactive",
  };
}

const getInventorySupplier = defineHandler("inventory.getInventorySupplier", async ({ db, args }) => {
  const s = await findLive(db, inventorySuppliers, String(args.id));
  return s ? mapSupplier(db, s) : null;
});

const upsertInventorySupplier = defineHandler("inventory.upsertInventorySupplier", async ({ pool, session, args }) => {
  const payload = supplierFields(args, session.businessCountry);
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
      const existing = requestedId ? await findForUpsert(tx, inventorySuppliers, requestedId, expectedVersion) : null;
      const publicId =
        existing?.publicId ??
        requestedId ??
        allocatePublicId(tx, "inventorySuppliers");
      const now = Date.now();
      // A supplier that names no currency keeps its own, or takes the business currency.
      const currency = payload.currency ?? existing?.currency ?? ((await readSettings(tx)).currency);
      if (existing) {
        await updateVersioned(tx, inventorySuppliers, existing, expectedVersion, { ...payload, currency });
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
            version: NEXT_VERSION,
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
          await tx.insert(inventorySupplierContacts).values({ publicId: allocatePublicId(tx, "inventorySupplierContacts"),
            supplierId: publicId,
            fullName: contactName,
            role: toOptionalString(contact.role),
            email: toOptionalString(contact.email),
            phone: toOptionalPhone(contact.phone, { country: args.country, businessCountry: session.businessCountry }),
            mobile: toOptionalPhone(contact.mobile, { country: args.country, businessCountry: session.businessCountry }),
            isPrimary: Boolean(contact.isPrimary),
            notes: toOptionalString(contact.notes),
            createdAt: now,
            ...buildCreateSyncFields({ now }),
          });
        }
      }
      const supplier = await findLive(tx, inventorySuppliers, publicId);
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
});

const deleteInventorySupplier = defineHandler("inventory.deleteInventorySupplier", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, inventorySuppliers, { id: args.id, expectedVersion, what: "Supplier", entityType: "inventory_supplier" });
    return { result: { success: true } };
  }));

const updateInventorySupplierAvatar = defineHandler("inventory.updateInventorySupplierAvatar", async ({ pool, args }) => {
  const publicId = normalizePublicId(String(args.id));
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const supplier = await requireRecord(tx, inventorySuppliers, publicId, "Supplier", expectedVersion);
      // The new file and the superseded one's removal commit with the supplier row.
      const nextKey = await replaceFile(tx, supplier.avatarKey, args.file);
      const updated = await updateVersioned(tx, inventorySuppliers, supplier, expectedVersion, { avatarKey: nextKey });
      return {
        result: supplierBase(updated),
      };
    },
  );
});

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
function importedSupplier(values: Record<string, string>, businessCountry: string) {
  if (!values.name) throw new FieldError("name", "Supplier name is required");
  const country = values.country ? normalizeCountryToAlpha3(values.country) : undefined;
  if (values.country && !country) throw new FieldError("country", "Supplier country is invalid");
  return { ...values, email: values.email?.toLowerCase(), country, phone: toOptionalPhone(values.phone, { country, businessCountry }), mobile: toOptionalPhone(values.mobile, { country, businessCountry }) };
}

const checkImportRows = (args: Record<string, any>, businessCountry: string) =>
  checkRows(args as ImportRequest, IMPORT_FIELDS, inventorySchemas["inventory.upsertInventorySupplier"], (values) =>
    importedSupplier(values, businessCountry),
  );

/** inventory.getSupplierImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getSupplierImportPreview = defineHandler("inventory.getSupplierImportPreview", async ({ session, args }) => {
  const { records, errors } = await checkImportRows(args, session.businessCountry);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
});

/** inventory.importSuppliers: every row as a supplier, each in History, in one write transaction, or none. */
const importSuppliers = defineHandler("inventory.importSuppliers", async ({ pool, session, args }) => {
  return await runImport(
    { pool, session, args },
    {
      entityType: "supplier_import",
      check: () => checkImportRows(args, session.businessCountry),
      write: async (tx, record) => {
        const publicId = allocatePublicId(tx, "inventorySuppliers");
        const now = Date.now();
        const fields = supplierFields(record, session.businessCountry);
        await tx.insert(inventorySuppliers).values({
          publicId,
          createdAt: now,
          ...buildCreateSyncFields({ now }),
          ...fields,
          currency: fields.currency ?? ((await readSettings(tx)).currency),
        });
        const supplier = await findLive(tx, inventorySuppliers, publicId);
        await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "inventory_supplier", after: supplier });
        return publicId;
      },
    },
  );
});

export const supplierHandlers = {
  "inventory.listInventorySuppliers": listInventorySuppliers,
  "inventory.getInventorySupplier": getInventorySupplier,
  "inventory.upsertInventorySupplier": upsertInventorySupplier,
  "inventory.deleteInventorySupplier": deleteInventorySupplier,
  "inventory.updateInventorySupplierAvatar": updateInventorySupplierAvatar,
  "inventory.getSupplierImportPreview": getSupplierImportPreview,
  "inventory.importSuppliers": importSuppliers,
} satisfies RpcTable<LocalRpcHandler>;
