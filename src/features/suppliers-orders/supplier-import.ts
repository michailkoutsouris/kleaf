import type { ImportDefinition } from "@/lib/import-storage";
import { api } from "@/lib/rpc-api";
import { inventorySupplierProfileSchema } from "@/lib/validation";
import { SUPPLIER_DEFAULTS } from "@/shared/vocabularies";

export const SUPPLIER_IMPORT: ImportDefinition = {
  module: "suppliers-orders",
  title: "Import suppliers",
  intro: "Match each supplier field to a column of your file, or leave it out.",
  fields: [
    { field: "name", label: "Name", required: true },
    { field: "legalName", label: "Legal Name" },
    { field: "taxId", label: "Tax ID" },
    { field: "taxOffice", label: "Tax Office" },
    { field: "email", label: "Email" },
    { field: "phone", label: "Phone" },
    { field: "mobile", label: "Mobile" },
    { field: "website", label: "Website" },
    { field: "address", label: "Address" },
    { field: "city", label: "City" },
    { field: "postalCode", label: "Postal code" },
    { field: "country", label: "Country" },
    { field: "notes", label: "Notes" },
  ],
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
  preview: api.inventory.getSupplierImportPreview,
  run: api.inventory.importSuppliers,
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
