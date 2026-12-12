// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf, formObject, numberString } from "@/lib/validation";
import { manualTemplate } from "@/shared/rpc-schemas/catalog";

const catalogItemArgs = argsOf("catalog.upsertCatalogItem");
export const catalogItemSchema = catalogItemArgs.pick({ customName: true, notes: true }).extend({
  defaultPrice: numberString(catalogItemArgs.shape.defaultPrice.unwrap()),
  vatRate: catalogItemArgs.shape.vatRate.unwrap(),
  unitLabel: catalogItemArgs.shape.unitLabel.unwrap(),
});

export const catalogManualTemplateSchema = formObject(manualTemplate).pick({ categoryCode: true, categoryLabel: true, templateName: true, description: true });
