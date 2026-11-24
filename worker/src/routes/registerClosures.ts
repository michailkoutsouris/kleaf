import { and, eq } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { requireLocation, resolveRequiredLocation } from "./locations";
import { logEntityActivity } from "../lib/activity";
import { customerSales, registerClosures } from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { toOptionalString } from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Closure = typeof registerClosures.$inferSelect;
const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : Math.round(f * 100) / 100;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);

async function getClosureByPublicId(db: Db, orgId: string, pid: string): Promise<Closure | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(registerClosures)
    .where(and(eq(registerClosures.organizationId, orgId), eq(registerClosures.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getClosureBySyncId(db: Db, orgId: string, syncId?: string): Promise<Closure | null> {
  const next = syncId?.trim();
  if (!next) return null;
  const rows = await db.select().from(registerClosures)
    .where(and(eq(registerClosures.organizationId, orgId), eq(registerClosures.syncId, next))).limit(1);
  return rows[0] ?? null;
}

/**
 * Map a unique-index violation on the per-day closure constraint to the same
 * friendly 409 as the handler's own duplicate check. Covers (a) true races
 * that slip past the advisory lock, and (b) production BEFORE migration 0040
 * lands, where the old org+date unique still rejects a second location's
 * closure — the request degrades to the previous one-per-day behaviour
 * instead of surfacing a 500.
 */
const insertMappingDuplicate = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    // Drizzle wraps the pg DatabaseError ("Failed query: …" with the real
    // code/constraint on error.cause), so walk the cause chain — matching
    // only the top-level error let a 23505 escape as a generic 500.
    const parts: string[] = [];
    for (
      let e = error as { code?: string; constraint?: string; message?: string; cause?: unknown } | undefined;
      e && parts.length < 8;
      e = e.cause as typeof e
    ) {
      parts.push(`${e.code ?? ""} ${e.constraint ?? ""} ${e.message ?? ""}`);
    }
    const text = parts.join(" ");
    if (text.includes("23505") || text.includes("reg_closures_org_date")) {
      throw new HttpError(
        409,
        "A register closure already exists for this date and location",
      );
    }
    throw error;
  }
};

type ClosureWarning = { type: string; declared: number; expected: number; variance: number };
type SaleLike = {
  deletedAt?: number | null;
  saleDate?: string | null;
  amount?: number | null;
  paymentMethod?: string | null;
};

/**
 * Build the reconciled closure views + suggestions from raw rows. Shared by
 * the list handler and pageData.getRegisterClosurePageData so the warning
 * semantics can never fork.
 *
 * Sales carry no location, so expected values are ORG-WIDE per day. With one
 * closure per location per day that means:
 * - a date with a SINGLE closure keeps the original per-closure checks
 *   (declared vs expected totals, drawer vs opening + expected cash);
 * - a date with MULTIPLE closures reconciles the DAY: the aggregate declared
 *   totals are compared against the day's expected sales (the mismatch is
 *   attached to every closure of that date, flagging the whole day), while
 *   each drawer is checked against its own arithmetic (closing vs opening +
 *   its declared cash) — comparing one location's drawer against org-wide
 *   expected cash would flag every register in a multi-store org.
 */
export function buildRegisterClosureViews(
  closures: Closure[],
  sales: SaleLike[],
) {
  const active = closures.filter((c) => c.deletedAt == null);

  const salesByDate = new Map<string, { totalSales: number; cashSales: number; cardSales: number }>();
  for (const sale of sales) {
    if (sale.deletedAt != null) continue;
    const date = sale.saleDate ?? "";
    if (!date) continue;
    const e = salesByDate.get(date) ?? { totalSales: 0, cashSales: 0, cardSales: 0 };
    const amount = Number(sale.amount ?? 0);
    e.totalSales += amount;
    if ((sale.paymentMethod ?? "cash") === "cash") e.cashSales += amount;
    else e.cardSales += amount;
    salesByDate.set(date, e);
  }

  const closureDates = new Set(active.map((c) => c.date));
  const suggestions = [...salesByDate.entries()]
    .filter(([date]) => !closureDates.has(date))
    .map(([date, s]) => ({ date, cashSales: r2(s.cashSales), cardSales: r2(s.cardSales), totalSales: r2(s.totalSales) }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const closuresPerDate = new Map<string, number>();
  const declaredByDate = new Map<string, { totalSales: number; cardSales: number }>();
  for (const c of active) {
    closuresPerDate.set(c.date, (closuresPerDate.get(c.date) ?? 0) + 1);
    const agg = declaredByDate.get(c.date) ?? { totalSales: 0, cardSales: 0 };
    agg.totalSales += Number(c.totalSales ?? 0);
    agg.cardSales += Number(c.cardSales ?? 0);
    declaredByDate.set(c.date, agg);
  }

  const items = [...active].sort((a, b) => b.date.localeCompare(a.date)).map((closure) => {
    const recorded = salesByDate.get(closure.date) ?? { totalSales: 0, cashSales: 0, cardSales: 0 };
    const expectedTotalSales = r2(recorded.totalSales);
    const expectedCashSales = r2(recorded.cashSales);
    const expectedCardSales = r2(expectedTotalSales - expectedCashSales);
    const totalSales = Number(closure.totalSales ?? 0);
    const cashSales = Number(closure.cashSales ?? 0);
    const cardSales = Number(closure.cardSales ?? 0);
    const openingCash = Number(closure.openingCash ?? 0);
    const closingCash = Number(closure.closingCash ?? 0);
    const multi = (closuresPerDate.get(closure.date) ?? 1) > 1;
    const warnings: ClosureWarning[] = [];

    if (multi) {
      const agg = declaredByDate.get(closure.date) ?? { totalSales: 0, cardSales: 0 };
      const aggTotal = r2(agg.totalSales);
      const aggCard = r2(agg.cardSales);
      if (Math.abs(aggTotal - expectedTotalSales) >= 0.01) {
        warnings.push({ type: "sales_total_mismatch", declared: aggTotal, expected: expectedTotalSales, variance: r2(aggTotal - expectedTotalSales) });
      }
      if (Math.abs(aggCard - expectedCardSales) >= 0.01) {
        warnings.push({ type: "card_sales_mismatch", declared: aggCard, expected: expectedCardSales, variance: r2(aggCard - expectedCardSales) });
      }
      // Drawer arithmetic against the register's OWN declared cash.
      const expectedClosingCash = r2(openingCash + cashSales);
      if (Math.abs(closingCash - expectedClosingCash) >= 0.01) {
        warnings.push({ type: "cash_total_mismatch", declared: closingCash, expected: expectedClosingCash, variance: r2(closingCash - expectedClosingCash) });
      }
    } else {
      const expectedClosingCash = r2(openingCash + expectedCashSales);
      if (Math.abs(totalSales - expectedTotalSales) >= 0.01) {
        warnings.push({ type: "sales_total_mismatch", declared: totalSales, expected: expectedTotalSales, variance: r2(totalSales - expectedTotalSales) });
      }
      if (Math.abs(cardSales - expectedCardSales) >= 0.01) {
        warnings.push({ type: "card_sales_mismatch", declared: cardSales, expected: expectedCardSales, variance: r2(cardSales - expectedCardSales) });
      }
      if (Math.abs(closingCash - expectedClosingCash) >= 0.01) {
        warnings.push({ type: "cash_total_mismatch", declared: closingCash, expected: expectedClosingCash, variance: r2(closingCash - expectedClosingCash) });
      }
    }

    return {
      id: closure.publicId,
      date: closure.date,
      locationId: closure.locationId ?? null,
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
      syncId: closure.syncId ?? closure.publicId,
      version: closure.version ?? 1,
      deletedAt: closure.deletedAt,
      createdAt: closure.createdAt,
      updatedAt: closure.updatedAt,
    };
  });

  return { items, suggestions };
}

const listRegisterClosures: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [closures, sales] = await Promise.all([
    db.select().from(registerClosures).where(eq(registerClosures.organizationId, orgId)),
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
  ]);
  return buildRegisterClosureViews(closures, sales);
};

const upsertRegisterClosure: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const date = String(args.date);
  if (!date) throw new HttpError(400, "Date is required");
  const payload = {
    date,
    cashSales: money(args.cashSales),
    cardSales: money(args.cardSales),
    totalSales: money(args.totalSales),
    closingCash: money(args.closingCash),
    notes: toOptionalString(args.notes),
    openingCash: args.openingCash !== undefined ? money(args.openingCash) : undefined,
  };
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "registerClosures.upsertRegisterClosure",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const existingEarly =
          (args.id ? await getClosureByPublicId(tx, orgId, String(args.id)) : null) ??
          (await getClosureBySyncId(tx, orgId, args.syncId));
        // Resolve the target location BEFORE the conflict check: the rule is
        // one live closure per LOCATION per day (each register closes its own
        // Z), so the lock and the duplicate check are both location-scoped.
        const providedLocationId =
          args.locationId != null && String(args.locationId).trim() !== ""
            ? await requireLocation(tx, orgId, args.locationId)
            : undefined;
        const targetLocationId =
          providedLocationId ??
          existingEarly?.locationId ??
          (existingEarly ? null : await resolveRequiredLocation(tx, orgId, undefined));
        await lockMutationResources(tx, [
          {
            table: "register_closure_dates",
            publicId: `${orgId}:${date}:${targetLocationId ?? "none"}`,
          },
          ...(args.id
            ? [{ table: "register_closures", publicId: String(args.id) }]
            : []),
          ...(args.syncId
            ? [{ table: "register_closure_sync", publicId: String(args.syncId) }]
            : []),
        ]);
        const existing = existingEarly;
        const sameDate = await tx.select().from(registerClosures)
          .where(and(eq(registerClosures.organizationId, orgId), eq(registerClosures.date, date)));
        if (sameDate.some(
          (row) =>
            row.deletedAt == null &&
            (row.locationId ?? null) === (targetLocationId ?? null) &&
            row.publicId !== (existing?.publicId ?? args.id),
        )) {
          throw new HttpError(
            409,
            "A register closure already exists for this date and location",
          );
        }

        const now = Date.now();
        let touchedId: string;
        if (existing) {
          const updated = await insertMappingDuplicate(() => tx.update(registerClosures).set({
            ...payload,
            deletedAt: null,
            deletedByUserId: null,
            ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
            syncId: args.syncId ?? existing.syncId ?? existing.publicId,
            version: atomicVersionIncrement(registerClosures.version),
            updatedByUserId: userId,
            updatedAt: now,
          }).where(
            expectedVersion == null
              ? eq(registerClosures.id, existing.id)
              : and(
                  eq(registerClosures.id, existing.id),
                  eq(registerClosures.version, expectedVersion),
                ),
          ).returning());
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => getClosureByPublicId(tx, orgId, existing.publicId),
              safeCurrent: (current) => ({
                id: current.publicId,
                date: current.date,
                version: current.version,
                deletedAt: current.deletedAt,
              }),
            });
          }
          await logEntityActivity(
            { db: tx, session, args },
            {
              action: "update",
              entityType: "register_closure",
              before: existing,
              after: await getClosureByPublicId(tx, orgId, existing.publicId),
            },
          );
          touchedId = String(existing.syncId ?? args.syncId ?? existing.publicId);
        } else {
          const publicId = args.id
            ? normalizePublicId(String(args.id))
            : await allocatePublicId(
                "registerClosures",
                (candidate) => existsPublicId(tx, registerClosures, orgId, candidate),
              );
          await insertMappingDuplicate(() =>
            tx.insert(registerClosures).values({
              organizationId: orgId,
              publicId,
              createdAt: now,
              locationId: targetLocationId,
              ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
              ...payload,
            }),
          );
          const created = await getClosureByPublicId(tx, orgId, publicId);
          await logEntityActivity(
            { db: tx, session, args },
            {
              action: "create",
              entityType: "register_closure",
              before: null,
              after: created,
            },
          );
          touchedId = String(args.syncId ?? publicId);
        }

        return {
          result: { success: true },
          entityKinds: ["registerClosures"],
          touchedSyncIds: [touchedId],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteRegisterClosure: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "registerClosures.deleteRegisterClosure",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "register_closures", publicId: String(args.id) },
        ]);
        const closure = await getClosureByPublicId(tx, orgId, String(args.id));
        if (!closure) throw new HttpError(404, "Register closure not found");
        if (closure.deletedAt == null) {
          const now = Date.now();
          const updated = await tx.update(registerClosures).set({
            deletedAt: now,
            deletedByUserId: userId,
            version: atomicVersionIncrement(registerClosures.version),
            updatedByUserId: userId,
            updatedAt: now,
          }).where(
            expectedVersion == null
              ? eq(registerClosures.id, closure.id)
              : and(
                  eq(registerClosures.id, closure.id),
                  eq(registerClosures.version, expectedVersion),
                ),
          ).returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => getClosureByPublicId(tx, orgId, closure.publicId),
              safeCurrent: (current) => ({
                id: current.publicId,
                date: current.date,
                version: current.version,
                deletedAt: current.deletedAt,
              }),
            });
          }
          await logEntityActivity(
            { db: tx, session, args },
            {
              action: "delete",
              entityType: "register_closure",
              before: closure,
              after: null,
            },
          );
        }
        return {
          result: { success: true },
          entityKinds: ["registerClosures"],
          touchedSyncIds: [
            String(closure.syncId ?? args.syncId ?? closure.publicId),
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const registerClosureHandlers: Record<string, RpcHandler> = {
  "registerClosures.listRegisterClosures": listRegisterClosures,
  "registerClosures.upsertRegisterClosure": upsertRegisterClosure,
  "registerClosures.deleteRegisterClosure": deleteRegisterClosure,
};

export const registerClosureMutations = [
  "registerClosures.upsertRegisterClosure",
  "registerClosures.deleteRegisterClosure",
];
