// Accommodation bookings (BKG-) on the business file (ADR-0002): the guest, the
// stay and its amounts, including one per-stay tourist or city tax, plus the
// accommodation page's read.
import type { RpcParsedArgs } from "../validation";
import { isNull } from "drizzle-orm";

import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { DEFAULT_BOOKING_PLATFORM } from "../../../src/shared/vocabularies";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import { findForUpsert, findLive, softDelete, updateVersioned } from "../local/entity-store";
import { runMutation } from "../local/mutations";
import { bookings, type Booking } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { toOptionalPhone, toOptionalString } from "../lib/normalize";

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
const optNum = (v: unknown) => (v === undefined || v === null ? undefined : num(v));
/** A booking as every read and save returns it: the publicId is its id, the amounts and labels never null. */
const bookingResponse = (r: Booking) => ({
  ...r,
  id: r.publicId,
  platform: r.platform ?? DEFAULT_BOOKING_PLATFORM,
  platformBookingId: r.platformBookingId ?? "",
  guestName: r.guestName ?? "",
  guestEmail: r.guestEmail ?? "",
  numNights: r.numNights ?? 0,
  numGuests: r.numGuests ?? 1,
  totalPrice: r.totalPrice ?? 0,
  netAmount: r.netAmount ?? r.totalPrice ?? 0,
  touristTax: r.touristTax ?? 0,
  bookingStatus: r.bookingStatus ?? "confirmed",
});

// Country and phone normalization (src/shared/country.ts and phone.ts).
function toOptionalAlpha3Country(value: unknown, label: string) {
  const next = toOptionalString(value);
  if (!next) return undefined;
  const normalized = normalizeCountryToAlpha3(next);
  if (!normalized) throw new HttpError(400, `${label} is invalid`);
  return normalized;
}

function sortBookings(rows: Booking[]) {
  return rows.sort((l, r) => {
    const ld = l.checkInDate ?? "";
    const rd = r.checkInDate ?? "";
    return ld !== rd ? rd.localeCompare(ld) : Number(r.createdAt) - Number(l.createdAt);
  });
}

function buildPayload(args: RpcParsedArgs<"bookings.upsertBooking">, businessCountry: string) {
  const guestName = args.guestName;
  const checkInDate = toOptionalString(args.checkInDate);
  const checkOutDate = toOptionalString(args.checkOutDate);
  if (!checkInDate || !checkOutDate) throw new HttpError(400, "Check-in and check-out dates are required");
  const guestCountry = toOptionalAlpha3Country(args.guestCountry, "Guest country");
  return {
    platform: args.platform ?? undefined,
    platformBookingId: toOptionalString(args.platformBookingId),
    platformConfirmationCode: toOptionalString(args.platformConfirmationCode),
    propertyName: toOptionalString(args.propertyName),
    guestName,
    guestEmail: toOptionalString(args.guestEmail) ?? "",
    guestPhone: toOptionalPhone(args.guestPhone, { country: toOptionalString(args.guestCountry), businessCountry }),
    guestCountry,
    guestTaxId: toOptionalString(args.guestTaxId),
    checkInDate,
    checkOutDate,
    numNights: num(args.numNights) ?? 0,
    numGuests: num(args.numGuests) ?? 0,
    totalPrice: num(args.totalPrice) ?? 0,
    currency: normalizeCurrencyCode(args.currency),
    netAmount: optNum(args.netAmount),
    touristTax: num(args.touristTax) ?? 0,
    guestServiceFee: optNum(args.guestServiceFee),
    hostServiceFee: optNum(args.hostServiceFee),
    grossRevenue: optNum(args.grossRevenue),
    bookingStatus: toOptionalString(args.bookingStatus),
    bookingDate: toOptionalString(args.bookingDate),
  };
}

export const listBookings = defineHandler("bookings.listBookings", async ({ db }) => {
  const rows = await db.select().from(bookings).where(isNull(bookings.deletedAt));
  return sortBookings(rows).map(bookingResponse);
});

const getBooking = defineHandler("bookings.getBooking", async ({ db, args }) => {
  const row = await findLive(db, bookings, args.id);
  return row ? bookingResponse(row) : null;
});

const upsertBooking = defineHandler("bookings.upsertBooking", async ({ pool, session, args }) => {
  const payload = buildPayload(args, session.businessCountry);
  return runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const existing = await findForUpsert(tx, bookings, args.id, expectedVersion);
    // A booking that names no currency keeps its own, or takes the business currency.
    const currency = payload.currency ?? existing?.currency ?? ((await readSettings(tx)).currency);
    // So does its platform; a new one saved without one is direct, the platform it then reads as.
    const platform = payload.platform ?? existing?.platform ?? DEFAULT_BOOKING_PLATFORM;
    // An edit that does not name its status or booking day keeps them; a new booking is confirmed, booked on check-in day.
    const bookingStatus = payload.bookingStatus ?? existing?.bookingStatus ?? "confirmed";
    const bookingDate = payload.bookingDate ?? existing?.bookingDate ?? payload.checkInDate;
    let after: Booking;
    if (existing) {
      after = await updateVersioned(tx, bookings, existing, expectedVersion, { ...payload, currency, platform, bookingStatus, bookingDate });
    } else {
      const now = Date.now();
      const publicId = safeNormalizePublicId(args.id) ?? allocatePublicId(tx, "bookings");
      [after] = await tx.insert(bookings).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload, currency, platform, bookingStatus, bookingDate }).returning();
    }
    await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "booking", before: existing, after } : { action: "create", entityType: "booking", before: null, after });
    return { result: bookingResponse(after) };
  });
});

const deleteBooking = defineHandler("bookings.deleteBooking", async ({ session, args, pool }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, bookings, { id: args.id, expectedVersion, what: "Booking", entityType: "booking" });
    return { result: { success: true } };
  }),
);

export const bookingHandlers = {
  "bookings.listBookings": listBookings,
  "bookings.getBooking": getBooking,
  "bookings.upsertBooking": upsertBooking,
  "bookings.deleteBooking": deleteBooking,
} satisfies RpcTable<RpcHandler>;
