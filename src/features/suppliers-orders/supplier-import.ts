import type { ImportDefinition } from "@/lib/import-storage";
import { api } from "@/lib/rpc-api";
import { inventorySupplierProfileSchema } from "@/lib/validation";
import { SUPPLIER_DEFAULTS } from "@/shared/vocabularies";
import { SUPPLIER_IMPORT_FIELDS } from "@/shared/import-fields";

export const SUPPLIER_IMPORT: ImportDefinition = {
  module: "suppliers-orders",
  title: "Import suppliers",
  intro: "Match each supplier field to a column of your file, or leave it out.",
  fields: SUPPLIER_IMPORT_FIELDS,
  previewColumns: [
    { key: "name", label: "Name" },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone" },
    { key: "city", label: "City" },
    { key: "country", label: "Country" },
  ],
  toImport: "Suppliers to import: {{count}}",
  imported: "Suppliers imported",
  added: "Suppliers added: {{count}}. You can undo the import from History.",
  failed: "Couldn't import suppliers",
  preview: api.suppliers.getImportPreview,
  run: api.suppliers.importSuppliers,
  // Payment and currency take the supplier form's defaults on save.
  form: {
    schema: inventorySupplierProfileSchema,
    defaults: {
      name: "",
      supplierType: SUPPLIER_DEFAULTS.type,
      paymentTerms: SUPPLIER_DEFAULTS.paymentTerms,
      paymentMethod: SUPPLIER_DEFAULTS.paymentMethod,
      currency: "",
      contacts: [],
    },
  },
};
