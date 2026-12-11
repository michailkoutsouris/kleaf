// Argument schemas for service/src/routes/customers.ts — derived from every
// `args.*` read in the handlers. The name is required here; the handler keeps
// its normalization errors (country), which the import shares.
import {
  idArg,
  importColumn,
  importSchemas,
  mutationBase,
  longText,
  noArgs,
  optionalIdArg,
  shortText,
  taxGroupId,
  z,
} from "./common";
import { avatarUpload } from "./files";
import { CUSTOMER_SEGMENTS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const upsertCustomer = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    customerType: shortText.optional(),
    fullName: z.string().max(300).trim().min(1, "Customer name is required"),
    companyName: shortText.optional().nullable(),
    taxId: z.string().max(64).optional().nullable(),
    taxOffice: shortText.optional().nullable(),
    email: z.string().max(320).optional().nullable(),
    phone: z.string().max(64).optional().nullable(),
    countryCode: z.string().max(16).optional().nullable(),
    address: shortText.optional().nullable(),
    city: z.string().max(120).optional().nullable(),
    postalCode: z.string().max(32).optional().nullable(),
    country: shortText.optional().nullable(),
    customerSegment: z.enum(CUSTOMER_SEGMENTS.values).optional(),
    preferredContactMethod: z.string().max(50).optional(),
    marketingConsent: z.boolean().optional(),
    notes: longText.optional().nullable(),
    priceListId: optionalIdArg,
    creditLimit: z.number().min(0).max(999_999_999).optional().nullable(),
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
