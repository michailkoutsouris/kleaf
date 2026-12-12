import { defineVocabulary } from "@/lib/vocabulary";
import { CubeIcon, PackageIcon, WrenchIcon } from "@/components/ui/phosphor-icons";
import { CATALOG_ITEM_TYPES } from "@/shared/vocabularies";

export const CATALOG_ITEM_TYPE = defineVocabulary(CATALOG_ITEM_TYPES.entries, { product: PackageIcon, service: WrenchIcon, bundle: CubeIcon });
