import {
  RotateCcw,
  BuildingApartment,
  CalendarCheck,
  CalendarGlyph,
  Car,
  CashRegister,
  ChartBar,
  IdCard,
  Tag,
  Handshake,
  Invoice,
  MapPin,
  ShoppingCart,
  Truck,
  Users,
  Warehouse,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";
import { SECTION_IDENTITY_ICONS } from "@/lib/section-icons";
import type { OperationModuleId } from "@/lib/operation-modules";

const OPERATION_MODULE_ICONS = {
  accommodation: BuildingApartment,
  inventory: Warehouse,
  "products-services": SECTION_IDENTITY_ICONS.productsServices,
  customers: Users,
  personnel: IdCard,
  locations: MapPin,
  sales: ShoppingCart,
  quotes: Tag,
  crm: Handshake,
  invoicing: Invoice,
  "suppliers-orders": Truck,
  "register-closure": CashRegister,
  vehicles: Car,
  appointments: CalendarCheck,
  calendar: CalendarGlyph,
  reports: ChartBar,
  history: RotateCcw,
} satisfies Record<OperationModuleId, LucideIcon>;

export { OPERATION_MODULE_ICONS };
