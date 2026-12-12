// Supplier saves, lists and imports. The name is required here; the import
// handler keeps its own per-row errors.
import { addressArgs, amount, deleteArgs, emailArg, idArg, importSchemas, mutationBase, notesText, optionalIdArg, pageSize, phoneArg, shortText, taxIdentityArgs, z } from "./common";
import { avatarUpload } from "./files";
import { activeStatus } from "./inventory";
import { SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { COUNTRY_MAX, CURRENCY_MAX, LINE_MAX, SUPPLIER_MAX, LIST_MAX, NAME_MIN } from "../field-limits";
import { SUPPLIER_IMPORT_FIELDS } from "../import-fields";

export const supplierContact = z
  .object({
    // Handler skips contacts with an empty name; nothing is required here.
    name: z.string().trim().max(SUPPLIER_MAX.contactName).optional().nullable(),
    role: z.string().trim().max(SUPPLIER_MAX.contactRole).optional().nullable(),
    email: emailArg,
    phone: phoneArg,
    mobile: phoneArg,
    isPrimary: z.boolean().optional(),
    notes: z.string().trim().max(LINE_MAX.notes).optional().nullable(),
  })
  .passthrough();

export const upsertSupplier = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().trim().min(NAME_MIN, "Supplier name is required").max(SUPPLIER_MAX.name),
    legalName: z.string().trim().max(SUPPLIER_MAX.legalName).optional().nullable(),
    ...taxIdentityArgs,
    email: emailArg,
    phone: phoneArg,
    mobile: phoneArg,
    website: z.string().trim().max(SUPPLIER_MAX.website).optional().nullable(),
    ...addressArgs,
    country: z.string().trim().max(COUNTRY_MAX).optional().nullable(),
    supplierType: z.enum(SUPPLIER_TYPES.values).optional().nullable(),
    paymentTerms: z.enum(SUPPLIER_PAYMENT_TERMS.values).optional().nullable(),
    paymentMethod: z.enum(SUPPLIER_PAYMENT_METHODS.values).optional().nullable(),
    creditLimit: amount.optional().nullable(),
    currency: z.string().trim().max(CURRENCY_MAX).optional().nullable(),
    bankName: z.string().trim().max(SUPPLIER_MAX.bankName).optional().nullable(),
    bankIban: z.string().trim().toUpperCase().max(SUPPLIER_MAX.bankIban).optional().nullable(),
    rating: z.number().int().min(0).max(5).optional().nullable(),
    notes: notesText.optional().nullable(),
    status: activeStatus,
    contacts: z.array(supplierContact).max(1000).optional().nullable(),
  })
  .passthrough();

const supplierImport = importSchemas(SUPPLIER_IMPORT_FIELDS);

const listSuppliers = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(LIST_MAX.suppliers),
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
