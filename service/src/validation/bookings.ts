// Argument schemas for service/src/routes/bookings.ts — derived from every
// `args.*` read in the handlers (buildPayload + upsert/delete). The guest name
// is required here; the handler keeps its own errors for the check-in/out
// dates, country and phone.
import {
  dateString,
  idArg,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  shortText,
  z,
} from "./common";
import type { RpcTable } from "../routes/types";
import { BOOKING_PLATFORMS } from "../../../src/shared/vocabularies";

const upsertBooking = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    platform: z.enum(BOOKING_PLATFORMS.values).optional().nullable(),
    platformBookingId: shortText.optional().nullable(),
    platformConfirmationCode: shortText.optional().nullable(),
    propertyName: shortText.optional().nullable(),
    guestName: z.string().trim().min(1, "Guest name is required").max(300),
    guestEmail: z.string().max(320).optional().nullable(),
    guestPhone: z.string().max(64).optional().nullable(),
    guestCountry: shortText.optional().nullable(),
    guestTaxId: z.string().max(64).optional().nullable(),
    // Presence required (handler 400s without them); emptiness/format stays a
    // handler-level domain error.
    checkInDate: dateString,
    checkOutDate: dateString,
    bookingDate: dateString.optional().nullable(),
    numNights: quantity.optional().nullable(),
    numGuests: quantity.optional().nullable(),
    totalPrice: money.optional().nullable(),
    currency: z.string().max(16).optional().nullable(),
    netAmount: money.optional().nullable(),
    // The per-stay tourist or city tax: one amount per booking.
    touristTax: money.optional().nullable(),
    guestServiceFee: money.optional().nullable(),
    hostServiceFee: money.optional().nullable(),
    grossRevenue: money.optional().nullable(),
    bookingStatus: shortText.optional().nullable(),
  })
  .passthrough();

export const bookingsSchemas = {
  "bookings.listBookings": noArgs,
  "bookings.getBooking": z.object({ id: optionalIdArg }).passthrough(),
  "bookings.upsertBooking": upsertBooking,
  "bookings.deleteBooking": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
