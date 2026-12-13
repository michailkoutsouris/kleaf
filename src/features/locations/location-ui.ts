import {
  BuildingApartmentIcon,
  BuildingsIcon,
  CarIcon,
  MapPinIcon,
  StorefrontIcon,
  WarehouseIcon,
} from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";
import { LOCATION_TYPES } from "@/shared/vocabularies";

/** A location's kind. It is not a status, so its chip stays neutral and the icon tells the types apart. */
export const LOCATION_TYPE = defineVocabulary(LOCATION_TYPES.entries, { warehouse: WarehouseIcon, store: StorefrontIcon, office: BuildingsIcon, garage: CarIcon, site: MapPinIcon, other: BuildingApartmentIcon });
