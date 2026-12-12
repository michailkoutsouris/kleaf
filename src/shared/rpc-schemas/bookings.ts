// The guest name is required here; the handler keeps its own errors for the
// check-in/out dates, country and phone.
import { amount, calendarDate, deleteArgs, emailArg, inOrder, mutationBase, noArgs, optionalIdArg, phoneArg, shortText, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { BOOKING_PLATFORMS } from "../vocabularies";
import { BOOKING_MAX, COUNTRY_MAX, CURRENCY_MAX, TAX_IDENTITY_MAX } from "../field-limits";

const upsertBooking = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    platform: z.enum(BOOKING_PLATFORMS.values).optional().nullable(),
    platformBookingId: z.string().trim().max(BOOKING_MAX.platformBookingId).optional().nullable(),
    platformConfirmationCode: shortText.optional().nullable(),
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
    numNights: z.number().int().min(1).max(3650).optional().nullable(),
    numGuests: z.number().int().min(1).max(100).optional().nullable(),
    totalPrice: amount.optional().nullable(),
    currency: z.string().trim().max(CURRENCY_MAX).optional().nullable(),
    netAmount: amount.optional().nullable(),
    // The per-stay tourist or city tax: one amount per booking.
    touristTax: amount.optional().nullable(),
    guestServiceFee: amount.optional().nullable(),
    hostServiceFee: amount.optional().nullable(),
    grossRevenue: amount.optional().nullable(),
    bookingStatus: shortText.optional().nullable(),
  })
  .passthrough()
  .refine(...inOrder("checkInDate", "checkOutDate", "Check-out date must be after check-in date"));

export const bookingsSchemas = {
  "bookings.listBookings": noArgs,
  "bookings.getBooking": z.object({ id: optionalIdArg }).passthrough(),
  "bookings.upsertBooking": upsertBooking,
  "bookings.deleteBooking": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
