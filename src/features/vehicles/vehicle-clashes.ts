import type { Customer } from "@/features/customers/customers-storage";
import { clashList } from "@/lib/double-bookings";
import { formatDate, RECORD_DATE, RECORD_DATE_TIME } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { isCalendarDate } from "@/shared/business-dates";
import { customerDisplayName } from "@/shared/customer-name";
import { isLateRental } from "@/shared/double-bookings";
import type { RentalAgreementRecord, RepairOrderRecord } from "./vehicles-storage";

/** What the rental, repair order and appointment dialogs warn of: the rentals and open repair orders their vehicle's dates run into. "" for none. */
export function vehicleClashText(
  { rentals, orders = [] }: { rentals: RentalAgreementRecord[]; orders?: RepairOrderRecord[] },
  customers: readonly Customer[],
  today: string,
): string {
  // One an agent added may have a day and no time.
  const moment = (value: string) => formatDate(value, isCalendarDate(value) ? RECORD_DATE : RECORD_DATE_TIME);
  const rental = (one: RentalAgreementRecord) => {
    const customer = customers.find(({ id }) => id === one.customerId);
    return `${customer ? customerDisplayName(customer) : one.publicId} (${moment(one.pickupAt)} – ${moment(one.actualReturnAt || one.expectedReturnAt)})`;
  };
  const late = rentals.filter((one) => isLateRental(one, today));
  const rented = rentals.filter((one) => !late.includes(one));
  return [
    rented.length > 0 && t("This vehicle is rented out at that time: {{rentals}}.", { rentals: clashList(rented, rental) }),
    late.length > 0 && t("This vehicle is late and still out on rental: {{rentals}}.", { rentals: clashList(late, rental) }),
    orders.length > 0 &&
      t("This vehicle has an open repair order: {{orders}}.", { orders: clashList(orders, (one) => `${one.publicId} (${formatDate(one.openedAt, RECORD_DATE)})`) }),
  ]
    .filter(Boolean)
    .join(" ");
}
