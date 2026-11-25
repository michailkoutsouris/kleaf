import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { guardDeleteInTransaction } from "../lib/deleteGuard";
import { bookingDocuments, bookings } from "../db/schema";
import { isPhonePrefixOnly, normalizeCountryToAlpha3, normalizePhoneToE164 } from "../lib/geo";
import { businessCurrency } from "../lib/businessCurrency";
import { normalizeCurrencyCode } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources, resolveConditionalWrite } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Booking = typeof bookings.$inferSelect;

const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
const optNum = (v: unknown) => (v === undefined || v === null ? undefined : num(v));
const buildResponse = (r: Booking) => ({ ...r, id: r.publicId });

// Defensive normalization (parity with convex/bookings.ts via worker/lib/geo).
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

const existsBookingPid = (db: Db, orgId: string, c: string) =>
  db.select({ id: bookings.id }).from(bookings)
    .where(and(eq(bookings.organizationId, orgId), eq(bookings.publicId, c))).limit(1).then((r) => r.length > 0);

async function getBookingRow(db: Db, orgId: string, pid: string): Promise<Booking | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(bookings)
    .where(and(eq(bookings.organizationId, orgId), eq(bookings.publicId, norm))).limit(1);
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
    environmentTax: num(args.environmentTax) ?? 0,
    guestServiceFee: optNum(args.guestServiceFee),
    hostServiceFee: optNum(args.hostServiceFee),
    grossRevenue: optNum(args.grossRevenue),
    bookingStatus: opt(args.bookingStatus) ?? "confirmed",
    bookingDate,
    syncedAt: optNum(args.syncedAt) ?? null,
    updatedAt: Date.now(),
  };
}

const listBookings: RpcHandler = async ({ db, session }) => {
  const rows = await db.select().from(bookings).where(eq(bookings.organizationId, session.organizationId));
  return sortBookings(rows.filter((r) => r.deletedAt == null)).map(buildResponse);
};

const getBooking: RpcHandler = async ({ db, session, args }) => {
  const row = await getBookingRow(db, session.organizationId, String(args.id));
  return row && row.deletedAt == null ? buildResponse(row) : null;
};

const upsertBooking: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const payload = buildPayload(args);
  const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "bookings.upsertBooking", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      if (requestedId) await lockMutationResources(tx, [{ table: "bookings", publicId: requestedId }]);
      const existing = requestedId ? await getBookingRow(tx, orgId, requestedId) : null;
      const publicId = existing?.publicId ?? requestedId ?? await allocatePublicId("bookings", (c) => existsBookingPid(tx, orgId, c));
      const now = Date.now();
      // A booking that names no currency keeps its own, or takes the business currency.
      const currency = payload.currency ?? existing?.currency ?? (await businessCurrency(tx, orgId));
      let after: Booking;
      if (existing) {
        const rows = await tx.update(bookings).set({ ...payload, currency, ...(args.syncId ? { syncId: args.syncId } : {}), updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(bookings.version) }).where(and(eq(bookings.organizationId, orgId), eq(bookings.publicId, publicId), eq(bookings.version, expectedVersion ?? existing.version), isNull(bookings.deletedAt))).returning();
        after = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => getBookingRow(tx, orgId, publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, bookingStatus: record.bookingStatus, deletedAt: record.deletedAt }) });
      } else {
        await tx.insert(bookings).values({ organizationId: orgId, publicId, createdAt: now, ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload, currency });
        after = (await getBookingRow(tx, orgId, publicId))!;
      }
      await logEntityActivity({ db: tx, session, args }, existing ? { action: "update", entityType: "booking", before: existing, after } : { action: "create", entityType: "booking", before: null, after });
      const result = buildResponse(after);
      return { result, entityKinds: ["bookings"], touchedSyncIds: [String(after.syncId ?? publicId)] };
    },
  );
};

const setMyDataStatus: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "bookings.setMyDataStatus", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "read-committed", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "bookings", publicId: String(args.bookingId) }]);
      const booking = await getBookingRow(tx, orgId, String(args.bookingId));
      if (!booking || booking.deletedAt != null) throw new HttpError(404, "Booking not found");
      const submitted = Boolean(args.submitted);
      const rows = await tx.update(bookings).set({ ...(args.submissionType === "income" ? { mydataIncomeSubmitted: submitted } : { mydataTaxSubmitted: submitted }), updatedAt: Date.now(), updatedByUserId: userId, version: atomicVersionIncrement(bookings.version) }).where(and(eq(bookings.organizationId, orgId), eq(bookings.publicId, booking.publicId), eq(bookings.version, expectedVersion ?? booking.version), isNull(bookings.deletedAt))).returning();
      const after = await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? booking.version, loadCurrent: () => getBookingRow(tx, orgId, booking.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, mydataIncomeSubmitted: record.mydataIncomeSubmitted, mydataTaxSubmitted: record.mydataTaxSubmitted, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "booking", before: booking, after });
      const result = { success: true };
      return { result, entityKinds: ["bookings"], touchedSyncIds: [String(after.syncId ?? after.publicId)] };
    },
  );
};

const deleteBooking: RpcHandler = async ({ env, session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  return runOrgMutation(
    { pool: pool ?? createPool(env), organizationId: orgId, operationName: "bookings.deleteBooking", clientMutationId: String(args.clientMutationId ?? ""), request: args, expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId, policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } },
    async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{ table: "bookings", publicId: String(args.id) }, { table: "booking_documents", publicId: String(args.id) }]);
      const existing = await getBookingRow(tx, orgId, String(args.id));
      if (!existing) throw new HttpError(404, "Booking not found");
      const result = { success: true };
      if (existing.deletedAt != null) return { result, entityKinds: ["bookings"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
      const now = Date.now();
      await guardDeleteInTransaction(tx, orgId, "booking", existing.publicId, Boolean(args.cascade), { userId }, now);
      await tx.update(bookingDocuments).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(bookingDocuments.version) }).where(and(eq(bookingDocuments.organizationId, orgId), eq(bookingDocuments.bookingId, existing.publicId), isNull(bookingDocuments.deletedAt)));
      const rows = await tx.update(bookings).set({ deletedAt: now, deletedByUserId: userId, updatedAt: now, updatedByUserId: userId, version: atomicVersionIncrement(bookings.version) }).where(and(eq(bookings.organizationId, orgId), eq(bookings.publicId, existing.publicId), eq(bookings.version, expectedVersion ?? existing.version), isNull(bookings.deletedAt))).returning();
      await resolveConditionalWrite({ updated: rows, expectedVersion: expectedVersion ?? existing.version, loadCurrent: () => getBookingRow(tx, orgId, existing.publicId), safeCurrent: (record) => ({ publicId: record.publicId, version: record.version, deletedAt: record.deletedAt }) });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "booking", before: existing, after: null });
      return { result, entityKinds: ["bookings", "bookingDocuments"], touchedSyncIds: [String(existing.syncId ?? existing.publicId)] };
    },
  );
};

export const bookingHandlers: Record<string, RpcHandler> = {
  "bookings.listBookings": listBookings,
  "bookings.getBooking": getBooking,
  "bookings.upsertBooking": upsertBooking,
  "bookings.setMyDataStatus": setMyDataStatus,
  "bookings.deleteBooking": deleteBooking,
};

export const bookingMutations = [
  "bookings.upsertBooking",
  "bookings.setMyDataStatus",
  "bookings.deleteBooking",
];
