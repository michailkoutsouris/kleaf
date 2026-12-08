import { ArrowCounterClockwiseIcon, BuildingApartmentIcon, CalendarCheckIcon, CalendarIcon, CarIcon, CashRegisterIcon, ChartBarIcon, IdentificationCardIcon, TagIcon, HandshakeIcon, InvoiceIcon, MapPinIcon, ShoppingCartIcon, TruckIcon, UsersIcon, WarehouseIcon, type PhosphorIcon } from "@/components/ui/phosphor-icons";
import { SECTION_IDENTITY_ICONS } from "@/lib/section-icons";
import type { OperationModuleId } from "@/lib/operation-modules";

const OPERATION_MODULE_ICONS = {
  accommodation: BuildingApartmentIcon,
  inventory: WarehouseIcon,
  "products-services": SECTION_IDENTITY_ICONS.productsServices,
  customers: UsersIcon,
  personnel: IdentificationCardIcon,
  locations: MapPinIcon,
  sales: ShoppingCartIcon,
  quotes: TagIcon,
  crm: HandshakeIcon,
  invoicing: InvoiceIcon,
  "suppliers-orders": TruckIcon,
  "register-closure": CashRegisterIcon,
  vehicles: CarIcon,
  appointments: CalendarCheckIcon,
  calendar: CalendarIcon,
  reports: ChartBarIcon,
  history: ArrowCounterClockwiseIcon,
} satisfies Record<OperationModuleId, PhosphorIcon>;

export { OPERATION_MODULE_ICONS };
