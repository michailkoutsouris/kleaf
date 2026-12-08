import { and, asc, eq, isNull, or } from "drizzle-orm";
import { customerSales, customers, priceLists, type Customer } from "../local/schema";
import {
  allocatePublicId,
  normalizePublicId,
} from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { logEntityActivity } from "../local/activity";
import { fileUrl, replaceFile } from "../local/files";
import { checkImportRows as checkRows, FieldError, runImport, type ImportRequest } from "../local/imports";
import { runMutation } from "../local/mutations";
import { dateInTimeZone } from "../../../src/shared/business-dates";
import { HttpError } from "../session";
import { customersSchemas } from "../validation/customers";
import { requireTaxGroup } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { roundMoney } from "../../../src/shared/tax-engine";
import { findForUpsert, findLive, requireRecord, softDelete, updateVersioned, type HistoryCtx } from "../local/entity-store";
import { saleBalance } from "../local/balances";
import { toOptionalPhone } from "../lib/normalize";

// ── helpers ──────────────────────────────────────────────────────────────

/** A customer as every read, save and page returns it: the publicId is its id, with the window's defaults. */
export function customerResponse(row: Customer) {
  return {
    ...row,
    id: row.publicId,
    customerType: row.customerType ?? "individual",
    avatarUrl: fileUrl(row.avatarKey),
    // Not recorded: the day the customer was added.
    customerSince: row.customerSince ?? new Date(row.createdAt).toISOString(),
    totalPurchases: row.totalPurchases ?? 0,
    totalVisits: row.totalVisits ?? 0,
    averagePurchaseValue: row.averagePurchaseValue ?? 0,
    customerSegment: row.customerSegment ?? "new",
    preferredContactMethod: row.preferredContactMethod ?? "email",
    marketingConsent: Boolean(row.marketingConsent),
    isActive: row.isActive !== false,
  };
}

// Country and phone normalization (src/shared/country.ts and phone.ts).

function toRequiredAlpha3Country(value: string | undefined, label: string) {
  const next = value?.trim() ?? "";
  if (!next) throw new FieldError("country", `${label} is required`);
  const normalized = normalizeCountryToAlpha3(next);
  if (!normalized) throw new FieldError("country", `${label} is invalid`);
  return normalized;
}

/**
 * The fields a customer save stores, checked and normalized as the customer
 * form's save does it (name and country required, country as ISO alpha-3,
 * phone as E.164 when it parses). The price list is resolved by the caller.
 * `countryRequired: false` lets the country be empty (a converted lead).
 */
export function customerFields(args: Record<string, any>, { countryRequired = true } = {}) {
  const fullName = String(args.fullName ?? "").trim();
  if (!fullName) throw new FieldError("fullName", "Customer name is required");
  return {
    customerType: args.customerType,
    fullName,
    companyName: args.companyName?.trim() || null,
    taxId: args.taxId?.trim() || null,
    taxOffice: args.taxOffice?.trim() || null,
    email: args.email?.trim() || null,
    phone: toOptionalPhone(args.phone, { country: args.country, countryCode: args.countryCode }) ?? null,
    countryCode: args.countryCode?.trim() || null,
    address: args.address?.trim() || null,
    city: args.city?.trim() || null,
    postalCode: args.postalCode?.trim() || null,
    // A converted lead takes the business country, which a business may not have.
    country: countryRequired ? toRequiredAlpha3Country(args.country, "Customer country") : normalizeCountryToAlpha3(args.country ?? "") ?? null,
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

type CustomerFields = ReturnType<typeof customerFields> & { priceListId?: string | null; taxGroupId?: string | null };

/**
 * Creates a customer with fields built by `customerFields` (the save's rules)
 * and logs it to History: a customer save, an import row and a converted lead
 * all create one this way. `publicId` is the id the caller proposed, if any.
 */
export async function insertCustomer(ctx: HistoryCtx, fields: CustomerFields, publicId?: string | null): Promise<Customer> {
  const now = Date.now();
  const [saved] = await ctx.db.insert(customers).values({
    publicId: publicId ?? allocatePublicId(ctx.db, "customers"),
    totalPurchases: 0,
    totalVisits: 0,
    averagePurchaseValue: 0,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
    ...fields,
  }).returning();
  await logEntityActivity(ctx, { action: "create", entityType: "customer", before: null, after: saved! });
  return saved!;
}

const NOT_DELETED = () =>
  and(
    isNull(customers.deletedAt),
    or(isNull(customers.isActive), eq(customers.isActive, true)),
  );

// ── handlers ─────────────────────────────────────────────────────────────

export const listCustomers = defineHandler(async ({ db, session }) => {
  const rows = await db
    .select()
    .from(customers)
    .where(NOT_DELETED())
    .orderBy(asc(customers.fullName));
  return rows.map(customerResponse);
});

const getCustomer = defineHandler(async ({ db, session, args }) => {
  const id = String(args.id ?? "");
  if (!id) return null;
  const row = await findLive(db, customers, id);
  if (!row || row.isActive === false) return null;
  return customerResponse(row);
});

const getCustomerStats = defineHandler(async ({ db, session }) => {
  const rows = await db
    .select()
    .from(customers)
    .where(NOT_DELETED());

  // The business month a customer joined: their "customer since" date, else the day they were added.
  const monthJoined = (c: Customer) => {
    if (c.customerSince && /^\d{4}-\d{2}-\d{2}$/.test(c.customerSince)) return c.customerSince.slice(0, 7);
    const at = c.customerSince ? Date.parse(c.customerSince) : c.createdAt;
    return Number.isFinite(at) ? dateInTimeZone(session.timeZone, at).slice(0, 7) : null;
  };
  const currentMonth = session.today.slice(0, 7);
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
});

const upsertCustomer = defineHandler(async ({ pool, session, args }) => {
  const fullName = String(args.fullName ?? "").trim();
  if (!fullName) throw new HttpError(400, "Customer name is required");
  const requestedPriceListId = args.priceListId
    ? normalizePublicId(String(args.priceListId))
    : null;
  return await runMutation({ pool, args },
      async ({ tx, expectedVersion }) => {
        let priceListId: string | null = null;
        if (requestedPriceListId) {
          const [list] = await tx
            .select({ publicId: priceLists.publicId })
            .from(priceLists)
            .where(
              and(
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
          taxGroupId: await requireTaxGroup(tx, args.taxGroupId),
        };
        const before = args.id ? await findForUpsert(tx, customers, args.id, expectedVersion) : null;
        let saved: Customer;
        if (before) {
          saved = await updateVersioned(tx, customers, before, expectedVersion, payload);
          await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "customer", before, after: saved });
        } else {
          saved = await insertCustomer({ db: tx, session, args }, payload, args.id ? normalizePublicId(String(args.id)) : null);
        }
        return {
          result: customerResponse(saved),
        };
      },
    );
});

const deleteCustomer = defineHandler(async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, customers, {
      id: args.id,
      expectedVersion,
      what: "Customer",
      entityType: "customer",
    });
    return { result: { success: true } };
  }));

