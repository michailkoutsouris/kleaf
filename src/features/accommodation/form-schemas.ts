// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, requiredDate, withEmailShape, optionalCountrySchema, currencyCodeSchema, normalizeOptionalPhoneField } from "@/lib/validation";
import { inOrder } from "@/shared/rpc-schemas/common";

const bookingArgs = argsOf("bookings.upsertBooking");
export const bookingSchema = bookingArgs
  .pick({
    propertyName: true,
    platformBookingId: true,
    platform: true,
    guestName: true,
    guestPhone: true,
    guestTaxId: true,
    numNights: true,
    numGuests: true,
    totalPrice: true,
    touristTax: true,
    guestServiceFee: true,
    hostServiceFee: true,
    grossRevenue: true,
    netAmount: true,
  })
  .extend({
    /** The business country (alpha-2): a phone with no country of its own is read in it. */
    businessCountry: z.string().optional(),
    guestEmail: withEmailShape(bookingArgs.shape.guestEmail),
    guestCountry: optionalCountrySchema,
    checkInDate: requiredDate(bookingArgs.shape.checkInDate, "Check-in date is required"),
    checkOutDate: requiredDate(bookingArgs.shape.checkOutDate, "Check-out date is required"),
    currency: currencyCodeSchema,
  })
  .refine(...inOrder("checkInDate", "checkOutDate", "Check-out date must be after check-in date"))
  .transform((data, ctx) => {
    const guestPhone = normalizeOptionalPhoneField(data.guestPhone, { country: data.guestCountry, businessCountry: data.businessCountry }, ctx, ["guestPhone"]);
    return guestPhone === z.NEVER ? z.NEVER : { ...data, guestPhone };
  });
