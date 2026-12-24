import { asc, eq, isNull } from "drizzle-orm";
import { customerSales, customers, priceLists, type Customer, createStamp } from "../local/schema";
import {
  allocatePublicId,
  normalizePublicId,
} from "../lib/publicIds";
import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { CUSTOMER_DEFAULTS, defaultContactMethod } from "../../../src/shared/vocabularies";
import { logEntityActivity } from "../local/activity";
import { fileUrl } from "../local/files";
import { checkImportRows as checkRows, FieldError, runImport, type ImportRequest } from "../local/imports";
import { runMutation } from "../local/mutations";
import { customersSchemas } from "../../../src/shared/rpc-schemas/customers";
import { readSettings, requireTaxGroup } from "../local/business-settings";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { roundMoney } from "../../../src/shared/rounding";
import { findForUpsert, findLive, replaceAvatar, softDelete, updateVersioned, type HistoryCtx, recordNotFound } from "../local/entity-store";
import { currencyOf, saleBalance } from "../../../src/shared/balances";
import { toOptionalPhone } from "../lib/normalize";

/** A customer as every read, save and page returns it: the publicId is its id, with the window's defaults. */
function customerResponse(row: Customer) {
  return {
    ...row,
    id: row.publicId,
    customerType: row.customerType ?? CUSTOMER_DEFAULTS.customerType,
    avatarUrl: fileUrl(row.avatarKey),
    // Not recorded: the day the customer was added.
    // A customer is one since the record was made.
    customerSince: new Date(row.createdAt).toISOString(),
    totalPurchases: row.totalPurchases ?? 0,
    totalVisits: row.totalVisits ?? 0,
    averagePurchaseValue: row.averagePurchaseValue ?? 0,
    customerSegment: row.customerSegment ?? CUSTOMER_DEFAULTS.customerSegment,
    preferredContactMethod: row.preferredContactMethod ?? defaultContactMethod(row.phone),
    marketingConsent: Boolean(row.marketingConsent),
  };
}

function toRequiredAlpha3Country(value: string | undefined) {
  const next = value?.trim() ?? "";
  if (!next) throw new FieldError("country", "Customer country is required");
  const normalized = normalizeCountryToAlpha3(next);
  if (!normalized) throw new FieldError("country", "Customer country is invalid");
  return normalized;
}

/**
 * The fields a customer save stores, checked and normalized as the customer
 * form's save does it (name and country required, country as ISO alpha-3,
 * phone as E.164 when it parses). The price list is resolved by the caller.
 * `countryRequired: false` lets the country be empty (a converted lead).
 */
export function customerFields(
  args: Record<string, any>,
  { countryRequired = true, businessCountry }: { countryRequired?: boolean; businessCountry: string },
) {
  const fullName = String(args.fullName ?? "").trim();
  if (!fullName) throw new FieldError("fullName", "Customer name is required");
  return {
    customerType: args.customerType,
    fullName,
    companyName: args.companyName?.trim() || null,
    taxId: args.taxId?.trim() || null,
    taxOffice: args.taxOffice?.trim() || null,
    email: args.email?.trim() || null,
    phone: toOptionalPhone(args.phone, { country: args.country, countryCode: args.countryCode, businessCountry }),
    countryCode: args.countryCode?.trim() || null,
    address: args.address?.trim() || null,
    city: args.city?.trim() || null,
    postalCode: args.postalCode?.trim() || null,
    region: args.region?.trim() || null,
    // A converted lead takes the business country, which an "Other" business does not have.
    country: countryRequired ? toRequiredAlpha3Country(args.country) : normalizeCountryToAlpha3(args.country ?? "") ?? null,
    preferredContactMethod: args.preferredContactMethod ?? defaultContactMethod(args.phone),
    marketingConsent: Boolean(args.marketingConsent),
    notes: args.notes?.trim() || null,
    creditLimit: args.creditLimit ?? null,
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
    // The segment follows the customer's sales (applyCustomerDelta); a save never sets it.
    customerSegment: CUSTOMER_DEFAULTS.customerSegment,
    ...createStamp(now),
    ...fields,
  }).returning();
  await logEntityActivity(ctx, { action: "create", entityType: "customer", before: null, after: saved! });
  return saved!;
}

const NOT_DELETED = () => isNull(customers.deletedAt);

export const listCustomers = defineHandler("customers.listCustomers", async ({ db }) => {
  const rows = await db
    .select()
    .from(customers)
    .where(NOT_DELETED())
    .orderBy(asc(customers.fullName));
  return rows.map(customerResponse);
});

const getCustomer = defineHandler("customers.getCustomer", async ({ db, args }) => {
  const id = args.id ?? "";
  if (!id) return null;
  const row = await findLive(db, customers, id);
  if (!row) return null;
  return customerResponse(row);
});

