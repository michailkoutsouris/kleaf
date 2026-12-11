import { defineVocabulary } from "@/lib/vocabulary";
import { CATALOG_ITEM_TYPES } from "@/shared/vocabularies";

export const CATALOG_ITEM_TYPE = defineVocabulary(CATALOG_ITEM_TYPES.entries);
