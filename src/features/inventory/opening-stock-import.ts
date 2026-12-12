import type { ImportDefinition } from "@/lib/import-storage";
import { api } from "@/lib/rpc-api";
import { OPENING_STOCK_IMPORT_FIELDS } from "@/shared/import-fields";

export const OPENING_STOCK_IMPORT: ImportDefinition = {
  module: "inventory",
  title: "Import opening stock",
  intro:
    "Match each field to a column of your file, or leave it out. Items are found by SKU at their location, and an item the file names that doesn't exist yet is created.",
  fields: OPENING_STOCK_IMPORT_FIELDS,
  previewColumns: [
    { key: "sku", label: "SKU" },
    { key: "name", label: "Name" },
    { key: "quantity", label: "Quantity" },
    { key: "locationName", label: "Location" },
  ],
  toImport: "Stock levels to import: {{count}}",
  imported: "Opening stock imported",
  added: "Stock levels recorded: {{count}}. You can undo the import from History.",
  failed: "Couldn't import opening stock",
  preview: api.inventory.getOpeningStockImportPreview,
  run: api.inventory.importOpeningStock,
};
