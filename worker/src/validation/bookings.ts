// Argument schemas for worker/src/routes/bookings.ts — derived from every
// `args.*` read in the handlers (buildPayload + upsert/status/delete). Types
// and bounds only; the handler keeps its own required-field/normalization
// errors (guest name, check-in/out dates, country, phone).
import {
  dateString,
  epochMs,
  idArg,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  shortText,
  z,
} from "./common";

const upsertBooking = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    platform: shortText.optional().nullable(),
    platformBookingId: shortText.optional().nullable(),
    platformConfirmationCode: shortText.optional().nullable(),
    propertyName: shortText.optional().nullable(),
    guestName: z.string().min(1).max(300),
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
    environmentTax: money.optional().nullable(),
    guestServiceFee: money.optional().nullable(),
    hostServiceFee: money.optional().nullable(),
    grossRevenue: money.optional().nullable(),
    bookingStatus: shortText.optional().nullable(),
    syncedAt: epochMs.optional().nullable(),
  })
  .passthrough();

export const bookingsSchemas: Record<string, z.ZodTypeAny> = {
  "bookings.listBookings": noArgs,
  "bookings.getBooking": z.object({ id: optionalIdArg }).passthrough(),
  "bookings.upsertBooking": upsertBooking,
  "bookings.setMyDataStatus": z
    .object({
      ...mutationBase,
      bookingId: idArg,
      submitted: z.boolean().optional(),
      // Handler branches on === "income"; anything else means the tax flag.
      submissionType: shortText.optional(),
    })
    .passthrough(),
  "bookings.deleteBooking": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
};
