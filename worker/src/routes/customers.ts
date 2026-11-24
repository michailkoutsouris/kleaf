import { and, asc, eq, isNull, or } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { guardDeleteInTransaction } from "../lib/deleteGuard";
import { customerSales, customers, priceLists, type Customer } from "../db/schema";
import {
  allocatePublicId,
  normalizePublicId,
} from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { isPhonePrefixOnly, normalizeCountryToAlpha3, normalizePhoneToE164 } from "../lib/geo";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import { queueR2CleanupIntent } from "../lib/r2-cleanup";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcCtx, RpcHandler } from "./types";

// ── helpers ──────────────────────────────────────────────────────────────

function customerResponse(row: Customer, withAvatar: boolean) {
  return {
    ...row,
    // Compatibility shims for the local-first layer (was Convex doc shape).
    _id: row.id,
    _creationTime: row.createdAt,
    avatarUrl: withAvatar && row.avatarKey ? `/api/files/${row.avatarKey}` : null,
  };
}

// Country/phone normalization (parity with convex/customers.ts via worker/lib/geo).
function toRequiredAlpha3Country(value: string | undefined, label: string) {
  const next = value?.trim() ?? "";
  if (!next) throw new HttpError(400, `${label} is required`);
  const normalized = normalizeCountryToAlpha3(next);
  if (!normalized) throw new HttpError(400, `${label} is invalid`);
  return normalized;
}
function toOptionalE164Phone(
  value: string | undefined,
  context: { country?: string; countryCode?: string },
  _label: string,
) {
  const next = value?.trim() ?? "";
  if (!next || isPhonePrefixOnly(next, context)) return undefined;
  // Phone is an optional field — never let an unparseable value reject the whole
  // customer (which would roll back the optimistic save and lose the record). If
  // it can't be normalized to E.164, store the cleaned raw value as-is.
  return normalizePhoneToE164(next, context) ?? next;
}

async function findByPublicId(
  db: Db,
  organizationId: string,
  publicId: string,
): Promise<Customer | null> {
  const normalized = normalizePublicId(publicId);
  const rows = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, organizationId),
        eq(customers.publicId, normalized),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

const NOT_DELETED = (organizationId: string) =>
  and(
    eq(customers.organizationId, organizationId),
    isNull(customers.deletedAt),
    or(isNull(customers.isActive), eq(customers.isActive, true)),
  );

// ── handlers ─────────────────────────────────────────────────────────────

const listCustomers: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(customers)
    .where(NOT_DELETED(session.organizationId))
    .orderBy(asc(customers.fullName));
  return rows.map((r) => customerResponse(r, false));
};

const getCustomer: RpcHandler = async ({ db, session, args }) => {
  const id = String(args.id ?? "");
  if (!id) return null;
  const row = await findByPublicId(db, session.organizationId, id);
  if (!row || row.isActive === false || row.deletedAt != null) return null;
  return customerResponse(row, true);
};