const updateCustomerAvatar = defineHandler(async ({ pool, session, args }) => {
  const id = normalizePublicId(String(args.id));
  return await runMutation({ pool, args },
      async ({ tx, expectedVersion }) => {
        const existing = await requireRecord(tx, customers, id, "Customer", expectedVersion);
        // The new file and the superseded one's removal commit with the customer row.
        const nextKey = await replaceFile(tx, existing.avatarKey, args.file);
        const updated = await updateVersioned(tx, customers, existing, expectedVersion, { avatarKey: nextKey });
        return {
          result: customerResponse(updated),
        };
      },
    );
});

/** Soft credit check for the sale dialog: the customer's limit + current
 *  outstanding (unpaid/partial sales). Warn-only — nothing here blocks. */
const getCreditStatus = defineHandler(async ({ db, session, args }) => {
  const customerId = normalizePublicId(String(args.customerId ?? ""));
  const [cust] = await db
    .select({ creditLimit: customers.creditLimit })
    .from(customers)
    .where(and(eq(customers.publicId, customerId)))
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
    .where(and(eq(customerSales.customerId, customerId)));
  const outstanding = roundMoney(sales.reduce((sum, sale) => sum + saleBalance(sale), 0));
  return {
    creditLimit: cust.creditLimit == null ? null : Number(cust.creditLimit),
    outstanding,
    available: cust.creditLimit == null ? null : roundMoney(Number(cust.creditLimit) - outstanding),
  };
});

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
const getImportPreview = defineHandler(async ({ args }) => {
  const { records, errors } = await checkImportRows(args);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
});

/**
 * customers.importCustomers: creates every row as a customer in one write
 * transaction, or none (runImport). Each customer gets its own History entry,
 * and one more entry stands for the import: undoing that one undoes them all.
 */
const importCustomers = defineHandler(async ({ pool, session, args }) => {
  return await runImport(
    { pool, session, args },
    {
      entityType: "customer_import",
      check: () => checkImportRows(args),
      write: async (tx, fields) => (await insertCustomer({ db: tx, session, args }, fields)).publicId,
    },
  );
});

export const customerHandlers = {
  "customers.getImportPreview": getImportPreview,
  "customers.importCustomers": importCustomers,
  "customers.listCustomers": listCustomers,
  "customers.getCustomer": getCustomer,
  "customers.getCustomerStats": getCustomerStats,
  "customers.getCreditStatus": getCreditStatus,
  "customers.upsertCustomer": upsertCustomer,
  "customers.deleteCustomer": deleteCustomer,
  "customers.updateCustomerAvatar": updateCustomerAvatar,
} satisfies RpcTable<RpcHandler>;

