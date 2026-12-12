import type { ImportDefinition } from "@/lib/import-storage";
import { api } from "@/lib/rpc-api";
import { customerSchema } from "@/lib/validation";
import { CUSTOMER_DEFAULTS } from "@/shared/vocabularies";
import { CUSTOMER_IMPORT_FIELDS } from "@/shared/import-fields";

export const CUSTOMER_IMPORT: ImportDefinition = {
  module: "customers",
  title: "Import customers",
  intro: "Match each customer field to a column of your file, or leave it out.",
  fields: CUSTOMER_IMPORT_FIELDS,
  previewColumns: ["fullName", "companyName", "email", "phone", "city", "country"].map((key) => ({
    key,
    label: CUSTOMER_IMPORT_FIELDS.find((f) => f.field === key)!.label,
  })),
  toImport: "Customers to import: {{count}}",
  imported: "Customers imported",
  added: "Customers added: {{count}}. You can undo the import from History.",
  failed: "Couldn't import customers",
  preview: api.customers.getImportPreview,
  run: api.customers.importCustomers,
  // What the customer form starts with, for the fields a file has no column for.
  form: {
    schema: customerSchema,
    defaults: { ...CUSTOMER_DEFAULTS, fullName: "", country: "" },
  },
};
