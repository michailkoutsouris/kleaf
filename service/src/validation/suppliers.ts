// Supplier saves, lists and imports. The name is required here; the import
// handler keeps its own per-row errors.
import { amount, deleteArgs, idArg, importColumn, importSchemas, mutationBase, notesText, optionalIdArg, pageSize, quantity, shortText, z } from "./common";
import { avatarUpload } from "./files";
import { activeStatus } from "./inventory";
import { SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { ADDRESS_MAX, CONTACT_MAX, COUNTRY_MAX, CURRENCY_MAX, LINE_MAX, SUPPLIER_MAX, TAX_IDENTITY_MAX } from "../../../src/shared/field-limits";

const supplierContact = z
  .object({
    // Handler skips contacts with an empty name; nothing is required here.
    name: z.string().max(SUPPLIER_MAX.contactName).optional().nullable(),
    role: z.string().max(SUPPLIER_MAX.contactRole).optional().nullable(),
    email: z.string().max(CONTACT_MAX.email).optional().nullable(),
    phone: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    mobile: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    isPrimary: z.boolean().optional(),
    notes: z.string().max(LINE_MAX.notes).optional().nullable(),
  })
  .passthrough();

export const upsertSupplier = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().trim().min(1, "Supplier name is required").max(SUPPLIER_MAX.name),
    legalName: z.string().max(SUPPLIER_MAX.legalName).optional().nullable(),
    taxId: z.string().max(TAX_IDENTITY_MAX.taxId).optional().nullable(),
    taxOffice: z.string().max(TAX_IDENTITY_MAX.taxOffice).optional().nullable(),
    email: z.string().max(CONTACT_MAX.email).optional().nullable(),
    phone: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    mobile: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    website: z.string().max(SUPPLIER_MAX.website).optional().nullable(),
    address: z.string().max(ADDRESS_MAX.address).optional().nullable(),
    city: z.string().max(ADDRESS_MAX.city).optional().nullable(),
    postalCode: z.string().max(ADDRESS_MAX.postalCode).optional().nullable(),
    country: z.string().max(COUNTRY_MAX).optional().nullable(),
    supplierType: z.enum(SUPPLIER_TYPES.values).optional().nullable(),
    paymentTerms: z.enum(SUPPLIER_PAYMENT_TERMS.values).optional().nullable(),
    paymentMethod: z.enum(SUPPLIER_PAYMENT_METHODS.values).optional().nullable(),
    creditLimit: amount.optional().nullable(),
    currency: z.string().max(CURRENCY_MAX).optional().nullable(),
    bankName: z.string().max(SUPPLIER_MAX.bankName).optional().nullable(),
    bankIban: z.string().max(SUPPLIER_MAX.bankIban).optional().nullable(),
    rating: quantity.optional().nullable(),
    notes: notesText.optional().nullable(),
    status: activeStatus,
    contacts: z.array(supplierContact).max(1000).optional().nullable(),
  })
  .passthrough();

const supplierImport = importSchemas({
  name: importColumn,
  legalName: importColumn.nullish(),
  taxId: importColumn.nullish(),
  taxOffice: importColumn.nullish(),
  email: importColumn.nullish(),
  phone: importColumn.nullish(),
  mobile: importColumn.nullish(),
  website: importColumn.nullish(),
  address: importColumn.nullish(),
  city: importColumn.nullish(),
  postalCode: importColumn.nullish(),
  country: importColumn.nullish(),
  notes: importColumn.nullish(),
});

const listSuppliers = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(500),
    status: activeStatus,
  })
  .passthrough();

export const suppliersSchemas = {
  "suppliers.listSuppliers": listSuppliers,
  "suppliers.getSupplier": z.object({ id: optionalIdArg }).passthrough(),
  "suppliers.upsertSupplier": upsertSupplier,
  "suppliers.updateSupplierAvatar": z
    .object({
      ...mutationBase,
      id: idArg,
      file: avatarUpload,
    })
    .passthrough(),
  "suppliers.getImportPreview": supplierImport.preview,
  "suppliers.importSuppliers": supplierImport.import,
  "suppliers.deleteSupplier": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
