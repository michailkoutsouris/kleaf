import { customType, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * The business file's tables in Drizzle's SQLite dialect (ADR-0002), ported
 * module by module from the Postgres schema in ../db/schema.ts. Each table keeps
 * its Postgres name, columns and indexes; only the types change:
 *  - numeric money/rate/quantity -> REAL through money()/rate()/quantity(),
 *    which round on save;
 *  - bigint epoch-ms -> INTEGER; boolean -> INTEGER (boolean mode);
 *  - jsonb -> JSON text.
 * Column names are snake_case through `casing: "snake_case"`.
 */

/** Round half away from zero to `decimals` places, on the decimal digits a number prints as. */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) {
    throw new TypeError(`Cannot store a non-finite number (${value}) in a rounded column`);
  }
  // Shift through the exponent rather than multiplying, so 1.005 rounds to 1.01.
  const [mantissa, exponent = "0"] = String(Math.abs(value)).split("e");
  const shifted = Math.round(Number(`${mantissa}e${Number(exponent) + decimals}`));
  if (shifted === 0) return 0;
  return Math.sign(value) * Number(`${shifted}e-${decimals}`);
}

const roundedReal = (decimals: number) =>
  customType<{ data: number; driverData: number }>({
    dataType: () => "real",
    toDriver: (value) => roundTo(Number(value), decimals),
  });

/** Money: REAL, rounded to 2 decimals on save. */
export const money = roundedReal(2);
/** Rates and percentages: REAL, rounded to 4 decimals on save. */
export const rate = roundedReal(4);
/** Quantities: REAL, rounded to 3 decimals on save. */
export const quantity = roundedReal(3);

// ── shared column builders (fresh instances per table) ─────────────────────
const pk = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const timestamps = () => ({
  createdAt: integer().notNull(),
  updatedAt: integer(),
});

const orgTimestamps = () => ({
  organizationId: text().notNull(),
  ...timestamps(),
});

const syncState = () => ({
  syncId: text(),
  version: integer().notNull().default(1),
  updatedByUserId: text(),
  deletedAt: integer(),
  deletedByUserId: text(),
});

const bool = () => integer({ mode: "boolean" });

// ── customers ───────────────────────────────────────────────────────────────

export const customers = sqliteTable(
  "customers",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    customerType: text(),
    fullName: text().notNull(),
    companyName: text(),
    taxId: text(),
    taxOffice: text(),
    email: text(),
    phone: text(),
    countryCode: text(),
    address: text(),
    city: text(),
    postalCode: text(),
    country: text(),
    customerSince: text(),
    lastPurchaseDate: text(),
    totalPurchases: money(),
    totalVisits: real(),
    averagePurchaseValue: money(),
    customerSegment: text(),
    preferredContactMethod: text(),
    marketingConsent: bool(),
    avatarKey: text(),
    notes: text(),
    isActive: bool(),
    priceListId: text(), // PLS- publicId (FK-by-publicId)
    creditLimit: money(),
    createdByUserId: text(),
  },
  (t) => [
    index("customers_org").on(t.organizationId),
    uniqueIndex("customers_public").on(t.organizationId, t.publicId),
    index("customers_full_name").on(t.organizationId, t.fullName),
    index("customers_email").on(t.organizationId, t.email),
  ],
);

export type Customer = typeof customers.$inferSelect;

// The customer handlers also read these two tables. Their own handlers move
// here with "Price lists on SQLite" and "Customer sales and receivables on SQLite".

export const priceLists = sqliteTable(
  "price_lists",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // PLS-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    adjustmentPercent: rate(),
    notes: text(),
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("price_lists_org").on(t.organizationId),
    uniqueIndex("price_lists_public").on(t.organizationId, t.publicId),
  ],
);

export const customerSales = sqliteTable(
  "customer_sales",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    customerId: text(),
    customerPublicId: text(),
    saleDate: text(),
    amount: money(),
    paymentMethod: text(),
    paymentStatus: text(),
    paidAmount: money(),
    notes: text(),
  },
  (t) => [
    index("cust_sales_org").on(t.organizationId),
    uniqueIndex("cust_sales_public").on(t.organizationId, t.publicId),
    index("cust_sales_customer").on(t.customerId),
  ],
);

// ── business profile ────────────────────────────────────────────────────────

/**
 * The optional issuer details a business prints on its business documents:
 * one row per business file, absent until the owner first saves it.
 */
export const businessProfile = sqliteTable(
  "business_profile",
  {
    id: pk(),
    ...orgTimestamps(),
    version: integer().notNull().default(1),
    updatedByUserId: text(),
    companyName: text(),
    taxId: text(),
    taxOffice: text(),
    gemiNumber: text(),
    gemiOffice: text(),
    businessProfession: text(),
    street: text(),
    streetNumber: text(),
    city: text(),
    postalCode: text(),
    region: text(),
  },
  (t) => [uniqueIndex("business_profile_org").on(t.organizationId)],
);

export type BusinessProfile = typeof businessProfile.$inferSelect;

// ── History ─────────────────────────────────────────────────────────────────

export const activityLog = sqliteTable(
  "activity_log",
  {
    id: pk(),
    organizationId: text().notNull(),
    createdAt: integer().notNull(),
    // Always null in a business file: History shows the change source instead.
    actorUserId: text(),
    actorName: text(),
    // Where the change came from: "desktop", "browser" or "mcp:<agent name>".
    changeSource: text(),
    action: text().notNull(), // create | update | delete | reverse
    entityType: text().notNull(),
    entityPublicId: text(),
    entityLabel: text(),
    before: text({ mode: "json" }),
    after: text({ mode: "json" }),
    clientMutationId: text(),
    reversedAt: integer(),
    reversedByUserId: text(),
    reversalOfId: text(),
  },
  (t) => [
    index("activity_log_org").on(t.organizationId, t.createdAt),
    index("activity_log_entity").on(t.organizationId, t.entityType, t.entityPublicId),
    index("activity_log_actor").on(t.organizationId, t.actorUserId),
    uniqueIndex("activity_log_cmid").on(
      t.organizationId,
      t.clientMutationId,
      t.entityPublicId,
      t.action,
    ),
  ],
);

// ── idempotency receipts ────────────────────────────────────────────────────

export const mutationReceipts = sqliteTable(
  "mutation_receipts",
  {
    id: pk(),
    organizationId: text().notNull(),
    clientMutationId: text().notNull(),
    operationName: text().notNull().default("legacy"),
    requestHash: text(),
    status: text().notNull().default("completed"),
    claimedAt: integer(),
    completedAt: integer(),
    deviceId: text(),
    result: text({ mode: "json" }),
    touchedSyncIds: text({ mode: "json" }).$type<string[]>(),
    entityKinds: text({ mode: "json" }).$type<string[]>(),
    appliedAt: integer().notNull(),
  },
  (t) => [
    index("mutation_receipts_org_cmid").on(t.organizationId, t.clientMutationId),
    uniqueIndex("mutation_receipts_org_operation_cmid").on(
      t.organizationId,
      t.operationName,
      t.clientMutationId,
    ),
  ],
);
