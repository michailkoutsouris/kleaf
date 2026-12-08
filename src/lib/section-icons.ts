import { BookmarkIcon, CardsThreeIcon, StorefrontIcon } from "@/components/ui/phosphor-icons";

const SECTION_IDENTITY_ICONS = {
  core: BookmarkIcon,
  operations: CardsThreeIcon,
  productsServices: StorefrontIcon,
} as const;

export { SECTION_IDENTITY_ICONS };
