// Shared formatting helpers and translated label maps for the Vehicles
// operation page. Kept tiny and pure so tables/dialogs/detail pages can
// reuse the same labels without duplicating switch statements.

import type { BadgeProps } from "@/components/ui/badge";
import type { StatusOption } from "@/components/ui/status-select";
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

type Tone = NonNullable<BadgeProps["variant"]>;

// Status tones (DESIGN.md): the accent marks the one status that is live work,
// green a finished step, amber one that waits on something, red one that stopped.
export const REPAIR_ORDER_STATUS_TONES: Record<RepairOrderStatus, Tone> = {
  draft: "outline",
  estimate: "outline",
  approved: "secondary",
  in_progress: "default",
  awaiting_parts: "warning",
  completed: "success",
  invoiced: "secondary",
  cancelled: "destructive",
};

export const APPOINTMENT_STATUS_TONES: Record<ServiceAppointmentStatus, Tone> = {
  scheduled: "outline",
  confirmed: "secondary",
  in_progress: "default",
  completed: "success",
  no_show: "warning",
  cancelled: "destructive",
};

export const LISTING_STATUS_TONES: Record<VehicleSalesListingStatus, Tone> = {
  draft: "outline",
  available: "default",
  reserved: "warning",
  sold: "success",
  withdrawn: "secondary",
};

export const RENTAL_STATUS_TONES: Record<RentalAgreementStatus, Tone> = {
  reserved: "outline",
  active: "default",
  completed: "success",
  cancelled: "destructive",
  overdue: "warning",
};

/** A status's options for a row's `StatusSelect`, in the order the labels list them. */
export function statusOptions<T extends string>(
  labels: Record<T, string>,
  tones: Record<T, Tone>,
  disabled: readonly T[] = [],
): StatusOption<T>[] {
  return (Object.keys(labels) as T[]).map((value) => ({
    value,
    label: t(labels[value]),
    variant: tones[value],
    disabled: disabled.includes(value),
  }));
}

/** Half-hour slots for a pickup or return time. */
export const TIME_SLOT_OPTIONS: string[] = Array.from({ length: 48 }, (_, slot) =>
  `${String(Math.floor(slot / 2)).padStart(2, "0")}:${slot % 2 ? "30" : "00"}`,
);

/** "YYYY-MM-DD" and "HH:mm" as one local date-time; a missing time is 10:00. */
export function combineDateTime(date: string, time: string): string {
  if (!date) return "";
  const safeTime = time && /^\d{2}:\d{2}$/.test(time) ? time : "10:00";
  return `${date}T${safeTime}`;
}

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