const upsertCustomer = defineHandler("customers.upsertCustomer", async ({ pool, session, args }) => {
  const requestedPriceListId = args.priceListId
    ? normalizePublicId(args.priceListId)
    : null;
  return await runMutation({ pool, args },
      async ({ tx, expectedVersion }) => {
        let priceListId: string | null = null;
        if (requestedPriceListId) {
          const list = await findLive(tx, priceLists, requestedPriceListId);
          if (!list) throw recordNotFound("price_list");
          priceListId = list.publicId;
        }
        const { currency: businessCurrency } = await readSettings(tx);
        const fields = customerFields(args, { businessCountry: session.businessCountry });
        const payload = {
          ...fields,
          creditLimit: fields.creditLimit == null ? null : roundMoney(fields.creditLimit, businessCurrency),
          priceListId,
          taxGroupId: await requireTaxGroup(tx, args.taxGroupId),
        };
        const before = args.id ? await findForUpsert(tx, customers, args.id, expectedVersion) : null;
        let saved: Customer;
        if (before) {
          saved = await updateVersioned(tx, customers, before, expectedVersion, payload);
          await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "customer", before, after: saved });
        } else {
          saved = await insertCustomer({ db: tx, session, args }, payload, args.id ? normalizePublicId(args.id) : null);
        }
        return {
          result: customerResponse(saved),
        };
      },
    );
});

const deleteCustomer = defineHandler("customers.deleteCustomer", async ({ pool, session, args }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, customers, {
      id: args.id,
      expectedVersion,
      entityType: "customer",
    });
    return { result: { success: true } };
  }));

const updateCustomerAvatar = defineHandler("customers.updateCustomerAvatar", async ({ pool, session, args }) => {
  return await runMutation({ pool, args }, async ({ tx, expectedVersion }) => ({
    result: customerResponse(await replaceAvatar({ db: tx, session, args }, customers, normalizePublicId(args.id), "customer", expectedVersion, args.file)),
  }));
});

/** Soft credit check for the sale dialog: the customer's limit, current
 *  outstanding in one currency (excluding any sale being edited), and whether
 *  the draft balance exceeds the limit. Warn-only — nothing here blocks. */
const getCreditStatus = defineHandler("customers.getCreditStatus", async ({ db, args }) => {
  const customerId = normalizePublicId(args.customerId ?? "");
  const cust = await findLive(db, customers, customerId);
  if (!cust) throw recordNotFound("customer");

  const { currency: businessCurrency } = await readSettings(db);
  const excludeSaleId = args.excludeSaleId ? normalizePublicId(args.excludeSaleId) : null;
  const sales = await db
    .select({
      publicId: customerSales.publicId,
      currency: customerSales.currency,
      amount: customerSales.amount,
      returnedAmount: customerSales.returnedAmount,
      paidAmount: customerSales.paidAmount,
      paymentStatus: customerSales.paymentStatus,
      deletedAt: customerSales.deletedAt,
    })
    .from(customerSales)
    .where(eq(customerSales.customerId, customerId));
  const excludedSale = excludeSaleId ? sales.find((sale) => sale.publicId === excludeSaleId) : undefined;
  const currency =
    normalizeCurrencyCode(args.currency) ??
    (excludedSale ? currencyOf(excludedSale, businessCurrency) : null) ??
    businessCurrency;
  const outstanding = roundMoney(
    sales
      .filter((sale) => sale.publicId !== excludeSaleId && currencyOf(sale, businessCurrency) === currency)
      .reduce((sum, sale) => sum + saleBalance(sale, currency), 0),
    currency,
  );
  // A customer's credit limit is kept in the business currency; never compare a foreign-currency balance to it.
  const creditLimit = currency === businessCurrency ? cust.creditLimit : null;
  const available = creditLimit == null ? null : roundMoney(creditLimit - outstanding, currency);
  const draftBalance = args.draftBalance == null ? null : roundMoney(Math.max(0, args.draftBalance), currency);
  const exceeded =
    creditLimit != null &&
    (draftBalance == null ? outstanding > creditLimit : draftBalance > 0 && roundMoney(outstanding + draftBalance, currency) > creditLimit);
  return {
    currency,
    creditLimit,
    outstanding,
    available,
    exceeded,
  };
});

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
  "region",
  "country",
  "notes",
] as const;

/** Checks every row exactly as a customer form save is checked: the save's argument schema, then the fields it stores. */
const checkImportRows = (args: Record<string, any>, businessCountry: string) =>
  checkRows(args as ImportRequest, IMPORT_FIELDS, customersSchemas["customers.upsertCustomer"], (values) =>
    customerFields(values, { businessCountry }),
  );

/** customers.getImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getImportPreview = defineHandler("customers.getImportPreview", async ({ session, args }) => {
  const { records, errors } = await checkImportRows(args, session.businessCountry);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
});

/**
 * customers.importCustomers: creates every row as a customer in one write
 * transaction, or none (runImport). Each customer gets its own History entry,
 * and one more entry stands for the import: undoing that one undoes them all.
 */
const importCustomers = defineHandler("customers.importCustomers", async ({ pool, session, args }) => {
  return await runImport(
    { pool, session, args },
    {
      entityType: "customer_import",
      check: () => checkImportRows(args, session.businessCountry),
      write: async (tx, fields) => (await insertCustomer({ db: tx, session, args }, fields)).publicId,
    },
  );
});

export const customerHandlers = {
  "customers.getImportPreview": getImportPreview,
  "customers.importCustomers": importCustomers,
  "customers.listCustomers": listCustomers,
  "customers.getCustomer": getCustomer,
  "customers.getCreditStatus": getCreditStatus,
  "customers.upsertCustomer": upsertCustomer,
  "customers.deleteCustomer": deleteCustomer,
  "customers.updateCustomerAvatar": updateCustomerAvatar,
} satisfies RpcTable<RpcHandler>;

