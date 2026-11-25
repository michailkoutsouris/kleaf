// Argument schemas for worker/src/routes/customers.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; the handler keeps its own
// required-field/normalization errors (country, fullName).
import {
  idArg,
  mutationBase,
  longText,
  noArgs,
  optionalIdArg,
  shortText,
  z,
} from "./common";
import { avatarUpload } from "./files";

const upsertCustomer = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    customerType: shortText.optional(),
    fullName: z.string().min(1).max(300),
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
    customerSegment: z.enum(["new", "regular", "vip", "inactive"]).optional(),
    preferredContactMethod: z.string().max(50).optional(),
    marketingConsent: z.boolean().optional(),
    notes: longText.optional().nullable(),
    priceListId: optionalIdArg,
    creditLimit: z.number().min(0).max(999_999_999).optional().nullable(),
  })
  .passthrough();

// A file the import wizard read: its rows (the header row left out) as text
// cells, and the column each customer field takes. The wizard refuses files
// over the same row and column limits (src/lib/import-file.ts) before sending.
const importColumn = z.number().int().min(0).max(99);
const customerImport = {
  rows: z.array(z.array(z.string().max(5_000)).max(100)).min(1).max(5_000),
  mapping: z.object({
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
  }),
  fileName: z.string().max(255).optional(),
};

export const customersSchemas: Record<string, z.ZodTypeAny> = {
  "customers.getImportPreview": z.object(customerImport).passthrough(),
  "customers.importCustomers": z.object({ ...mutationBase, ...customerImport }).passthrough(),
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
};
