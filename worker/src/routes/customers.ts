import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { LocalDb as Db } from "../local/database";
import { activityLog, customerSales, customers, priceLists, type Customer } from "../local/schema";
import {
  allocatePublicId,
  normalizePublicId,
} from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { isPhonePrefixOnly, normalizeCountryToAlpha3, normalizePhoneToE164 } from "../lib/geo";
import { logEntityActivity } from "../local/activity";
import { fileUrl, replaceFile } from "../local/files";
import { guardDelete } from "../local/deleteGuard";
import {
  atomicVersionIncrement,
  lockMutationResources,
  runOrgMutation,
} from "../local/mutations";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { RpcError } from "../lib/rpc-error";
import { businessToday, dateInTimeZone } from "../lib/zonedDateTime";
import { HttpError } from "../session";
import { customersSchemas } from "../validation/customers";
import type { LocalRpcHandler as RpcHandler } from "./types";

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

// Country/phone normalization (parity with convex/customers.ts via worker/lib/geo).
/** A 400 that names the customer field it is about, so an import can report it per row. */
class FieldError extends HttpError {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(400, message);
  }
}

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
        const payload = { ...customerFields(args), priceListId };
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
  outstanding = Math.round(outstanding * 100) / 100;
  return {
    creditLimit: cust.creditLimit == null ? null : Number(cust.creditLimit),
    outstanding,
    available: cust.creditLimit == null ? null : Math.round((Number(cust.creditLimit) - outstanding) * 100) / 100,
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

type ImportRowError = { row: number; field: string | null; message: string };
type ImportArgs = { rows: string[][]; mapping: Partial<Record<(typeof IMPORT_FIELDS)[number], number | null>> };

/**
 * Checks every row of an import exactly as a customer form save is checked:
 * the save's argument schema, then the fields it stores. Row numbers are the
 * file's (row 1 is the header); rows whose mapped cells are all blank are skipped.
 */
function checkImportRows({ rows, mapping }: ImportArgs) {
  const customers: Array<{ row: number; fields: ReturnType<typeof customerFields> }> = [];
  const errors: ImportRowError[] = [];
  rows.forEach((cells, index) => {
    const row = index + 2;
    const values: Record<string, string> = {};
    for (const field of IMPORT_FIELDS) {
      const column = mapping[field];
      const value = column == null ? "" : (cells[column] ?? "").trim();
      if (value) values[field] = value;
    }
    if (Object.keys(values).length === 0) return;

    const rowErrors: ImportRowError[] = [];
    let fields: ReturnType<typeof customerFields> | null = null;
    try {
      fields = customerFields(values);
    } catch (error) {
      if (!(error instanceof FieldError)) throw error;
      rowErrors.push({ row, field: error.field, message: error.message });
    }
    const parsed = customersSchemas["customers.upsertCustomer"].safeParse(values);
    for (const issue of parsed.success ? [] : parsed.error.issues) {
      const field = String(issue.path[0] ?? "");
      if (!rowErrors.some((e) => e.field === field)) rowErrors.push({ row, field, message: issue.message });
    }
    if (rowErrors.length > 0) errors.push(...rowErrors);
    else customers.push({ row, fields: fields! });
  });
  return { customers, errors };
}

/** customers.getImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getImportPreview: RpcHandler = async ({ args }) => {
  const { customers: rows, errors } = checkImportRows(args as ImportArgs);
  return { customers: rows.map(({ row, fields }) => ({ row, ...fields })), errors };
};

/**
 * customers.importCustomers: creates every row as a customer in one write
 * transaction, or none. Any row failing the checks refuses the whole import
 * before anything is written; a row that fails while it is written rolls back
 * the rows before it. Each customer gets its own History entry, and one more
 * entry stands for the import: undoing that one undoes them all.
 */
const importCustomers: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const { customers: rows, errors } = checkImportRows(args as ImportArgs);
  if (errors.length > 0) {
    throw new RpcError({
      status: 422,
      code: "IMPORT_ROWS_INVALID",
      message: "Some rows can't be imported, so nothing was imported.",
      details: { errors },
    });
  }
  if (rows.length === 0) throw new HttpError(400, "The file has no customers to import");
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "customers.importCustomers",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "not-applicable", externalEffects: "none" },
    },
    async ({ tx }) => {
      const publicIds: string[] = [];
      for (const { row, fields } of rows) {
        try {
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
          publicIds.push(publicId);
        } catch (error) {
          throw new RpcError({
            status: 500,
            code: "IMPORT_FAILED",
            message: `Row ${row} couldn't be saved, so nothing was imported.`,
            details: { errors: [{ row, field: null, message: "This row couldn't be saved." }] },
            cause: error,
          });
        }
      }
      await tx.insert(activityLog).values({
        organizationId,
        createdAt: Date.now(),
        changeSource: session.changeSource,
        action: "create",
        entityType: "customer_import",
        entityLabel: args.fileName?.trim() || null,
        after: { imported: publicIds.length, public_ids: publicIds },
        clientMutationId: String(args.clientMutationId),
      });
      return {
        result: { imported: publicIds.length, publicIds },
        entityKinds: ["customers"],
        touchedSyncIds: publicIds,
      };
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

