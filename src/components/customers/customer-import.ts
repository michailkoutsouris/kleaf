import type { ImportDefinition } from "@/lib/import-storage";
import { api } from "@/lib/rpc-api";
import { customerSchema } from "@/lib/validation";

const FIELDS = [
  { field: "fullName", label: "Full Name", required: true },
  { field: "companyName", label: "Company Name" },
  { field: "taxId", label: "Tax ID" },
  { field: "taxOffice", label: "Tax Office" },
  { field: "email", label: "Email" },
  { field: "phone", label: "Phone" },
  { field: "address", label: "Address" },
  { field: "city", label: "City" },
  { field: "postalCode", label: "Postal code" },
  { field: "country", label: "Country", required: true },
  { field: "notes", label: "Notes" },
] as const;

export const CUSTOMER_IMPORT: ImportDefinition = {
  module: "customers",
  title: "Import customers",
  intro: "Match each customer field to a column of your file, or leave it out.",
  fields: FIELDS,
  previewColumns: ["fullName", "companyName", "email", "phone", "city", "country"].map((key) => ({
    key,
    label: FIELDS.find((f) => f.field === key)!.label,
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
    defaults: { customerType: "individual", fullName: "", country: "", preferredContactMethod: "email", marketingConsent: false },
  },
};
