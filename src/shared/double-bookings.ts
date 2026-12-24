// What a record's dates run into: two rentals of one vehicle, a vehicle in for repair, two stays in one place, two
// shifts of one person, two appointments at once. It is only ever told, never refused: the window warns in its
// dialogs and the connector in an agent's notes, each in its own words, so these answer with the records.
import { addDays, daysBetween, MINUTE_MS } from "./business-dates";
import { clashes, DAY_MINUTES, toMin } from "./schedule";
import { searchKey } from "./search";
import {
  FREEING_APPOINTMENT_STATUSES,
  FREEING_BOOKING_STATUSES,
  FREEING_RENTAL_STATUSES,
  ON_RENT_STATUSES,
  OPEN_REPAIR_ORDER_STATUSES,
  type AppointmentStatus,
  type BookingStatus,
  type RentalStatus,
  type RepairOrderStatus,
} from "./vocabularies";

/** From one date or moment to another. */
interface Span {
  from: string;
  to: string;
}

/**
 * Whether two spans share any time. One may start as the other ends: to the minute where both say one, else on the
 * same day. A span that ends on the day it starts takes that day, and one with a date still to be picked takes none.
 */
function overlap(a: Span, b: Span): boolean {
  const startsBeforeEnd = (one: Span, other: Span) => {
    if (one.from.includes("T") && other.to.includes("T")) return one.from.slice(0, 16) < other.to.slice(0, 16);
    const [start, first, last] = [one.from.slice(0, 10), other.from.slice(0, 10), other.to.slice(0, 10)];
    return first < last ? start < last : start <= last;
  };
  return Boolean(a.from && a.to && b.from && b.to) && startsBeforeEnd(a, b) && startsBeforeEnd(b, a);
}

interface Rental {
  publicId?: string;
  vehicleId: string;
  agreementStatus: RentalStatus;
  pickupAt: string;
  expectedReturnAt: string;
  actualReturnAt?: string | null;
}

const isOut = (rental: Rental) => !rental.actualReturnAt && ON_RENT_STATUSES.includes(rental.agreementStatus);

/** Whether a rental's vehicle is still out past the day it was due back. */
export const isLateRental = (rental: Rental, today: string): boolean =>
  isOut(rental) && rental.expectedReturnAt !== "" && rental.expectedReturnAt.slice(0, 10) < today;

/** Later than any date: the end of what has no known end. */
const NO_END = "9999-12-31";

/** The time a rental has its vehicle: to its return, through the end of today for one that is late, and with no known end for one that is out with no return day (an agent may save one). */
const rentedFor = (rental: Rental, today: string): Span => ({
  from: rental.pickupAt,
  to: isLateRental(rental, today) ? addDays(today, 1) : rental.actualReturnAt || rental.expectedReturnAt || (isOut(rental) ? NO_END : ""),
});

const rentalsIn = <R extends Rental>(span: Span, vehicleId: string | null, rentals: readonly R[], today: string): R[] =>
  rentals.filter(
    (one) => one.vehicleId === vehicleId && !FREEING_RENTAL_STATUSES.includes(one.agreementStatus) && overlap(rentedFor(one, today), span),
  );

interface RepairOrder {
  publicId?: string;
  vehicleId: string;
  status: RepairOrderStatus;
  openedAt: string | null;
}

/** The open repair orders of a vehicle. */
const openOrders = <O extends RepairOrder>(vehicleId: string, orders: readonly O[]): O[] =>
  orders.filter((one) => one.vehicleId === vehicleId && OPEN_REPAIR_ORDER_STATUSES.includes(one.status));

/** The other rentals of a rental's vehicle on its dates, and the open repair orders that hold the vehicle by then: from the day they were opened, with no known end. */
export function rentalClashes<R extends Rental, O extends RepairOrder>(
  rental: Rental,
  { rentals, orders }: { rentals: readonly R[]; orders: readonly O[] },
  today: string,
): { rentals: R[]; orders: O[] } {
  if (FREEING_RENTAL_STATUSES.includes(rental.agreementStatus)) return { rentals: [], orders: [] };
  const span = rentedFor(rental, today);
  return {
    rentals: rentalsIn(span, rental.vehicleId, rentals, today).filter((one) => one.publicId !== rental.publicId),
    orders: openOrders(rental.vehicleId, orders).filter((one) => overlap({ from: one.openedAt ?? "", to: NO_END }, span)),
  };
}

