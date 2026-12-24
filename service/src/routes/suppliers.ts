// Supplier handlers on the business file (ADR-0002): supplier records with
// their contacts, notes, hand-typed addresses and avatars (attachment rows).
import { and, eq, isNull, sql } from "drizzle-orm";

import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { roundMoney } from "../../../src/shared/rounding";
import { ACTIVE_PURCHASE_ORDER_STATUSES, isActiveStatus, SUPPLIER_DEFAULTS } from "../../../src/shared/vocabularies";
import { toOptionalPhone, toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { descriptorFor, logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { fileUrl } from "../local/files";
import { checkImportRows as checkRows, FieldError, runImport, type ImportRequest } from "../local/imports";
import { NEXT_VERSION, runMutation } from "../local/mutations";
import { inventorySupplierContacts, inventorySuppliers, type InventorySupplier as Supplier, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { upsertSupplier as upsertSupplierArgs } from "../../../src/shared/rpc-schemas/suppliers";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler, type RpcTable } from "./types";
import { findForUpsert, findLive, replaceAvatar, softDelete, updateVersioned, type HistoryCtx } from "../local/entity-store";
import { matchesFields, SEARCH_FIELDS } from "../../../src/shared/search";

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
    name: s.name,
    legalName: s.legalName ?? undefined,
    taxId: s.taxId ?? undefined,
    taxOffice: s.taxOffice ?? undefined,
    email: s.email ?? undefined,
    phone: s.phone ?? undefined,
    mobile: s.mobile ?? undefined,
    website: s.website ?? undefined,
    address: s.address ?? undefined,
    city: s.city ?? undefined,
    postalCode: s.postalCode ?? undefined,
    region: s.region ?? undefined,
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
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    version: s.version,
  };
}

// The supplier's delete blockers (ENTITY_REGISTRY), counted per supplier, by the list field that shows them.
const DEPENDENT_COUNTS = { itemCount: "items", productCount: "product_links" } as const;
type DependentCounts = Record<keyof typeof DEPENDENT_COUNTS | "openOrderCount", number>;
// Open orders are the active ones, as the supplier's page counts them.
const OPEN_ORDER_COUNT = sql.raw(
  `(SELECT count(*) FROM purchase_orders WHERE supplier_id = s.public_id AND deleted_at IS NULL AND status IN (${ACTIVE_PURCHASE_ORDER_STATUSES.map((status) => `'${status}'`).join(",")})) AS "openOrderCount"`,
);

/** Each supplier's live items, catalog product links and open purchase orders, in one read. */
function dependentCounts(db: LocalDb): (publicId: string) => DependentCounts {
  const rules = descriptorFor("inventory_supplier")!.deleteBlockers!;
  // Each rule's `$1` (the supplier) becomes the outer row's id: one correlated count per rule.
  const columns = Object.entries(DEPENDENT_COUNTS).map(([field, key]) => {
    const rule = rules.find((r) => r.key === key)!;
    return sql.raw(`(SELECT count(*) FROM "${rule.table}" WHERE ${rule.where.replaceAll("$1", "s.public_id")}) AS "${field}"`);
  });
  const rows = db.all<{ supplier: string } & DependentCounts>(sql`
    SELECT s.public_id AS supplier, ${sql.join([...columns, OPEN_ORDER_COUNT], sql.raw(", "))}
    FROM inventory_suppliers s WHERE s.deleted_at IS NULL`);
  const bySupplier = new Map(rows.map(({ supplier, ...counts }) => [supplier, counts]));
  const none: DependentCounts = { itemCount: 0, productCount: 0, openOrderCount: 0 };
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

export const listSuppliers = defineHandler("suppliers.listSuppliers", async ({ db, args }) => {
  const q = args.q?.trim() ?? "";
  // A whole list: every live supplier unless the caller asks for fewer.
  const limit = args.limit;
  let suppliers = await liveSuppliers(db);
  if (args.status) {
    const wantActive = isActiveStatus(args.status);
    suppliers = suppliers.filter((s) => (s.isActive !== false) === wantActive);
  }
  if (q) {
    suppliers = suppliers.filter((s) => matchesFields(SEARCH_FIELDS.supplier({ ...s, id: s.publicId }), q));
  }
  const counts = dependentCounts(db);
  return suppliers
    .sort((l, r) => l.name.localeCompare(r.name))
    .slice(0, limit)
    .map((s) => ({ ...supplierBase(s), ...counts(s.publicId) }));
});

/** What a supplier save stores from its arguments; the caller adds the business currency when none is named. */
function supplierFields(args: Record<string, any>, businessCountry: string) {
  const rawCountry = toOptionalString(args.country);
  const country = rawCountry ? normalizeCountryToAlpha3(rawCountry) : null;
  if (rawCountry && !country) throw new HttpError(400, "Supplier country is invalid");
  return {
    name: String(args.name ?? "").trim(),
    legalName: toOptionalString(args.legalName),
    taxId: toOptionalString(args.taxId),
    taxOffice: toOptionalString(args.taxOffice),
    email: toOptionalString(args.email),
    phone: toOptionalPhone(args.phone, { country, businessCountry }),
    mobile: toOptionalPhone(args.mobile, { country, businessCountry }),
    website: toOptionalString(args.website),
    address: toOptionalString(args.address),
    city: toOptionalString(args.city),
    postalCode: toOptionalString(args.postalCode),
    region: toOptionalString(args.region),
    country,
    // The schema checked them; an imported row has none.
    supplierType: args.supplierType ?? SUPPLIER_DEFAULTS.type,
    paymentTerms: args.paymentTerms ?? SUPPLIER_DEFAULTS.paymentTerms,
    paymentMethod: args.paymentMethod ?? SUPPLIER_DEFAULTS.paymentMethod,
    creditLimit: args.creditLimit ?? null,
    currency: normalizeCurrencyCode(args.currency),
    bankName: toOptionalString(args.bankName),
    bankIban: toOptionalString(args.bankIban),
    rating: args.rating ?? null,
    notes: toOptionalString(args.notes),
    isActive: isActiveStatus(args.status),
  };
}

/**
 * Creates a supplier with fields built by `supplierFields` (the save's rules)
 * and logs it to History: a supplier save and an import row both create one
 * this way. `publicId` is the id the caller proposed, if any.
 */
async function insertSupplier(ctx: HistoryCtx, fields: ReturnType<typeof supplierFields> & { currency: string }, publicId?: string) {
  const [saved] = await ctx.db.insert(inventorySuppliers).values({
    publicId: publicId ?? allocatePublicId(ctx.db, "inventorySuppliers"),
    ...createStamp(Date.now()),
    ...fields,
  }).returning();
  await logEntityActivity(ctx, { action: "create", entityType: "inventory_supplier", before: null, after: saved! });
  return saved!;
}

const getSupplier = defineHandler("suppliers.getSupplier", async ({ db, args }) => {
  const s = await findLive(db, inventorySuppliers, String(args.id));
  return s ? mapSupplier(db, s) : null;
});

const upsertSupplier = defineHandler("suppliers.upsertSupplier", async ({ pool, session, args }) => {
  const payload = supplierFields(args, session.businessCountry);
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const requestedId = args.id ? normalizePublicId(args.id) : null;
      const existing = requestedId ? await findForUpsert(tx, inventorySuppliers, requestedId, expectedVersion) : null;
      const publicId =
        existing?.publicId ??
        requestedId ??
        allocatePublicId(tx, "inventorySuppliers");
      const now = Date.now();
      // A supplier that names no currency keeps its own, or takes the business currency.
      const currency = payload.currency ?? existing?.currency ?? ((await readSettings(tx)).currency);
      const rounded = { ...payload, currency, creditLimit: payload.creditLimit == null ? null : roundMoney(payload.creditLimit, currency) };
      if (existing) {
        // The window's form has no status: an edit without one keeps the supplier's.
        await updateVersioned(tx, inventorySuppliers, existing, expectedVersion, { ...rounded, isActive: args.status == null ? existing.isActive : rounded.isActive });
      } else {
        await insertSupplier({ db: tx, session, args }, rounded, publicId);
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
          const contactName = (contact?.name ?? "").trim();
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
            ...createStamp(now),
          });
        }
      }
      const supplier = await findLive(tx, inventorySuppliers, publicId);
      if (!supplier) throw new HttpError(500, "Supplier could not be saved");
      if (existing) {
        await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "inventory_supplier", before: existing, after: supplier });
      }
      return {
        result: await mapSupplier(tx, supplier),
      };
    },
  );
});

