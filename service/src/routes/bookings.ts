// Accommodation bookings (BKG-) on the business file (ADR-0002): the guest, the
// stay and its amounts, including one per-stay tourist or city tax, plus the
// accommodation page's read.
import { and, eq, isNull } from "drizzle-orm";

import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { isPhonePrefixOnly, normalizePhoneToE164 } from "../../../src/shared/phone";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { atomicVersionIncrement, runMutation } from "../local/mutations";
import { bookings, type Booking } from "../local/schema";
import { HttpError } from "../session";
import { readBusinessCurrency } from "./settings";
import type { LocalRpcHandler as RpcHandler } from "./types";

const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
const optNum = (v: unknown) => (v === undefined || v === null ? undefined : num(v));
/** A booking as every read and save returns it: the publicId is its id, the amounts and labels never null. */
const bookingResponse = (r: Booking) => ({
  ...r,
  id: r.publicId,
  platform: r.platform ?? "",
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
  const next = opt(value);
  if (!next) return undefined;
  const normalized = normalizeCountryToAlpha3(next);
  if (!normalized) throw new HttpError(400, `${label} is invalid`);
  return normalized;
}
function toOptionalE164Phone(value: unknown, ctx: { country?: string }, label: string) {
  const next = opt(value);
  if (!next || isPhonePrefixOnly(next, ctx)) return undefined;
  const normalized = normalizePhoneToE164(next, ctx);
  if (!normalized) throw new HttpError(400, `${label} is invalid`);
  return normalized;
}

async function getBookingRow(db: Db, pid: string): Promise<Booking | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(bookings)
    .where(and(eq(bookings.publicId, norm))).limit(1);
  return rows[0] ?? null;
}

function sortBookings(rows: Booking[]) {
  return rows.sort((l, r) => {
    const ld = l.checkInDate ?? "";
    const rd = r.checkInDate ?? "";
    return ld !== rd ? rd.localeCompare(ld) : Number(r.createdAt) - Number(l.createdAt);
  });
}

function buildPayload(args: Record<string, unknown>) {
  const guestName = opt(args.guestName);
  if (!guestName) throw new HttpError(400, "Guest name is required");
  const checkInDate = opt(args.checkInDate);
  const checkOutDate = opt(args.checkOutDate);
  if (!checkInDate || !checkOutDate) throw new HttpError(400, "Check-in and check-out dates are required");
  const bookingDate = opt(args.bookingDate) ?? checkInDate;
  const guestCountry = toOptionalAlpha3Country(args.guestCountry, "Guest country");
  return {
    platform: opt(args.platform),
    platformBookingId: opt(args.platformBookingId),
    platformConfirmationCode: opt(args.platformConfirmationCode),
    propertyName: opt(args.propertyName),
    guestName,
    guestEmail: opt(args.guestEmail) ?? "",
    guestPhone: toOptionalE164Phone(args.guestPhone, { country: opt(args.guestCountry) }, "Guest phone"),
    guestCountry,
    guestTaxId: opt(args.guestTaxId),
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
    bookingStatus: opt(args.bookingStatus) ?? "confirmed",
    bookingDate,
  };
}

const listBookings: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(bookings).where(and(isNull(bookings.deletedAt)));
  return sortBookings(rows).map(bookingResponse);
};

const getBooking: RpcHandler = async ({ db, session, args }) => {
  const row = await getBookingRow(db, String(args.id));
  return row && row.deletedAt == null ? bookingResponse(row) : null;
};

const getAccommodationPageData: RpcHandler = async (ctx) => {
  const rows = (await listBookings(ctx)) as ReturnType<typeof bookingResponse>[];
  return {
    bookings: rows,
    metrics: {
      totalBookings: rows.length,
      confirmedBookings: rows.filter((b) => b.bookingStatus === "confirmed").length,
    },
  };
};

const upsertBooking: RpcHandler = async ({ pool, session, args }) => {
  const payload = buildPayload(args);
  const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
  return runMutation(
    { pool, operationName: "bookings.upsertBooking", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const existing = requestedId ? await getBookingRow(tx, requestedId) : null;
      const publicId = existing?.publicId ?? requestedId ?? await allocatePublicId("bookings", async (c) => (await getBookingRow(tx, c)) !== null);
      const now = Date.now();
      // A booking that names no currency keeps its own, or takes the business currency.
      const currency = payload.currency ?? existing?.currency ?? (await readBusinessCurrency(tx));
      let after: Booking;
      if (existing) {
        const rows = await tx.update(bookings).set({ ...payload, currency, updatedAt: now, version: atomicVersionIncrement(bookings.version) }).where(and(eq(bookings.publicId, publicId), eq(bookings.version, expectedVersion ?? existing.version), isNull(bookings.deletedAt))).returning();
        after = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => getBookingRow(tx, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, bookingStatus: record.bookingStatus, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(bookings).values({ publicId, createdAt: now, ...buildCreateSyncFields({ now }), ...payload, currency });
        after = (await getBookingRow(tx, publicId))!;
      }
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "booking", before: existing, after } : { action: "create", entityType: "booking", before: null, after });
      return { result: bookingResponse(after)};
    },
  );
};

const deleteBooking: RpcHandler = async ({ session, args, pool }) => {
  return runMutation(
    { pool, operationName: "bookings.deleteBooking", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, versionPolicy: "optional" },
    async ({ tx, expectedVersion }) => {
      const existing = await getBookingRow(tx, String(args.id));
      if (!existing) throw new HttpError(404, "Booking not found");
      const result = { success: true };
      if (existing.deletedAt != null) return { result};
      const now = Date.now();
      const rows = await tx.update(bookings).set({ deletedAt: now, updatedAt: now, version: atomicVersionIncrement(bookings.version) }).where(and(eq(bookings.publicId, existing.publicId), eq(bookings.version, expectedVersion ?? existing.version), isNull(bookings.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => getBookingRow(tx, existing.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "booking", before: existing, after: null });
      return { result};
    },
  );
};

export const bookingHandlers: Record<string, RpcHandler> = {
  "bookings.listBookings": listBookings,
  "bookings.getBooking": getBooking,
  "bookings.upsertBooking": upsertBooking,
  "bookings.deleteBooking": deleteBooking,
  "pageData.getAccommodationPageData": getAccommodationPageData,
};

export const bookingMutations = [
  "bookings.upsertBooking",
  "bookings.deleteBooking",
];
