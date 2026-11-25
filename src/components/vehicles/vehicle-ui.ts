// Shared formatting helpers and translated label maps for the Vehicles
// operation page. Kept tiny and pure so tables/dialogs/detail pages can
// reuse the same labels without duplicating switch statements.

import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/shared/currency";
import type {
  RentalAgreementStatus,
  RentalPaymentStatus,
  RepairOrderStatus,
  ServiceAppointmentStatus,
  ServiceAppointmentType,
  VehicleAcquisitionSource,
  VehicleFuelType,
  VehicleOwnership,
  VehicleSalesListingStatus,
  VehicleTransmission,
} from "@/lib/vehicles-storage";
export { APPOINTMENT_STATUS_LABELS } from "@/components/appointments/appointment-ui";

export const VEHICLE_OWNERSHIP_LABELS: Record<VehicleOwnership, string> = {
  customer: "Customer-owned",
  dealer_stock: "Dealer Stock",
  rental_fleet: "Rental Fleet",
};

export const VEHICLE_FUEL_LABELS: Record<VehicleFuelType, string> = {
  petrol: "Petrol",
  diesel: "Diesel",
  hybrid: "Hybrid",
  electric: "Electric",
  lpg: "LPG",
  cng: "CNG",
  other: "Other",
};

export const VEHICLE_TRANSMISSION_LABELS: Record<VehicleTransmission, string> = {
  manual: "Manual",
  automatic: "Automatic",
  cvt: "CVT",
  dct: "DCT",
  other: "Other",
};

export const REPAIR_ORDER_STATUS_LABELS: Record<RepairOrderStatus, string> = {
  draft: "Draft",
  estimate: "Estimate",
  approved: "Approved",
  in_progress: "In Progress",
  awaiting_parts: "Awaiting Parts",
  completed: "Completed",
  invoiced: "Invoiced",
  cancelled: "Cancelled",
};

export const APPOINTMENT_TYPE_LABELS: Record<ServiceAppointmentType, string> = {
  service: "Service",
  diagnosis: "Diagnosis",
  mot: "MOT / KTEO",
  tire_swap: "Tire Swap",
  bodywork: "Bodywork",
  other: "Other",
};

export const LISTING_STATUS_LABELS: Record<VehicleSalesListingStatus, string> = {
  draft: "Draft",
  available: "Available",
  reserved: "Reserved",
  sold: "Sold",
  withdrawn: "Withdrawn",
};

export const ACQUISITION_SOURCE_LABELS: Record<VehicleAcquisitionSource, string> =
  {
    trade_in: "Trade-in",
    auction: "Auction",
    private: "Private",
    dealer: "Dealer",
    other: "Other",
  };

export const RENTAL_STATUS_LABELS: Record<RentalAgreementStatus, string> = {
  reserved: "Reserved",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
  overdue: "Overdue",
};

export const RENTAL_PAYMENT_STATUS_LABELS: Record<RentalPaymentStatus, string> =
  {
    unpaid: "Unpaid",
    deposit_paid: "Deposit Paid",
    paid: "Paid",
    refunded: "Refunded",
  };

export function translateLabel<T extends string>(
  map: Record<T, string>,
  value: T | undefined,
) {
  if (!value) return "";
  return t(map[value] ?? value);
}

/** An amount in the business currency (useOrganizationCurrency). */
export function formatVehicleCurrency(amount: number | undefined | null, currencyCode: string | null) {
  const value = Number(amount ?? 0);
  return formatMoney(Number.isFinite(value) ? value : 0, currencyCode, { minimumFractionDigits: 2 });
}

export function formatVehicleDate(dateValue?: string | null) {
  if (!dateValue) return "";
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return dateValue;
  return formatDate(parsed, {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

export function formatVehicleDateTime(dateValue?: string | null) {
  if (!dateValue) return "";
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return dateValue;
  return formatDate(parsed, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatVehicleHeadline(args: {
  make?: string;
  model?: string;
  year?: number;
}) {
  const parts = [args.year ? String(args.year) : "", args.make, args.model]
    .filter(Boolean)
    .map((part) => part!.trim())
    .filter(Boolean);
  return parts.join(" ");
}