const deleteSupplier = defineHandler("suppliers.deleteSupplier", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, inventorySuppliers, { id: args.id, expectedVersion, entityType: "inventory_supplier" });
    return { result: { success: true } };
  }));

const updateSupplierAvatar = defineHandler("suppliers.updateSupplierAvatar", async ({ pool, session, args }) => {
  return await runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const updated = await replaceAvatar({ db: tx, session, args }, inventorySuppliers, normalizePublicId(args.id), "inventory_supplier", expectedVersion, args.file);
    return { result: await mapSupplier(tx, updated) };
  });
});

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
  "region",
  "country",
  "notes",
] as const;

/**
 * A row's supplier as the supplier form saves it: a name is required, the
 * country is stored as its ISO alpha-3 code, phones as E.164 when they parse
 * and the email in lower case.
 */
function importedSupplier(values: Partial<Record<(typeof IMPORT_FIELDS)[number], string>>, businessCountry: string) {
  if (!values.name) throw new FieldError("name", "Supplier name is required");
  const country = values.country ? normalizeCountryToAlpha3(values.country) : undefined;
  if (values.country && !country) throw new FieldError("country", "Supplier country is invalid");
  return { ...values, email: values.email?.toLowerCase(), country, phone: toOptionalPhone(values.phone, { country, businessCountry }), mobile: toOptionalPhone(values.mobile, { country, businessCountry }) };
}

const checkImportRows = (args: Record<string, any>, businessCountry: string) =>
  checkRows(args as ImportRequest, IMPORT_FIELDS, upsertSupplierArgs, (values) =>
    importedSupplier(values, businessCountry),
  );

/** suppliers.getImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getImportPreview = defineHandler("suppliers.getImportPreview", async ({ session, args }) => {
  const { records, errors } = await checkImportRows(args, session.businessCountry);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
});

/** suppliers.importSuppliers: every row as a supplier, each in History, in one write transaction, or none. */
const importSuppliers = defineHandler("suppliers.importSuppliers", async ({ pool, session, args }) => {
  return await runImport(
    { pool, session, args },
    {
      entityType: "supplier_import",
      check: () => checkImportRows(args, session.businessCountry),
      write: async (tx, record) => {
        const fields = supplierFields(record, session.businessCountry);
        const currency = fields.currency ?? (await readSettings(tx)).currency;
        return (await insertSupplier({ db: tx, session, args }, { ...fields, currency })).publicId;
      },
    },
  );
});

export const supplierHandlers = {
  "suppliers.listSuppliers": listSuppliers,
  "suppliers.getSupplier": getSupplier,
  "suppliers.upsertSupplier": upsertSupplier,
  "suppliers.deleteSupplier": deleteSupplier,
  "suppliers.updateSupplierAvatar": updateSupplierAvatar,
  "suppliers.getImportPreview": getImportPreview,
  "suppliers.importSuppliers": importSuppliers,
} satisfies RpcTable<LocalRpcHandler>;
