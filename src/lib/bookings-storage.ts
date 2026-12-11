import { rpcMutation } from "@/lib/rpc-client";
import { normalizeCurrencyCode } from "@/shared/currency";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";

/** A booking as the service returns it (bookings.ts bookingResponse). */
export interface Booking {
  id: string;
  platform: string;
  platformBookingId: string;
  platformConfirmationCode?: string | null;
  propertyName?: string | null;
  guestName: string;
  guestEmail: string;
  guestPhone?: string | null;
  guestCountry?: string | null;
  guestTaxId?: string | null;
  checkInDate: string;
  checkOutDate: string;
  numNights: number;
  numGuests: number;
  totalPrice: number;
  currency?: string | null;
  netAmount: number;
  /** The per-stay tourist or city tax: one amount per booking. */
  touristTax: number;
  guestServiceFee?: number | null;
  hostServiceFee?: number | null;
  grossRevenue?: number | null;
  bookingStatus: string;
  bookingDate: string;
  createdAt: number;
  updatedAt?: number | null;
  version?: number;
}

export const saveBooking = async (booking: Partial<Booking>): Promise<void> => {
  const saved = await rpcMutation<Booking>(api.bookings.upsertBooking, {
    id: booking.id || publicIdWith("BKG"),
    platform: booking.platform || undefined,
    platformBookingId: booking.platformBookingId,
    platformConfirmationCode: booking.platformConfirmationCode,
    propertyName: booking.propertyName,
    guestName: booking.guestName || "",
    guestEmail: booking.guestEmail || "",
    guestPhone: booking.guestPhone || undefined,
    guestCountry: booking.guestCountry || undefined,
    guestTaxId: booking.guestTaxId,
    checkInDate: booking.checkInDate || "",
    checkOutDate: booking.checkOutDate || "",
    numNights: Number(booking.numNights || 0),
    numGuests: Number(booking.numGuests || 1),
    totalPrice: Number(booking.totalPrice || 0),
    currency: normalizeCurrencyCode(booking.currency),
    netAmount: booking.netAmount != null ? Number(booking.netAmount) : Number(booking.totalPrice || 0),
    touristTax: Number(booking.touristTax || 0),
    guestServiceFee: booking.guestServiceFee ?? undefined,
    hostServiceFee: booking.hostServiceFee ?? undefined,
    grossRevenue: booking.grossRevenue ?? undefined,
    bookingStatus: booking.bookingStatus || "confirmed",
    bookingDate: booking.bookingDate,
    // An edit saves on the version it was opened at: a newer save from another window refuses it.
    expectedVersion: booking.id ? booking.version : undefined,
  });
};

/** Saves an edit of `booking` (the row the window holds) on the version it was opened at. */
export const updateBooking = (booking: Booking, edit: Partial<Booking>): Promise<void> =>
  saveBooking({ ...edit, id: booking.id, version: booking.version });

export const deleteBooking = async (id: string): Promise<void> => {
  await rpcMutation(api.bookings.deleteBooking, {
    id,
  });
};
