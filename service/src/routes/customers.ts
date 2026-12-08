import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { LocalDb as Db } from "../local/database";
import { customerSales, customers, priceLists, type Customer } from "../local/schema";
import {
  allocatePublicId,
  normalizePublicId,
} from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { isPhonePrefixOnly, normalizePhoneToE164 } from "../../../src/shared/phone";
import { logEntityActivity } from "../local/activity";
import { fileUrl, replaceFile } from "../local/files";
import { guardDelete } from "../local/deleteGuard";
import { checkImportRows as checkRows, FieldError, runImport, type ImportRequest } from "../local/imports";
import {
  atomicVersionIncrement,
  lockMutationResources,
  runOrgMutation,
} from "../local/mutations";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { businessToday, dateInTimeZone } from "../../../src/shared/business-dates";
import { HttpError } from "../session";
import { customersSchemas } from "../validation/customers";
import { requireTaxGroup } from "./settings";
import type { LocalRpcHandler as RpcHandler } from "./types";
import { roundMoney } from "../../../src/shared/tax-engine";

// ── helpers ──────────────────────────────────────────────────────────────

function customerResponse(row: Customer) {
  return {
    ...row,
    // Compatibility shims for the local-first layer (was Convex doc shape).
    _id: row.id,
    _creationTime: row.createdAt,
    avatarUrl: fileUrl(row.avatarKey),
  };
}

// Country/phone normalization (parity with convex/customers.ts via service/lib/geo).

function toRequiredAlpha3Country(value: string | undefined, label: string) {
  const next = value?.trim() ?? "";
  if (!next) throw new FieldError("country", `${label} is required`);
  const normalized = normalizeCountryToAlpha3(next);
  if (!normalized) throw new FieldError("country", `${label} is invalid`);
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

/** A customer row in the snake_case shape the pages read, shared by the handlers that embed a customer. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapCustomer(row: any) {
  return {
    id: row.publicId, store_id: 0, customer_type: row.customerType ?? "individual", full_name: row.fullName,
    avatar_url: row.avatarUrl ?? null, company_name: row.companyName ?? null, tax_id: row.taxId ?? null,
    tax_office: row.taxOffice ?? null, tax_group_id: row.taxGroupId ?? null, email: row.email ?? null,
    phone: toOptionalE164Phone(row.phone == null ? undefined : String(row.phone), { country: row.country, countryCode: row.countryCode }, "") ?? null,
    address: row.address ?? null, city: row.city ?? null, postal_code: row.postalCode ?? null, country: row.country ?? null,
    customer_since: row.customerSince ?? new Date(row.createdAt).toISOString(), last_purchase_date: row.lastPurchaseDate ?? null,
    total_purchases: Number(row.totalPurchases ?? 0), total_visits: Number(row.totalVisits ?? 0),
    average_purchase_value: Number(row.averagePurchaseValue ?? 0), customer_segment: row.customerSegment ?? "new",
    preferred_contact_method: row.preferredContactMethod ?? "email", marketing_consent: Boolean(row.marketingConsent),
    notes: row.notes ?? null, is_active: row.isActive !== false, created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt ?? row.createdAt).toISOString(), created_by: 0, version: 1,
  };
}

/**
 * The fields a customer save stores, checked and normalized as the customer
 * form's save does it (name and country required, country as ISO alpha-3,
 * phone as E.164 when it parses). The price list is resolved by the caller.
 */
function customerFields(args: Record<string, any>) {
  const fullName = String(args.fullName ?? "").trim();
  if (!fullName) throw new FieldError("fullName", "Customer name is required");
  return {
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
    creditLimit:
      args.creditLimit == null || args.creditLimit === ""
        ? null
        : Number(args.creditLimit),
    isActive: true as const,
  };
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
  return rows.map((r) => customerResponse(r));
};

const getCustomer: RpcHandler = async ({ db, session, args }) => {
  const id = String(args.id ?? "");
  if (!id) return null;
  const row = await findByPublicId(db, session.organizationId, id);
  if (!row || row.isActive === false || row.deletedAt != null) return null;
  return customerResponse(row);
};

const getCustomerStats: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(customers)
    .where(NOT_DELETED(session.organizationId));

  // The business month a customer joined: their "customer since" date, else the day they were added.
  const monthJoined = (c: Customer) => {
    if (c.customerSince && /^\d{4}-\d{2}-\d{2}$/.test(c.customerSince)) return c.customerSince.slice(0, 7);
    const at = c.customerSince ? Date.parse(c.customerSince) : c.createdAt;
    return Number.isFinite(at) ? dateInTimeZone(session.timeZone, at).slice(0, 7) : null;
  };
  const currentMonth = businessToday(session).slice(0, 7);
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
    new_this_month: rows.filter((c) => monthJoined(c) === currentMonth).length,
  };
};