/** The rentals an open repair order's vehicle is out on the day the order was opened, and its other open orders. */
export function repairOrderClashes<R extends Rental, O extends RepairOrder>(
  order: RepairOrder,
  { rentals, orders }: { rentals: readonly R[]; orders: readonly O[] },
  today: string,
): { rentals: R[]; orders: O[] } {
  if (!OPEN_REPAIR_ORDER_STATUSES.includes(order.status)) return { rentals: [], orders: [] };
  const opened = order.openedAt ?? "";
  return {
    rentals: rentalsIn({ from: opened, to: opened }, order.vehicleId, rentals, today),
    orders: openOrders(order.vehicleId, orders).filter((one) => one.publicId !== order.publicId),
  };
}

interface Appointment {
  publicId?: string;
  status: AppointmentStatus;
  vehicleId: string | null;
  /** The bay, room or resource, as typed. */
  bayLabel: string | null;
  locationId?: string | null;
  scheduledStart: string;
  scheduledEnd: string | null;
  durationMinutes: number | null;
}

/** The other appointments at an appointment's time for its vehicle, or in its bay at its location, and the rentals its vehicle is out on then. */
export function appointmentClashes<A extends Appointment, R extends Rental>(
  appointment: Appointment,
  { appointments, rentals }: { appointments: readonly A[]; rentals: readonly R[] },
  today: string,
): { vehicle: A[]; bay: A[]; rentals: R[] } {
  if (FREEING_APPOINTMENT_STATUSES.includes(appointment.status)) return { vehicle: [], bay: [], rentals: [] };
  // Clock times read as if in UTC: they are only compared with one another.
  const ms = (moment: string) => Date.parse(`${moment.slice(0, 16)}Z`);
  const time = (one: Appointment) => {
    const start = ms(one.scheduledStart);
    return { start, end: one.scheduledEnd ? ms(one.scheduledEnd) : start + (one.durationMinutes ?? 0) * MINUTE_MS, status: one.status };
  };
  const { start, end } = time(appointment);
  const then = appointments.filter((one) => one.publicId !== appointment.publicId && clashes(start, end, time(one)));
  const { vehicleId, locationId, scheduledStart } = appointment;
  const bay = searchKey(appointment.bayLabel ?? "");
  return {
    vehicle: then.filter((one) => vehicleId && one.vehicleId === vehicleId),
    bay: then.filter((one) => bay && searchKey(one.bayLabel ?? "") === bay && one.locationId === locationId),
    // An unreadable or half-picked start has no end either, and clashes with nothing.
    rentals: Number.isNaN(end) ? [] : rentalsIn({ from: scheduledStart, to: new Date(end).toISOString().slice(0, 16) }, vehicleId, rentals, today),
  };
}

interface Stay {
  id?: string;
  bookingStatus: BookingStatus;
  propertyName: string | null;
  checkInDate: string | null;
  checkOutDate: string | null;
}

/** The other stays on a stay's nights in the same place: two with no place named are in the same one. */
export function stayClashes<S extends Stay>(stay: Stay, stays: readonly S[]): S[] {
  if (FREEING_BOOKING_STATUSES.includes(stay.bookingStatus)) return [];
  const nights = (one: Stay): Span => ({ from: one.checkInDate ?? "", to: one.checkOutDate ?? "" });
  const place = searchKey(stay.propertyName ?? "");
  return stays.filter(
    (one) =>
      one.id !== stay.id &&
      !FREEING_BOOKING_STATUSES.includes(one.bookingStatus) &&
      overlap(nights(one), nights(stay)) &&
      searchKey(one.propertyName ?? "") === place,
  );
}

interface Shift {
  id?: string;
  personnelId: string;
  date: string;
  startTime: string;
  endTime: string;
}

/** The other shifts of a shift's person at its time. */
export function shiftClashes<S extends Shift>(shift: Shift, shifts: readonly S[]): S[] {
  // Minutes from the start of the shift's own day; one that ends past midnight runs into the next.
  const time = (one: Shift) => {
    const start = daysBetween(shift.date, one.date) * DAY_MINUTES + toMin(one.startTime);
    const length = toMin(one.endTime) - toMin(one.startTime);
    return { start, end: start + (length > 0 ? length : length + DAY_MINUTES) };
  };
  const { start, end } = time(shift);
  return shifts.filter((one) => one.id !== shift.id && one.personnelId === shift.personnelId && clashes(start, end, time(one)));
}