const getCustomerStats: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(customers)
    .where(NOT_DELETED(session.organizationId));

  const monthKey = (d?: string | null) => {
    if (!d) return null;
    const parsed = new Date(d);
    if (Number.isNaN(parsed.getTime())) return null;
    return `${parsed.getUTCFullYear()}-${String(parsed.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const currentMonth = monthKey(new Date().toISOString());
  const totalRevenue = rows.reduce(
    (s, c) => s + Number(c.totalPurchases ?? 0),
    0,
  );
  const totalAvg = rows.reduce(
    (s, c) => s + Number(c.averagePurchaseValue ?? 0),
    0,
  );
  const seg = (name: string) =>
    rows.filter((c) => c.customerSegment === name).length;

  return {
    total_customers: rows.length,
    new_customers: seg("new"),
    regular_customers: seg("regular"),
    vip_customers: seg("vip"),
    inactive_customers: seg("inactive"),
    avg_purchase_value: rows.length > 0 ? totalAvg / rows.length : 0,
    total_revenue: totalRevenue,
    new_this_month: rows.filter((c) => monthKey(c.customerSince) === currentMonth)
      .length,
  };
};

const upsertCustomer: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const fullName = String(args.fullName ?? "").trim();
  if (!fullName) throw new HttpError(400, "Customer name is required");
  const requestedPriceListId = args.priceListId
    ? normalizePublicId(String(args.priceListId))
    : null;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "customers.upsertCustomer",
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
        const lockId = args.id
          ? normalizePublicId(String(args.id))
          : String(args.syncId ?? args.clientMutationId);
        await lockMutationResources(tx, [
          { table: "customers", publicId: lockId },
          ...(requestedPriceListId
            ? [{ table: "price_lists", publicId: requestedPriceListId }]
            : []),
        ]);
        let priceListId: string | null = null;
        if (requestedPriceListId) {
          const [list] = await tx
            .select({ publicId: priceLists.publicId })
            .from(priceLists)
            .where(
              and(
                eq(priceLists.organizationId, organizationId),
                eq(priceLists.publicId, requestedPriceListId),
                isNull(priceLists.deletedAt),
              ),
            )
            .limit(1);
          if (!list) throw new HttpError(404, "Price list not found");
          priceListId = list.publicId;
        }
        const payload = {
          customerType: args.customerType,
          fullName,
          companyName: args.companyName?.trim() || null,
          taxId: args.taxId?.trim() || null,
          taxOffice: args.taxOffice?.trim() || null,
          email: args.email?.trim() || null,
          phone:
            toOptionalE164Phone(
              args.phone,
              { country: args.country, countryCode: args.countryCode },
              "Customer phone",
            ) ?? null,
          countryCode: args.countryCode?.trim() || null,
          address: args.address?.trim() || null,
          city: args.city?.trim() || null,
          postalCode: args.postalCode?.trim() || null,
          country: toRequiredAlpha3Country(args.country, "Customer country"),
          customerSegment: args.customerSegment ?? "new",
          preferredContactMethod: args.preferredContactMethod ?? "email",
          marketingConsent: Boolean(args.marketingConsent),
          notes: args.notes?.trim() || null,
          priceListId,
          creditLimit:
            args.creditLimit == null || args.creditLimit === ""
              ? null
              : Number(args.creditLimit),
          isActive: true as const,
        };
        const now = Date.now();
        let publicId: string;
        let before: Customer | null = null;
        if (args.id) {
          publicId = normalizePublicId(String(args.id));
          before = await findByPublicId(tx, organizationId, publicId);
          if (before) {
            const updated = await tx
              .update(customers)
              .set({
                ...payload,
                ...(args.syncId ? { syncId: args.syncId } : {}),
                version: atomicVersionIncrement(customers.version),
                updatedAt: now,
                updatedByUserId: userId,
              })
              .where(
                expectedVersion == null
                  ? and(
                      eq(customers.id, before.id),
                      eq(customers.organizationId, organizationId),
                      isNull(customers.deletedAt),
                    )
                  : and(
                      eq(customers.id, before.id),
                      eq(customers.organizationId, organizationId),
                      eq(customers.version, expectedVersion),
                      isNull(customers.deletedAt),
                    ),
              )
              .returning();
            if (expectedVersion != null) {
              await resolveConditionalWrite({
                updated,
                expectedVersion,
                loadCurrent: () => findByPublicId(tx, organizationId, publicId),
                safeCurrent: (row) => customerResponse(row, false),
              });
            } else if (updated.length === 0) {
              throw new HttpError(409, "The customer was deleted by another change");
            }
          } else {
            await tx.insert(customers).values({
              organizationId,
              publicId,
              totalPurchases: 0,
              totalVisits: 0,
              averagePurchaseValue: 0,
              createdByUserId: userId,
              createdAt: now,
              ...buildCreateSyncFields({
                now,
                userId,
                syncId: args.syncId ?? args.id,
              }),
              ...payload,
            });
          }
        } else {
          publicId = await allocatePublicId(
            "customers",
            async (candidate) =>
              (await findByPublicId(tx, organizationId, candidate)) !== null,
          );
          await tx.insert(customers).values({
            organizationId,
            publicId,
            totalPurchases: 0,
            totalVisits: 0,
            averagePurchaseValue: 0,
            createdByUserId: userId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
            ...payload,
          });
        }
        const saved = (await findByPublicId(tx, organizationId, publicId))!;
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: before ? "update" : "create",
            entityType: "customer",
            before,
            after: saved,
          },
        );
        return {
          result: customerResponse(saved, false),
          entityKinds: ["customers"],
          touchedSyncIds: [
            String(saved.syncId ?? args.syncId ?? saved.publicId),
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteCustomer: RpcHandler = async ({ env, session, args, pool }) => {
  const { organizationId, userId } = session;
  const id = normalizePublicId(String(args.id));
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "customers.deleteCustomer",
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
          { table: "customers", publicId: id },
        ]);
        const existing = await findByPublicId(tx, organizationId, id);
        if (existing && existing.deletedAt == null) {
          await guardDeleteInTransaction(
            tx,
            organizationId,
            "customer",
            existing.publicId,
            Boolean(args.cascade),
            { userId },
          );
          const now = Date.now();
          const updated = await tx
            .update(customers)
            .set({
              isActive: false,
              deletedAt: now,
              deletedByUserId: userId,
              version: atomicVersionIncrement(customers.version),
              updatedAt: now,
              updatedByUserId: userId,
            })
            .where(
              expectedVersion == null
                ? and(
                    eq(customers.id, existing.id),
                    eq(customers.organizationId, organizationId),
                    isNull(customers.deletedAt),
                  )
                : and(
                    eq(customers.id, existing.id),
                    eq(customers.organizationId, organizationId),
                    eq(customers.version, expectedVersion),
                    isNull(customers.deletedAt),
                  ),
            )
            .returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => findByPublicId(tx, organizationId, id),
              safeCurrent: (row) => customerResponse(row, false),
            });
          }
          await logEntityActivity(
            { db: tx, session, args },
            {
              action: "delete",
              entityType: "customer",
              before: existing,
              after: null,
            },
          );
        } else if (existing && expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: async () => existing,
            safeCurrent: (row) => customerResponse(row, false),
          });
        }
        return {
          result: { success: true },
          entityKinds: ["customers"],
          touchedSyncIds: [
            String(existing?.syncId ?? args.syncId ?? id),
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const updateCustomerAvatar: RpcHandler = async ({ env, session, args, pool }) => {
  const { organizationId, userId } = session;
  const id = normalizePublicId(String(args.id));
  const nextKey = args.storageId ? String(args.storageId) : null;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "customers.updateCustomerAvatar",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: [
            {
              kind: "r2.deleteSupersededObject",
              delivery: "transactional-outbox",
            },
          ],
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "customers", publicId: id },
        ]);
        const existing = await findByPublicId(tx, organizationId, id);
        if (!existing || existing.deletedAt != null) {
          throw new HttpError(404, "Customer not found");
        }
        const updatedRows = await tx
          .update(customers)
          .set({
            avatarKey: nextKey,
            version: atomicVersionIncrement(customers.version),
            updatedAt: Date.now(),
            updatedByUserId: userId,
          })
          .where(
            expectedVersion == null
              ? and(
                  eq(customers.id, existing.id),
                  eq(customers.organizationId, organizationId),
                  isNull(customers.deletedAt),
                )
              : and(
                  eq(customers.id, existing.id),
                  eq(customers.organizationId, organizationId),
                  eq(customers.version, expectedVersion),
                  isNull(customers.deletedAt),
                ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: updatedRows,
            expectedVersion,
            loadCurrent: () => findByPublicId(tx, organizationId, id),
            safeCurrent: (row) => customerResponse(row, true),
          });
        }
        if (existing.avatarKey && existing.avatarKey !== nextKey) {
          await queueR2CleanupIntent(tx, {
            scopeType: "organization",
            scopeId: organizationId,
            objectKey: existing.avatarKey,
            clientMutationId: String(args.clientMutationId),
            actorUserId: userId,
          });
        }
        const updated = (await findByPublicId(tx, organizationId, id))!;
        return {
          result: customerResponse(updated, true),
          entityKinds: ["customers"],
          touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

/** Soft credit check for the sale dialog: the customer's limit + current
 *  outstanding (unpaid/partial sales). Warn-only — nothing here blocks. */
const getCreditStatus: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const customerId = normalizePublicId(String(args.customerId ?? ""));
  const [cust] = await db
    .select({ creditLimit: customers.creditLimit })
    .from(customers)
    .where(and(eq(customers.organizationId, orgId), eq(customers.publicId, customerId)))
    .limit(1);
  if (!cust) throw new HttpError(404, "Customer not found");

  const sales = await db
    .select({
      amount: customerSales.amount,
      paidAmount: customerSales.paidAmount,
      paymentStatus: customerSales.paymentStatus,
      deletedAt: customerSales.deletedAt,
    })
    .from(customerSales)
    .where(and(eq(customerSales.organizationId, orgId), eq(customerSales.customerPublicId, customerId)));
  let outstanding = 0;
  for (const s of sales) {
    if (s.deletedAt != null) continue;
    const status = s.paymentStatus ?? "paid";
    if (status === "paid") continue;
    const paid = status === "partial" ? Number(s.paidAmount ?? 0) : 0;
    outstanding += Math.max(0, Number(s.amount ?? 0) - paid);
  }
  outstanding = Math.round(outstanding * 100) / 100;
  return {
    creditLimit: cust.creditLimit == null ? null : Number(cust.creditLimit),
    outstanding,
    available: cust.creditLimit == null ? null : Math.round((Number(cust.creditLimit) - outstanding) * 100) / 100,
  };
};

export const customerHandlers: Record<string, RpcHandler> = {
  "customers.listCustomers": listCustomers,
  "customers.getCustomer": getCustomer,
  "customers.getCustomerStats": getCustomerStats,
  "customers.getCreditStatus": getCreditStatus,
  "customers.upsertCustomer": upsertCustomer,
  "customers.deleteCustomer": deleteCustomer,
  "customers.updateCustomerAvatar": updateCustomerAvatar,
};

export type { RpcCtx };
