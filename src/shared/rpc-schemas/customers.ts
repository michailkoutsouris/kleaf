// The name is required here; the handler keeps its normalization errors
// (country), which the import shares.
import { addressArgs, amount, deleteArgs, emailArg, idArg, importSchemas, mutationBase, noArgs, notesText, optionalIdArg, phoneArg, taxGroupId, taxIdentityArgs, z, keyText } from "./common";
import { avatarUpload } from "./files";
import { CONTACT_METHODS, CUSTOMER_SEGMENTS, CUSTOMER_TYPES } from "../vocabularies";
import { COUNTRY_MAX, CUSTOMER_MAX, NAME_MIN } from "../field-limits";
import type { RpcTable } from "../rpc-catalogue";
import { CUSTOMER_IMPORT_FIELDS } from "../import-fields";

const upsertCustomer = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    customerType: z.enum(CUSTOMER_TYPES.values).optional(),
    fullName: z.string().max(CUSTOMER_MAX.fullName).trim().min(NAME_MIN, "Customer name is required"),
    companyName: z.string().trim().max(CUSTOMER_MAX.companyName).optional().nullable(),
    ...taxIdentityArgs,
    email: emailArg,
    phone: phoneArg,
    countryCode: keyText.optional().nullable(),
    ...addressArgs,
    country: z.string().trim().max(COUNTRY_MAX).optional().nullable(),
    customerSegment: z.enum(CUSTOMER_SEGMENTS.values).optional(),
    preferredContactMethod: z.enum(CONTACT_METHODS.values).optional(),
    marketingConsent: z.boolean().optional(),
    notes: notesText.optional().nullable(),
    priceListId: optionalIdArg,
    creditLimit: amount.optional().nullable(),
    // A tax group from settings that overrides the items' groups (an exempt one marks the customer exempt).
    taxGroupId,
  })
  .passthrough();

const customerImport = importSchemas(CUSTOMER_IMPORT_FIELDS);

export const customersSchemas = {
  "customers.getImportPreview": customerImport.preview,
  "customers.importCustomers": customerImport.import,
  "customers.listCustomers": noArgs,
  "customers.getCustomer": z.object({ id: optionalIdArg }).passthrough(),
  "customers.getCustomerStats": noArgs,
  "customers.getCreditStatus": z.object({ customerId: idArg }).passthrough(),
  "customers.upsertCustomer": upsertCustomer,
  "customers.deleteCustomer": deleteArgs,
  "customers.updateCustomerAvatar": z
    .object({
      ...mutationBase,
      id: idArg,
      file: avatarUpload,
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