const upsertCustomer: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const fullName = String(args.fullName ?? "").trim();
  if (!fullName) throw new HttpError(400, "Customer name is required");
  const requestedPriceListId = args.priceListId
    ? normalizePublicId(String(args.priceListId))
    : null;
  return await runOrgMutation(
      {
        pool,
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
          ...customerFields(args),
          priceListId,
          taxGroupId: await requireTaxGroup(tx, organizationId, args.taxGroupId),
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
                safeCurrent: (row) => customerResponse(row),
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
          result: customerResponse(saved),
          entityKinds: ["customers"],
          touchedSyncIds: [
            String(saved.syncId ?? args.syncId ?? saved.publicId),
          ],
        };
      },
    );
};

const deleteCustomer: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const id = normalizePublicId(String(args.id));
  return await runOrgMutation(
      {
        pool,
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
          guardDelete(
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
              safeCurrent: (row) => customerResponse(row),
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
            safeCurrent: (row) => customerResponse(row),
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
};

const updateCustomerAvatar: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const id = normalizePublicId(String(args.id));
  return await runOrgMutation(
      {
        pool,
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
          externalEffects: "none",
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
        // The new file and the superseded one's removal commit with the customer row.
        const nextKey = await replaceFile(tx, organizationId, existing.avatarKey, args.file);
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
            safeCurrent: (row) => customerResponse(row),
          });
        }
        const updated = (await findByPublicId(tx, organizationId, id))!;
        return {
          result: customerResponse(updated),
          entityKinds: ["customers"],
          touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
        };
      },
    );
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
  outstanding = roundMoney(outstanding);
  return {
    creditLimit: cust.creditLimit == null ? null : Number(cust.creditLimit),
    outstanding,
    available: cust.creditLimit == null ? null : roundMoney(Number(cust.creditLimit) - outstanding),
  };
};

// ── import from a file ───────────────────────────────────────────────────

const IMPORT_FIELDS = [
  "fullName",
  "companyName",
  "taxId",
  "taxOffice",
  "email",
  "phone",
  "address",
  "city",
  "postalCode",
  "country",
  "notes",
] as const;

/** Checks every row exactly as a customer form save is checked: the save's argument schema, then the fields it stores. */
const checkImportRows = (args: Record<string, any>) =>
  checkRows(args as ImportRequest, IMPORT_FIELDS, customersSchemas["customers.upsertCustomer"], customerFields);

/** customers.getImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getImportPreview: RpcHandler = async ({ args }) => {
  const { records, errors } = await checkImportRows(args);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
};

/**
 * customers.importCustomers: creates every row as a customer in one write
 * transaction, or none (runImport). Each customer gets its own History entry,
 * and one more entry stands for the import: undoing that one undoes them all.
 */
const importCustomers: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  return await runImport(
    { pool, session, args },
    {
      operationName: "customers.importCustomers",
      entityType: "customer_import",
      entityKinds: ["customers"],
      check: () => checkImportRows(args),
      write: async (tx, fields) => {
        const publicId = await allocatePublicId(
          "customers",
          async (candidate) => (await findByPublicId(tx, organizationId, candidate)) !== null,
        );
        const now = Date.now();
        await tx.insert(customers).values({
          organizationId,
          publicId,
          totalPurchases: 0,
          totalVisits: 0,
          averagePurchaseValue: 0,
          createdByUserId: userId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId }),
          ...fields,
        });
        const saved = (await findByPublicId(tx, organizationId, publicId))!;
        await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "customer", after: saved });
        return publicId;
      },
    },
  );
};

export const customerHandlers: Record<string, RpcHandler> = {
  "customers.getImportPreview": getImportPreview,
  "customers.importCustomers": importCustomers,
  "customers.listCustomers": listCustomers,
  "customers.getCustomer": getCustomer,
  "customers.getCustomerStats": getCustomerStats,
  "customers.getCreditStatus": getCreditStatus,
  "customers.upsertCustomer": upsertCustomer,
  "customers.deleteCustomer": deleteCustomer,
  "customers.updateCustomerAvatar": updateCustomerAvatar,
};


export const customerMutations = [
  "customers.upsertCustomer",
  "customers.deleteCustomer",
  "customers.updateCustomerAvatar",
  "customers.importCustomers",
];
