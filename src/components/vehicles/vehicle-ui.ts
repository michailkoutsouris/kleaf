// Shared formatting helpers and translated label maps for the Vehicles
// operation page. Kept tiny and pure so tables/dialogs/detail pages can
// reuse the same labels without duplicating switch statements.

import { formatDate } from "@/lib/formats";
import { defineVocabulary } from "@/lib/vocabulary";
import { formatMoney } from "@/shared/currency";
import type {
  RentalAgreementStatus,
  RentalPaymentStatus,
  RepairOrderStatus,
  ServiceAppointmentType,
  VehicleAcquisitionSource,
  VehicleFuelType,
  VehicleOwnership,
  VehicleSalesListingStatus,
  VehicleTransmission,
} from "@/lib/vehicles-storage";

export const VEHICLE_OWNERSHIP = defineVocabulary<VehicleOwnership>({
  customer: { label: "Customer-owned" },
  dealer_stock: { label: "Dealer Stock" },
  rental_fleet: { label: "Rental Fleet" },
});

export const VEHICLE_FUEL = defineVocabulary<VehicleFuelType>({
  petrol: { label: "Petrol" },
  diesel: { label: "Diesel" },
  hybrid: { label: "Hybrid" },
  electric: { label: "Electric" },
  lpg: { label: "LPG" },
  cng: { label: "CNG" },
  other: { label: "Other" },
});

export const VEHICLE_TRANSMISSION = defineVocabulary<VehicleTransmission>({
  manual: { label: "Manual" },
  automatic: { label: "Automatic" },
  cvt: { label: "CVT" },
  dct: { label: "DCT" },
  other: { label: "Other" },
});

// Status tones (DESIGN.md): the accent marks the one status that is live work,
// green a finished step, amber one that waits on something, red one that stopped.
export const REPAIR_ORDER_STATUS = defineVocabulary<RepairOrderStatus>({
  draft: { label: "Draft", tone: "neutral" },
  estimate: { label: "Estimate", tone: "neutral" },
  approved: { label: "Approved", tone: "neutral" },
  in_progress: { label: "In Progress", tone: "info" },
  awaiting_parts: { label: "Awaiting Parts", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  invoiced: { label: "Invoiced", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
});

export const APPOINTMENT_TYPE = defineVocabulary<ServiceAppointmentType>({
  service: { label: "Service" },
  diagnosis: { label: "Diagnosis" },
  mot: { label: "MOT / KTEO" },
  tire_swap: { label: "Tire Swap" },
  bodywork: { label: "Bodywork" },
  other: { label: "Other" },
});

export const LISTING_STATUS = defineVocabulary<VehicleSalesListingStatus>({
  draft: { label: "Draft", tone: "neutral" },
  available: { label: "Available", tone: "info" },
  reserved: { label: "Reserved", tone: "warning" },
  sold: { label: "Sold", tone: "success" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
});

export const ACQUISITION_SOURCE = defineVocabulary<VehicleAcquisitionSource>({
  trade_in: { label: "Trade-in" },
  auction: { label: "Auction" },
  private: { label: "Private" },
  dealer: { label: "Dealer" },
  other: { label: "Other" },
});

export const RENTAL_STATUS = defineVocabulary<RentalAgreementStatus>({
  reserved: { label: "Reserved", tone: "neutral" },
  active: { label: "Active", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  overdue: { label: "Overdue", tone: "warning" },
});

export const RENTAL_PAYMENT_STATUS = defineVocabulary<RentalPaymentStatus>({
  unpaid: { label: "Unpaid" },
  deposit_paid: { label: "Deposit Paid" },
  paid: { label: "Paid" },
  refunded: { label: "Refunded" },
});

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
