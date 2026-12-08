import {
  BuildingApartmentIcon,
  BuildingsIcon,
  CarIcon,
  MapPinIcon,
  StorefrontIcon,
  WarehouseIcon,
} from "@/components/ui/phosphor-icons";
import type { LocationType } from "@/lib/locations-storage";
import { defineVocabulary } from "@/lib/vocabulary";

/** A location's kind. It is not a status, so its chip stays neutral and the icon tells the types apart. */
export const LOCATION_TYPE = defineVocabulary<LocationType>({
  warehouse: { label: "Warehouse", icon: WarehouseIcon },
  store: { label: "Store", icon: StorefrontIcon },
  office: { label: "Office", icon: BuildingsIcon },
  garage: { label: "Garage", icon: CarIcon },
  site: { label: "Site", icon: MapPinIcon },
  other: { label: "Other", icon: BuildingApartmentIcon },
});
