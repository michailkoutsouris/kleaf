// Daily register closures (RCL-) on the business file: one live closure per
// location per day, reconciled against the day's recorded customer sales.
import { and, eq, isNull } from "drizzle-orm";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { closureDateTaken, logEntityActivity } from "../local/activity";
import { runMutation } from "../local/mutations";
import { customerSales, locations, registerClosures, type RegisterClosure as Closure, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { optionalLocation, resolveLocation } from "./locations";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { computeClosureWarnings } from "../../../src/shared/register-closure";
import { roundMoney } from "../../../src/shared/rounding";
import { currencyOf, inCurrency } from "../../../src/shared/balances";
import type { PaymentMethod } from "../../../src/shared/vocabularies";
import { findByPublicId, findForUpsert, softDelete, updateVersioned } from "../local/entity-store";

// The money columns round to the cent on save; a missing amount is 0.
const amount = (v: unknown) => (v == null ? 0 : Number(v));

/** The closure fields the views read. */
type ClosureLike = Pick<
  Closure,
  "publicId" | "date" | "locationId" | "currency" | "openingCash" | "cashSales" | "cardSales" | "totalSales" | "closingCash" | "notes" | "version" | "deletedAt" | "createdAt" | "updatedAt"
>;
type SaleLike = {
  deletedAt?: number | null;
  saleDate?: string | null;
  amount?: number | null;
  currency?: string | null;
  paymentMethod: PaymentMethod;
};

/**
 * The reconciled closure views and suggestions from raw rows, for the list
 * handler and pageData.getRegisterClosurePageData alike. Sales carry no
 * location, so expected values are business-wide per day; the warnings are
 * computeClosureWarnings (src/shared/register-closure.ts), the same rules the
 * closure dialog predicts with. A closure counts the day's sales in its own
 * currency; a suggestion (a day with no closure yet) those in the business
 * currency, which a new closure takes.
 */
function buildRegisterClosureViews(
  closures: ClosureLike[],
  sales: SaleLike[],
  locationCount: number,
  businessCurrency: string | null,
) {
  const active = closures.filter((c) => c.deletedAt == null);

  const dayKey = (date: string, currency: string | null) => `${date}|${currency ?? ""}`;
  const salesByDay = new Map<string, { totalSales: number; cashSales: number; cardSales: number }>();
  for (const sale of sales) {
    if (sale.deletedAt != null) continue;
    const date = sale.saleDate ?? "";
    if (!date) continue;
    const key = dayKey(date, currencyOf(sale, businessCurrency));
    const e = salesByDay.get(key) ?? { totalSales: 0, cashSales: 0, cardSales: 0 };
    const amount = Number(sale.amount ?? 0);
    e.totalSales += amount;
    if (sale.paymentMethod === "cash") e.cashSales += amount;
    else e.cardSales += amount;
    salesByDay.set(key, e);
  }
  const salesOn = (date: string, currency: string | null) =>
    salesByDay.get(dayKey(date, currency)) ?? { totalSales: 0, cashSales: 0, cardSales: 0 };

  const closureDates = new Set(active.map((c) => c.date));
  const saleDates = new Set(
    inCurrency(sales, businessCurrency, businessCurrency).flatMap((sale) => (sale.deletedAt == null && sale.saleDate ? [sale.saleDate] : [])),
  );
  const suggestions = [...saleDates]
    .filter((date) => !closureDates.has(date))
    .map((date) => ({ date, ...salesOn(date, businessCurrency) }))
    .map((s) => ({ date: s.date, cashSales: roundMoney(s.cashSales), cardSales: roundMoney(s.cardSales), totalSales: roundMoney(s.totalSales) }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const items = [...active].sort((a, b) => b.date.localeCompare(a.date)).map((closure) => {
    const recorded = salesOn(closure.date, currencyOf(closure, businessCurrency));
    const expectedTotalSales = roundMoney(recorded.totalSales);
    const expectedCashSales = roundMoney(recorded.cashSales);
    const expectedCardSales = roundMoney(expectedTotalSales - expectedCashSales);
    const totalSales = Number(closure.totalSales ?? 0);
    const cashSales = Number(closure.cashSales ?? 0);
    const cardSales = Number(closure.cardSales ?? 0);
    const openingCash = Number(closure.openingCash ?? 0);
    const closingCash = Number(closure.closingCash ?? 0);
    const others = active
      .filter((other) => other.date === closure.date && other !== closure)
      .map((other) => ({ totalSales: Number(other.totalSales ?? 0), cardSales: Number(other.cardSales ?? 0) }));
    const warnings = computeClosureWarnings({ openingCash, cashSales, cardSales, totalSales, closingCash }, recorded, others, locationCount);

    return {
      id: closure.publicId,
      date: closure.date,
      locationId: closure.locationId ?? null,
      currency: currencyOf(closure, businessCurrency),
      openingCash,
      cashSales,
      cardSales,
      totalSales,
      closingCash,
      notes: closure.notes ?? undefined,
      expectedTotalSales,
      expectedCashSales,
      expectedCardSales,
      warnings,
      version: closure.version ?? 1,
      deletedAt: closure.deletedAt,
      createdAt: closure.createdAt,
      updatedAt: closure.updatedAt,
    };
  });

  return { items, suggestions };
}

export const listRegisterClosures = defineHandler("registerClosures.listRegisterClosures", async ({ db }) => {
  const [closures, sales, liveLocations] = await Promise.all([
    db.select().from(registerClosures),
    db.select().from(customerSales),
    db.select({ id: locations.publicId }).from(locations).where(isNull(locations.deletedAt)),
  ]);
  return buildRegisterClosureViews(closures, sales, liveLocations.length, (await readSettings(db)).currency);
});

const upsertRegisterClosure = defineHandler("registerClosures.upsertRegisterClosure", async ({ pool, session, args }) => {
  const date = String(args.date);
  if (!date) throw new HttpError(400, "Date is required");
  const payload = {
    date,
    cashSales: amount(args.cashSales),
    cardSales: amount(args.cardSales),
    totalSales: amount(args.totalSales),
    closingCash: amount(args.closingCash),
    notes: toOptionalString(args.notes),
    openingCash: args.openingCash !== undefined ? amount(args.openingCash) : undefined,
  };
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await findForUpsert(tx, registerClosures, args.id, expectedVersion) : null;
      // One live closure per location per day (each register closes its own
      // Z), so the duplicate check needs the target location first.
      const providedLocationId =
        await optionalLocation(tx, args.locationId);
      const targetLocationId =
        providedLocationId ??
        existing?.locationId ??
        (existing ? null : await resolveLocation(tx, undefined));
      const sameDate = await tx.select().from(registerClosures)
        .where(and(eq(registerClosures.date, date)));
      if (sameDate.some(
        (row) =>
          row.deletedAt == null &&
          (row.locationId ?? null) === (targetLocationId ?? null) &&
          row.publicId !== (existing?.publicId ?? args.id),
      )) {
        throw closureDateTaken();
      }

      const now = Date.now();
      if (existing) {
        await updateVersioned(tx, registerClosures, existing, expectedVersion, {
          ...payload,
          ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
        });
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "update",
            entityType: "register_closure",
            before: existing,
            after: await findByPublicId(tx, registerClosures, existing.publicId),
          },
        );
      } else {
        const publicId = args.id
          ? normalizePublicId(String(args.id))
          : allocatePublicId(tx, "registerClosures");
        const currency = (await readSettings(tx)).currency;
        await tx.insert(registerClosures).values({
          publicId,
          currency,
          locationId: targetLocationId,
          ...createStamp(now),
          ...payload,
        });
        const created = await findByPublicId(tx, registerClosures, publicId);
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "create",
            entityType: "register_closure",
            before: null,
            after: created,
          },
        );
      }

      return {
        result: { success: true },
      };
    },
  );
});

const deleteRegisterClosure = defineHandler("registerClosures.deleteRegisterClosure", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, registerClosures, { id: args.id, expectedVersion, entityType: "register_closure" });
    return { result: { success: true } };
  }));

export const registerClosureHandlers = {
  "registerClosures.listRegisterClosures": listRegisterClosures,
  "registerClosures.upsertRegisterClosure": upsertRegisterClosure,
  "registerClosures.deleteRegisterClosure": deleteRegisterClosure,
} satisfies RpcTable<RpcHandler>;
