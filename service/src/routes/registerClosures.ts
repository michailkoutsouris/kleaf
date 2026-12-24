// Daily register closures (RCL-) on the business file: one live closure per
// location per day, reconciled against the money customers paid that day.
import { and, eq, gt, isNull } from "drizzle-orm";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { closureDateTaken, logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
import { runMutation } from "../local/mutations";
import { customerSales, locations, payments, registerClosures, saleReturns, type Payment, type RegisterClosure as Closure, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { optionalLocation, resolveLocation } from "./locations";
import { readSettings } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { computeClosureWarnings } from "../../../src/shared/register-closure";
import { roundMoney } from "../../../src/shared/rounding";
import { currencyOf } from "../../../src/shared/balances";
import { findByPublicId, findForUpsert, softDelete, updateVersioned } from "../local/entity-store";

const amount = (v: unknown, currency: string) => (v == null ? 0 : roundMoney(Number(v), currency));

/** The closure fields the views read. */
type ClosureLike = Pick<
  Closure,
  "publicId" | "date" | "locationId" | "currency" | "openingCash" | "cashSales" | "cardSales" | "totalSales" | "closingCash" | "notes" | "version" | "deletedAt" | "createdAt" | "updatedAt"
>;
/** A payment of a live sale, with the sale's currency. */
type TakingLike = Pick<Payment, "paidOn" | "amount" | "paymentMethod"> & { currency: string | null };

/**
 * The reconciled closure views and suggestions from raw rows, for the list
 * handler and pageData.getRegisterClosurePageData alike. What a day should
 * hold is what customers paid on it, in cash and by card, whichever day the
 * sale was made, less what was paid back to them on it for returned goods (a
 * day of refunds alone is below zero). Payments carry no location, so expected values are
 * business-wide per day; the warnings are
 * computeClosureWarnings (src/shared/register-closure.ts), the same rules the
 * closure dialog predicts with. A closure counts the day's payments in its own
 * currency; a suggestion (a day with no closure yet) those in the business
 * currency, which a new closure takes.
 */
function buildRegisterClosureViews(
  closures: ClosureLike[],
  takings: TakingLike[],
  locationCount: number,
  businessCurrency: string | null,
) {
  const active = closures.filter((c) => c.deletedAt == null);

  const dayKey = (date: string, currency: string | null) => `${date}|${currency ?? ""}`;
  const takenByDay = new Map<string, { totalSales: number; cashSales: number; cardSales: number }>();
  for (const { paidOn, amount, paymentMethod, currency } of takings) {
    // The register takes cash and card: a bank transfer or another payment never passes through it.
    if (paymentMethod !== "cash" && paymentMethod !== "card") continue;
    const key = dayKey(paidOn, currencyOf({ currency }, businessCurrency));
    const day = takenByDay.get(key) ?? { totalSales: 0, cashSales: 0, cardSales: 0 };
    day[paymentMethod === "cash" ? "cashSales" : "cardSales"] += amount;
    day.totalSales += amount;
    takenByDay.set(key, day);
  }
  const takenOn = (date: string, currency: string | null) =>
    takenByDay.get(dayKey(date, currency)) ?? { totalSales: 0, cashSales: 0, cardSales: 0 };

  const closureDates = new Set(active.map((c) => c.date));
  const suggestions = [...new Set(takings.map(({ paidOn }) => paidOn))]
    .filter((date) => !closureDates.has(date) && takenByDay.has(dayKey(date, businessCurrency)))
    .map((date) => ({ date, ...takenOn(date, businessCurrency) }))
    .map((s) => ({
      date: s.date,
      cashSales: roundMoney(s.cashSales, businessCurrency),
      cardSales: roundMoney(s.cardSales, businessCurrency),
      totalSales: roundMoney(s.totalSales, businessCurrency),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const items = [...active].sort((a, b) => b.date.localeCompare(a.date)).map((closure) => {
    const closureCurrency = currencyOf(closure, businessCurrency);
    const recorded = takenOn(closure.date, closureCurrency);
    const expectedTotalSales = roundMoney(recorded.totalSales, closureCurrency);
    const expectedCashSales = roundMoney(recorded.cashSales, closureCurrency);
    const expectedCardSales = roundMoney(recorded.cardSales, closureCurrency);
    const totalSales = closure.totalSales ?? 0;
    const cashSales = closure.cashSales ?? 0;
    const cardSales = closure.cardSales ?? 0;
    const openingCash = closure.openingCash ?? 0;
    const closingCash = closure.closingCash ?? 0;
    const others = active
      .filter((other) => other.date === closure.date && other !== closure && currencyOf(other, businessCurrency) === closureCurrency)
      .map((other) => ({ totalSales: other.totalSales ?? 0, cardSales: other.cardSales ?? 0 }));
    const warnings = computeClosureWarnings({ openingCash, cashSales, cardSales, totalSales, closingCash }, recorded, others, locationCount, closureCurrency);

    return {
      id: closure.publicId,
      date: closure.date,
      locationId: closure.locationId ?? null,
      currency: closureCurrency,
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

async function closureViews(db: LocalDb) {
  const [closures, received, refunds, liveLocations] = await Promise.all([
    db.select().from(registerClosures),
    db
      .select({ paidOn: payments.paidOn, amount: payments.amount, paymentMethod: payments.paymentMethod, currency: customerSales.currency })
      .from(payments)
      .innerJoin(customerSales, eq(customerSales.publicId, payments.customerSaleId))
      .where(and(isNull(payments.deletedAt), isNull(customerSales.deletedAt))),
    db
      .select({ paidOn: saleReturns.returnDate, amount: saleReturns.refundAmount, paymentMethod: saleReturns.refundMethod, currency: customerSales.currency })
      .from(saleReturns)
      .innerJoin(customerSales, eq(customerSales.publicId, saleReturns.customerSaleId))
      .where(and(isNull(saleReturns.deletedAt), gt(saleReturns.refundAmount, 0))),
    db.select({ id: locations.publicId }).from(locations).where(isNull(locations.deletedAt)),
  ]);
  const takings = [...received, ...refunds.map((refund) => ({ ...refund, amount: -refund.amount }))];
  return buildRegisterClosureViews(closures, takings, liveLocations.length, (await readSettings(db)).currency);
}

export const listRegisterClosures = defineHandler("registerClosures.listRegisterClosures", async ({ db }) => closureViews(db));

const upsertRegisterClosure = defineHandler("registerClosures.upsertRegisterClosure", async ({ pool, session, args }) => {
  const date = args.date;
  if (!date) throw new HttpError(400, "Date is required");
  return await runMutation({ pool, args },
    async ({ tx, expectedVersion }) => {
      const existing = args.id ? await findForUpsert(tx, registerClosures, args.id, expectedVersion) : null;
      const currency = existing?.currency ?? (await readSettings(tx)).currency;
      const payload = {
        date,
        cashSales: amount(args.cashSales, currency),
        cardSales: amount(args.cardSales, currency),
        totalSales: amount(args.totalSales, currency),
        closingCash: amount(args.closingCash, currency),
        notes: toOptionalString(args.notes),
        openingCash: args.openingCash !== undefined ? amount(args.openingCash, currency) : undefined,
      };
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
      const publicId = existing?.publicId ?? (args.id ? normalizePublicId(args.id) : allocatePublicId(tx, "registerClosures"));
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

      return { result: (await closureViews(tx)).items.find((closure) => closure.id === publicId)! };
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
