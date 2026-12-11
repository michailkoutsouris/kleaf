// Argument schemas for service/src/routes/customers.ts — derived from every
// `args.*` read in the handlers. The name is required here; the handler keeps
// its normalization errors (country), which the import shares.
import {
  amount,
  idArg,
  importColumn,
  importSchemas,
  mutationBase,
  noArgs,
  notesText,
  optionalIdArg,
  taxGroupId,
  z,
} from "./common";
import { avatarUpload } from "./files";
import { CONTACT_METHODS, CUSTOMER_SEGMENTS, CUSTOMER_TYPES } from "../../../src/shared/vocabularies";
import { ADDRESS_MAX, CONTACT_MAX, COUNTRY_MAX, CUSTOMER_MAX, TAX_IDENTITY_MAX } from "../../../src/shared/field-limits";
import type { RpcTable } from "../routes/types";

const upsertCustomer = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    customerType: z.enum(CUSTOMER_TYPES.values).optional(),
    fullName: z.string().max(CUSTOMER_MAX.fullName).trim().min(1, "Customer name is required"),
    companyName: z.string().max(CUSTOMER_MAX.companyName).optional().nullable(),
    taxId: z.string().max(TAX_IDENTITY_MAX.taxId).optional().nullable(),
    taxOffice: z.string().max(TAX_IDENTITY_MAX.taxOffice).optional().nullable(),
    email: z.string().max(CONTACT_MAX.email).optional().nullable(),
    phone: z.string().max(CONTACT_MAX.phone).optional().nullable(),
    countryCode: z.string().max(16).optional().nullable(),
    address: z.string().max(ADDRESS_MAX.address).optional().nullable(),
    city: z.string().max(ADDRESS_MAX.city).optional().nullable(),
    postalCode: z.string().max(ADDRESS_MAX.postalCode).optional().nullable(),
    country: z.string().max(COUNTRY_MAX).optional().nullable(),
    customerSegment: z.enum(CUSTOMER_SEGMENTS.values).optional(),
    preferredContactMethod: z.enum(CONTACT_METHODS).optional(),
    marketingConsent: z.boolean().optional(),
    notes: notesText.optional().nullable(),
    priceListId: optionalIdArg,
    creditLimit: amount.optional().nullable(),
    // A tax group from settings that overrides the items' groups (an exempt one marks the customer exempt).
    taxGroupId,
  })
  .passthrough();

const customerImport = importSchemas({
  fullName: importColumn,
  country: importColumn,
  companyName: importColumn.nullish(),
  taxId: importColumn.nullish(),
  taxOffice: importColumn.nullish(),
  email: importColumn.nullish(),
  phone: importColumn.nullish(),
  address: importColumn.nullish(),
  city: importColumn.nullish(),
  postalCode: importColumn.nullish(),
  notes: importColumn.nullish(),
});

export const customersSchemas = {
  "customers.getImportPreview": customerImport.preview,
  "customers.importCustomers": customerImport.import,
  "customers.listCustomers": noArgs,
  "customers.getCustomer": z.object({ id: optionalIdArg }).passthrough(),
  "customers.getCustomerStats": noArgs,
  "customers.getCreditStatus": z.object({ customerId: idArg }).passthrough(),
  "customers.upsertCustomer": upsertCustomer,
  "customers.deleteCustomer": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "customers.updateCustomerAvatar": z
    .object({
      ...mutationBase,
      id: idArg,
      file: avatarUpload,
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
