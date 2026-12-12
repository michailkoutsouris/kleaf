// The guest name is required here; the handler keeps its own errors for the
// check-in/out dates, country and phone.
import { amount, calendarDate, deleteArgs, emailArg, inOrder, mutationBase, noArgs, optionalIdArg, phoneArg, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { BOOKING_PLATFORMS, BOOKING_STATUSES } from "../vocabularies";
import { BOOKING_MAX, COUNTRY_MAX, CURRENCY_MAX, TAX_IDENTITY_MAX } from "../field-limits";

/** The form applies the same order check, so both refuse the same records with the same words. */
export const checkOutAfterCheckIn = inOrder("checkInDate", "checkOutDate", "Check-out date must be after check-in date");

const upsertBooking = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    platform: z.enum(BOOKING_PLATFORMS.values).optional().nullable(),
    platformBookingId: z.string().trim().max(BOOKING_MAX.platformBookingId).optional().nullable(),
    propertyName: z.string().trim().max(BOOKING_MAX.propertyName).optional().nullable(),
    guestName: z.string().trim().min(1, "Guest name is required").max(BOOKING_MAX.guestName),
    guestEmail: emailArg,
    guestPhone: phoneArg,
    guestCountry: z.string().trim().max(COUNTRY_MAX).optional().nullable(),
    guestTaxId: z.string().trim().max(TAX_IDENTITY_MAX.taxId).optional().nullable(),
    // Presence required (handler 400s without them); emptiness/format stays a
    // handler-level domain error.
    checkInDate: calendarDate,
    checkOutDate: calendarDate,
    bookingDate: calendarDate.optional().nullable(),
    // The nights follow from the dates (stayNights). Left out, the guests are one.
    numGuests: z.number().int().min(1).max(100).optional().nullable(),
    totalPrice: amount.optional().nullable(),
    currency: z.string().trim().max(CURRENCY_MAX).optional().nullable(),
    netAmount: amount.optional().nullable(),
    // The per-stay tourist or city tax: one amount per booking.
    touristTax: amount.optional().nullable(),
    guestServiceFee: amount.optional().nullable(),
    hostServiceFee: amount.optional().nullable(),
    grossRevenue: amount.optional().nullable(),
    bookingStatus: z.enum(BOOKING_STATUSES.values).optional().nullable(),
  })
  .refine(...checkOutAfterCheckIn);

export const bookingsSchemas = {
  "bookings.listBookings": noArgs,
  "bookings.getBooking": z.object({ id: optionalIdArg }),
  "bookings.upsertBooking": upsertBooking,
  "bookings.deleteBooking": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
