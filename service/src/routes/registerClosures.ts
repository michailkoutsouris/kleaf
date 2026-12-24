// Daily register closures (RCL-) on the business file: one live closure per
// location per day, reconciled against the day's recorded customer sales.
import { and, eq, isNull } from "drizzle-orm";

import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { closureDateTaken, logEntityActivity } from "../local/activity";
import type { LocalDb } from "../local/database";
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

const amount = (v: unknown, currency: string) => (v == null ? 0 : roundMoney(Number(v), currency));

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
    const amount = sale.amount ?? 0;
    // The register takes cash and card: a bank transfer or another payment never passes through it.
    if (sale.paymentMethod === "cash") e.cashSales += amount;
    else if (sale.paymentMethod === "card") e.cardSales += amount;
    else continue;
    e.totalSales += amount;
    salesByDay.set(key, e);
  }
  const salesOn = (date: string, currency: string | null) =>
    salesByDay.get(dayKey(date, currency)) ?? { totalSales: 0, cashSales: 0, cardSales: 0 };

  const closureDates = new Set(active.map((c) => c.date));
  const saleDates = new Set(
    inCurrency(sales, businessCurrency, businessCurrency).flatMap((sale) => (sale.deletedAt == null && sale.saleDate ? [sale.saleDate] : [])),
  );
  const suggestions = [...saleDates]
    .filter((date) => !closureDates.has(date) && salesByDay.has(dayKey(date, businessCurrency)))
    .map((date) => ({ date, ...salesOn(date, businessCurrency) }))
    .map((s) => ({
      date: s.date,
      cashSales: roundMoney(s.cashSales, businessCurrency),
      cardSales: roundMoney(s.cardSales, businessCurrency),
      totalSales: roundMoney(s.totalSales, businessCurrency),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const items = [...active].sort((a, b) => b.date.localeCompare(a.date)).map((closure) => {
    const closureCurrency = currencyOf(closure, businessCurrency);
    const recorded = salesOn(closure.date, closureCurrency);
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
  const [closures, sales, liveLocations] = await Promise.all([
    db.select().from(registerClosures),
    db.select().from(customerSales),
    db.select({ id: locations.publicId }).from(locations).where(isNull(locations.deletedAt)),
  ]);
  return buildRegisterClosureViews(closures, sales, liveLocations.length, (await readSettings(db)).currency);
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
