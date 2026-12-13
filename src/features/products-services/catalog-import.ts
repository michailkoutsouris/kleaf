import type { ImportDefinition } from "@/lib/import-storage";
import { api } from "@/lib/rpc-api";
import { CATALOG_IMPORT_FIELDS } from "@/shared/import-fields";

import { CATALOG_ITEM_TYPE } from "./catalog-ui";
import { FIELD_LABELS } from "@/shared/field-labels";

export const CATALOG_IMPORT: ImportDefinition = {
  module: "products-services",
  title: "Import catalog items",
  intro: "Match each catalog field to a column of your file, or leave it out.",
  fields: CATALOG_IMPORT_FIELDS,
  previewColumns: [
    { key: "name", label: "Name" },
    { key: "itemType", label: "Item type", value: CATALOG_ITEM_TYPE.label },
    { key: "categoryCode", label: "Classification code" },
    { key: "defaultPrice", label: FIELD_LABELS.sellingPrice },
    { key: "locationName", label: "Location" },
  ],
  toImport: "Catalog items to import: {{count}}",
  imported: "Catalog items imported",
  added: "Catalog items added: {{count}}. You can undo the import from History.",
  failed: "Couldn't import catalog items",
  preview: api.catalog.getImportPreview,
  run: api.catalog.importCatalogItems,
  // A whole file is all products or all services; bundles are built in the app.
  fileChoice: {
    field: "itemType",
    label: "Type of every item",
    placeholder: "Choose product or service",
    options: () => CATALOG_ITEM_TYPE.options().filter(({ value }) => value !== "bundle"),
  },
};
