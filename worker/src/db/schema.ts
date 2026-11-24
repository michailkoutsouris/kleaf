import {
  bigint,
  bigserial,
  boolean,
  doublePrecision,
  numeric,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * Business-domain tables — Drizzle / Neon Postgres port of convex/schema.ts
 * (all 54 tables).
 *
 * Conventions carried over from Convex:
 *  - `organizationId` scopes every business row to the active org.
 *  - `publicId` is the stable client-facing id (CUS-XXXXXXXX, …), unique per org.
 *  - sync state: syncId / version / updatedByUserId / deletedAt / deletedByUserId.
 *  - timestamps + epoch-ms time fields are bigint (Convex `Date.now()`); ms since
 *    epoch overflows int4, so int8/bigint is required.
 *  - monetary / decimal / quantity fields use doublePrecision() — exact float64
 *    parity with the values Convex stored.
 *  - v.any() / arrays / objects -> jsonb columns.
 *  - Convex `v.id("other")` foreign keys are plain text columns holding the
 *    referenced row's PUBLIC id (e.g. customerId = "CUS-..."), not the internal
 *    surrogate `id`. This matches the local-first publicId-centric model and
 *    avoids id-translation bugs. Indexed, not constrained, to preserve
 *    local-first/tombstone behavior. (Phase 8 maps Convex internal-id FKs ->
 *    publicId during the data transform.)
 *  - Former `_storage` ids become R2 object keys (*Key / *Keys).
 *
 * Column names are snake_case via the global `casing: "snake_case"` setting
 * (drizzle.config.ts + getDb), so property keys stay camelCase.
 */

// ── shared column builders (fresh instances per table) ─────────────────────
const pk = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

// epoch-ms time value
const ms = () => bigint({ mode: "number" });

const timestamps = () => ({
  createdAt: bigint({ mode: "number" }).notNull(),
  updatedAt: bigint({ mode: "number" }),
});

const orgTimestamps = () => ({
  organizationId: text().notNull(),
  ...timestamps(),
});

const syncState = () => ({
  syncId: text(),
  version: integer().notNull().default(1),
  updatedByUserId: text(),
  deletedAt: bigint({ mode: "number" }),
  deletedByUserId: text(),
});

// ── auth-adjacent / user-scoped ────────────────────────────────────────────

export const profiles = pgTable(
  "profiles",
  {
    id: pk(),
    userId: text().notNull(),
    theme: text(), // light | dark | system
    language: text(), // el | en
    borderRadius: text(), // rounded | sharp
    pinnedOperations: jsonb().$type<string[]>(),
    avatarKey: text(), // was avatarStorageId (-> R2 key)
    ...timestamps(),
    ...syncState(),
  },
  (t) => ({ byUserId: uniqueIndex("profiles_user").on(t.userId) }),
);

export const resetAttempts = pgTable(
  "reset_attempts",
  {
    id: pk(),
    email: text().notNull(),
    attemptedAt: ms().notNull(),
    ipAddress: text(),
  },
  (t) => ({
    byEmail: index("reset_attempts_email").on(t.email),
    byAttemptedAt: index("reset_attempts_attempted_at").on(t.attemptedAt),
  }),
);

export const userEvents = pgTable(
  "user_events",
  {
    id: pk(),
    userId: text().notNull(),
    organizationId: text(),
    sessionId: text(),
    type: text().notNull(), // session_revoked | role_changed | …
    severity: text().notNull(), // info | warning | destructive
    payload: jsonb(),
    createdAt: ms().notNull(),
    readAt: ms(),
    dismissedAt: ms(),
  },
  (t) => ({
    byUser: index("user_events_user").on(t.userId),
    byUserCreatedAt: index("user_events_user_created").on(
      t.userId,
      t.createdAt,
    ),
    byUserReadAt: index("user_events_user_read").on(t.userId, t.readAt),
  }),
);

// Append-only, payload-free invalidation feed. The database trigger installed
// by migration 0034 records every organization/user-scoped mutable table here
// in the same transaction as the originating write. Cursors are serialized as
// decimal strings at the HTTP boundary so bigint precision is never lost.
export const syncChanges = pgTable(
  "sync_changes",
  {
    cursor: bigserial({ mode: "bigint" }).primaryKey(),
    scopeType: text().notNull(), // organization | user
    scopeId: text().notNull(),
    transactionId: bigint({ mode: "bigint" }).notNull(),
    entityKind: text().notNull(),
    entityPublicId: text(),
    operation: text().notNull(), // insert | update | delete
    rowVersion: integer(),
    invalidationTags: jsonb().$type<string[]>().notNull(),
    actorUserId: text(),
    clientMutationId: text(),
    createdAt: bigint({ mode: "number" }).notNull(),
  },
  (t) => ({
    byScopeCursor: index("sync_changes_scope_cursor").on(
      t.scopeType,
      t.scopeId,
      t.cursor,
    ),
    byCreatedAt: index("sync_changes_created_at").on(t.createdAt),
  }),
);

// Durable outbox for external effects. It intentionally stores coordination
// metadata only—never provider payloads, credentials, tokens, or business PII.
export const externalIntents = pgTable(
  "external_intents",
  {
    id: pk(),
    scopeType: text().notNull(), // organization | user
    scopeId: text().notNull(),
    operation: text().notNull(),
    provider: text().notNull(),
    idempotencyKey: text().notNull(),
    status: text().notNull(), // requested | pending | confirmed | failed | unknown_reconcile
    requestHash: text().notNull(),
    providerIdempotencyKey: text().notNull(),
    providerRequestId: text(),
    providerResultId: text(),
    actorUserId: text(),
    leaseOwner: text(),
    leaseExpiresAt: bigint({ mode: "number" }),
    attempts: integer().notNull().default(0),
    version: integer().notNull().default(1),
    lastErrorCode: text(),
    createdAt: bigint({ mode: "number" }).notNull(),
    updatedAt: bigint({ mode: "number" }).notNull(),
  },
  (t) => ({
    byIdentity: uniqueIndex("external_intents_identity").on(
      t.scopeType,
      t.scopeId,
      t.provider,
      t.operation,
      t.idempotencyKey,
    ),
    byStatus: index("external_intents_status").on(t.status, t.updatedAt),
    byLease: index("external_intents_lease").on(t.leaseExpiresAt),
  }),
);

// ── org settings / generic ─────────────────────────────────────────────────

export const settings = pgTable(
  "settings",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    baseRegisterAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    currency: text(),
    data: jsonb(),
  },
  (t) => ({ byOrg: uniqueIndex("settings_org").on(t.organizationId) }),
);

// The optional issuer details printed on business documents (one row per
// organization). Mirrors business_profile in ../local/schema.ts.
export const businessProfile = pgTable(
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
  (t) => ({ byOrg: uniqueIndex("business_profile_org").on(t.organizationId) }),
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    name: text().notNull(),
    taxId: text(),
    phone: text(),
    email: text(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("suppliers_org").on(t.organizationId),
    byName: index("suppliers_name").on(t.organizationId, t.name),
  }),
);

export const bills = pgTable(
  "bills",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    supplierId: text(),
    date: text(),
    amount: numeric({ mode: "number", precision: 14, scale: 2 }),
    paidAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    status: text(), // unpaid | partially_paid | paid
    notes: text(),
  },
  (t) => ({
    byOrg: index("bills_org").on(t.organizationId),
    bySupplier: index("bills_supplier").on(t.supplierId),
    byDate: index("bills_date").on(t.organizationId, t.date),
  }),
);

// ── products & services ─────────────────────────────────────────────────────

export const productServiceTemplates = pgTable(
  "product_service_templates",
  {
    id: pk(),
    publicId: text().notNull(),
    // NULL = global seed template visible to every org; non-null = an org's
    // custom ("manual") template, invisible to other tenants.
    organizationId: text(),
    ...syncState(),
    categoryCode: text().notNull(),
    categoryLabel: text().notNull(),
    templateName: text().notNull(),
    sectorCode: text(),
    sectorLabel: text(),
    itemType: text(),
    vatRate: numeric({ mode: "number", precision: 7, scale: 4 }),
    unitLabel: text(),
    isCustom: boolean(),
    isActive: boolean(),
    description: text(),
    ...timestamps(),
  },
  (t) => ({
    byPublicId: uniqueIndex("pst_public").on(t.publicId),
    byOrg: index("pst_org").on(t.organizationId),
    byCategoryCode: index("pst_category").on(t.categoryCode),
    byTemplateName: index("pst_name").on(t.templateName),
  }),
);

export const productsServices = pgTable(
  "products_services",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    templateId: text(),
    templatePublicId: text().notNull(),
    customName: text().notNull(),
    defaultPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    vatRate: numeric({ mode: "number", precision: 7, scale: 4 }),
    itemType: text(),
    unitLabel: text(),
    locationId: text(), // LOC- publicId; mandatory on create (zod)
    linkedInventoryItemId: text(),
    linkedInventoryItemPublicId: text(),
    isMadeInHouse: boolean(),
    isActive: boolean(),
    isPotentialSale: boolean(),
    appointmentDurationMinutes: integer(),
    bookableOnline: boolean(),
    notes: text(),
    categoryCode: text(),
    categoryLabel: text(),
    templateName: text(),
  },
  (t) => ({
    byOrg: index("ps_org").on(t.organizationId),
    byPublicId: uniqueIndex("ps_public").on(t.organizationId, t.publicId),
    byTemplateId: index("ps_template").on(t.templateId),
    byTemplatePublicId: index("ps_template_public").on(
      t.organizationId,
      t.templatePublicId,
    ),
    byLinkedItem: index("ps_linked_item").on(t.linkedInventoryItemId),
  }),
);

// ── customers / personnel ───────────────────────────────────────────────────

export const customers = pgTable(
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
    totalPurchases: numeric({ mode: "number", precision: 14, scale: 2 }),
    totalVisits: doublePrecision(),
    averagePurchaseValue: numeric({ mode: "number", precision: 14, scale: 2 }),
    customerSegment: text(),
    preferredContactMethod: text(),
    marketingConsent: boolean(),
    avatarKey: text(),
    notes: text(),
    isActive: boolean(),
    // Sales-cycle controls (Tier 1): optional PLS- price list assignment and a
    // soft credit ceiling (warn-only — sales are never blocked by it).
    priceListId: text(), // PLS- publicId (FK-by-publicId)
    creditLimit: numeric({ mode: "number", precision: 14, scale: 2 }),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("customers_org").on(t.organizationId),
    byPublicId: uniqueIndex("customers_public").on(
      t.organizationId,
      t.publicId,
    ),
    byFullName: index("customers_full_name").on(t.organizationId, t.fullName),
    byEmail: index("customers_email").on(t.organizationId, t.email),
  }),
);

// CRM-lite (Tier 2 #4): sales leads with a fixed pipeline
// (new → contacted → offer → won | lost), a value estimate, an optional link
// to the customer they became, a next-follow-up date (feeds the
// 'followups_due' alert digest), and a per-lead activity timeline.
export const leads = pgTable(
  "leads",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LED-XXXXXXXX
    ...syncState(),
    title: text().notNull(), // what the deal is, e.g. "Fleet service contract"
    contactName: text(),
    companyName: text(),
    phone: text(),
    email: text(),
    source: text(), // referral | phone | walk_in | website | other
    stage: text().notNull(), // new | contacted | offer | won | lost
    valueEstimate: numeric({ mode: "number", precision: 14, scale: 2 }),
    customerPublicId: text(), // CUS- once converted/linked
    quotePublicId: text(), // QUO- when an offer went out
    nextFollowUpAt: text(), // YYYY-MM-DD
    wonAt: bigint({ mode: "number" }),
    lostAt: bigint({ mode: "number" }),
    lostReason: text(),
    notes: text(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("leads_org").on(t.organizationId),
    byPublicId: uniqueIndex("leads_public").on(t.organizationId, t.publicId),
    byStage: index("leads_stage").on(t.organizationId, t.stage),
    byFollowUp: index("leads_followup").on(t.organizationId, t.nextFollowUpAt),
  }),
);

export const leadActivities = pgTable(
  "lead_activities",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LDA-XXXXXXXX
    ...syncState(),
    leadPublicId: text().notNull(),
    kind: text().notNull(), // note | call | email | meeting | stage_change
    body: text(),
    happenedAt: bigint({ mode: "number" }).notNull(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("lead_act_org").on(t.organizationId),
    byPublicId: uniqueIndex("lead_act_public").on(t.organizationId, t.publicId),
    byLead: index("lead_act_lead").on(t.organizationId, t.leadPublicId),
  }),
);

export type Lead = typeof leads.$inferSelect;
export type LeadActivity = typeof leadActivities.$inferSelect;

// Personnel hours capture (Tier 2, ΕΡΓΑΝΗ-ready). One row per worked shift;
// hours are computed server-side from start/end minus the break. Payroll
// itself is a NON-GOAL — this exports to the accountant (accountant.getExport
// hours CSV), it does not calculate pay.
export const workShifts = pgTable(
  "work_shifts",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // WSH-XXXXXXXX
    ...syncState(),
    personnelPublicId: text().notNull(), // PER-
    date: text().notNull(), // YYYY-MM-DD
    startTime: text().notNull(), // HH:MM
    endTime: text().notNull(), // HH:MM (may be past midnight → next day)
    breakMinutes: integer(),
    hours: doublePrecision().notNull(), // computed, 2dp
    notes: text(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("work_shifts_org").on(t.organizationId),
    byPublicId: uniqueIndex("work_shifts_public").on(t.organizationId, t.publicId),
    byPerson: index("work_shifts_person").on(t.organizationId, t.personnelPublicId, t.date),
    byDate: index("work_shifts_date").on(t.organizationId, t.date),
  }),
);

export type WorkShift = typeof workShifts.$inferSelect;

// Customer-specific pricing (Tier 1). A price list is assigned to customers
// (customers.priceListId) and resolves a unit price for any catalog item:
//   1. the price_list_items row for that item with the highest minQuantity ≤ qty
//      (quantity breaks: rows per (item, minQuantity) tier), else
//   2. the item's defaultPrice adjusted by adjustmentPercent (e.g. -10 = 10%
//      discount on everything), else the plain defaultPrice.
export const priceLists = pgTable(
  "price_lists",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // PLS-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    // Percentage applied to defaultPrice for items WITHOUT a specific tier:
    // negative = discount, positive = markup, 0/null = list price unchanged.
    adjustmentPercent: numeric({ mode: "number", precision: 7, scale: 4 }),
    notes: text(),
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("price_lists_org").on(t.organizationId),
    byPublicId: uniqueIndex("price_lists_public").on(t.organizationId, t.publicId),
  }),
);

export const priceListItems = pgTable(
  "price_list_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // PLI-XXXXXXXX
    ...syncState(),
    priceListPublicId: text().notNull(), // PLS-
    catalogItemPublicId: text().notNull(), // PSV- (products_services)
    // Tier floor: this price applies when quantity >= minQuantity. A plain
    // per-item price is simply the minQuantity=1 tier.
    minQuantity: doublePrecision().notNull(),
    unitPrice: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
  },
  (t) => ({
    byOrg: index("pli_org").on(t.organizationId),
    byPublicId: uniqueIndex("pli_public").on(t.organizationId, t.publicId),
    byList: index("pli_list").on(t.priceListPublicId),
    byListItem: index("pli_list_item").on(t.priceListPublicId, t.catalogItemPublicId),
  }),
);

export type PriceList = typeof priceLists.$inferSelect;
export type PriceListItem = typeof priceListItems.$inferSelect;

export const personnel = pgTable(
  "personnel",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    fullName: text().notNull(),
    preferredName: text(),
    officialTitleUri: text().notNull(),
    officialTitleCode: text().notNull(),
    officialTitleLabelEn: text().notNull(),
    officialTitleLabelEl: text().notNull(),
    iscoCode: text().notNull(),
    iscoGroup: text(),
    department: text(),
    workLocation: text(), // legacy free text; superseded by locationId
    locationId: text(), // LOC- publicId; mandatory on create (zod)
    employmentType: text().notNull(),
    employmentStatus: text().notNull(),
    startDate: text(),
    endDate: text(),
    weeklyHours: doublePrecision(),
    workingHours: jsonb().$type<
      Record<
        string,
        {
          enabled: boolean;
          start: string;
          end: string;
          breakStart?: string | null;
          breakEnd?: string | null;
        }
      >
    >(),
    bookableServiceIds: jsonb().$type<string[]>(),
    bookableServiceOverrides: jsonb().$type<
      Record<
        string,
        {
          durationMinutes?: number | null;
          price?: number | null;
        }
      >
    >(),
    calendarColor: text(),
    payType: text(),
    salaryAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    hourlyRate: numeric({ mode: "number", precision: 14, scale: 2 }),
    email: text(),
    phone: text(),
    taxId: text(),
    socialInsuranceNumber: text(),
    emergencyContactName: text(),
    emergencyContactPhone: text(),
    notes: text(),
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("personnel_org").on(t.organizationId),
    byPublicId: uniqueIndex("personnel_public").on(
      t.organizationId,
      t.publicId,
    ),
    byFullName: index("personnel_full_name").on(t.organizationId, t.fullName),
    byStatus: index("personnel_status").on(
      t.organizationId,
      t.employmentStatus,
    ),
    byTitleCode: index("personnel_title").on(
      t.organizationId,
      t.officialTitleCode,
    ),
  }),
);

// ── sales / register / customer sales ───────────────────────────────────────

export const sales = pgTable(
  "sales",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    customerId: text(),
    date: text(),
    posAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    totalAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    registerAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
  },
  (t) => ({
    byOrg: index("sales_org").on(t.organizationId),
    byCustomer: index("sales_customer").on(t.customerId),
    byDate: index("sales_date").on(t.organizationId, t.date),
  }),
);

export const registerClosures = pgTable(
  "register_closures",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    publicId: text().notNull(),
    date: text().notNull(),
    locationId: text(), // LOC- publicId (register's store); mandatory on create (zod)
    openingCash: numeric({ mode: "number", precision: 14, scale: 2 }),
    cashSales: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    cardSales: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    totalSales: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    closingCash: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("reg_closures_org").on(t.organizationId),
    byPublicId: uniqueIndex("reg_closures_public").on(
      t.organizationId,
      t.publicId,
    ),
    bySyncId: index("reg_closures_sync").on(t.organizationId, t.syncId),
    byDate: index("reg_closures_date").on(t.organizationId, t.date),
    // One live closure per LOCATION per day (each store/register closes its
    // own Z daily), enforced by the DB — the handler check alone can race
    // under concurrent submits. Legacy rows with NULL location_id don't
    // collide (Postgres treats NULLs as distinct); new rows always carry a
    // location (zod mandatory-on-create).
    byOrgDateLocationLive: uniqueIndex("reg_closures_org_date_loc_live")
      .on(t.organizationId, t.date, t.locationId)
      .where(sql`deleted_at is null`),
  }),
);

export const customerSales = pgTable(
  "customer_sales",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    customerId: text(),
    customerPublicId: text(),
    saleDate: text(),
    amount: numeric({ mode: "number", precision: 14, scale: 2 }),
    paymentMethod: text(),
    // Receivables: 'paid' (default) | 'partial' | 'unpaid'. paidAmount tracks
    // partial payments; outstanding = amount - paidAmount.
    paymentStatus: text(),
    paidAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    notes: text(),
  },
  (t) => ({
    byOrg: index("cust_sales_org").on(t.organizationId),
    byPublicId: uniqueIndex("cust_sales_public").on(
      t.organizationId,
      t.publicId,
    ),
    byCustomer: index("cust_sales_customer").on(t.customerId),
  }),
);

export const customerSaleItems = pgTable(
  "customer_sale_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    customerSaleId: text().notNull(),
    productServiceId: text(),
    productServicePublicId: text(),
    templatePublicId: text(),
    quantity: doublePrecision(),
    unitPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    discountAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    lineTotal: numeric({ mode: "number", precision: 14, scale: 2 }),
    vatRate: numeric({ mode: "number", precision: 7, scale: 4 }),
    notes: text(),
    name: text(),
    unitLabel: text(),
    categoryCode: text(),
    categoryLabel: text(),
  },
  (t) => ({
    byOrg: index("csi_org").on(t.organizationId),
    byPublicId: uniqueIndex("csi_public").on(t.organizationId, t.publicId),
    bySale: index("csi_sale").on(t.customerSaleId),
    byProductService: index("csi_ps").on(t.productServiceId),
  }),
);

export const customerSaleItemStockImpacts = pgTable(
  "customer_sale_item_stock_impacts",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    customerSaleId: text().notNull(),
    customerSaleItemId: text().notNull(),
    inventoryItemId: text().notNull(),
    quantityConsumed: doublePrecision().notNull(),
    impactSource: text().notNull(),
    sourceProductServiceId: text(),
    sourceProductServicePublicId: text(),
    stockMovementId: text(),
    stockReversalMovementId: text(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("csisi_org").on(t.organizationId),
    byPublicId: uniqueIndex("csisi_public").on(t.organizationId, t.publicId),
    bySale: index("csisi_sale").on(t.customerSaleId),
    bySaleItem: index("csisi_sale_item").on(t.customerSaleItemId),
    byItem: index("csisi_item").on(t.inventoryItemId),
  }),
);

// ── bookings / accommodation / tax ──────────────────────────────────────────

export const bookings = pgTable(
  "bookings",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    platform: text(),
    platformBookingId: text(),
    platformConfirmationCode: text(),
    propertyName: text(),
    listingName: text(),
    guestName: text(),
    guestEmail: text(),
    guestPhone: text(),
    guestTaxId: text(),
    guestCountry: text(),
    checkInDate: text(),
    checkOutDate: text(),
    numGuests: doublePrecision(),
    numNights: doublePrecision(),
    totalPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    currency: text(),
    netAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    environmentTax: numeric({ mode: "number", precision: 14, scale: 2 }),
    guestServiceFee: numeric({ mode: "number", precision: 14, scale: 2 }),
    hostServiceFee: numeric({ mode: "number", precision: 14, scale: 2 }),
    grossRevenue: numeric({ mode: "number", precision: 14, scale: 2 }),
    bookingStatus: text(),
    bookingDate: text(),
    taxSubmitted: boolean(),
    taxSubmissionId: text(),
    taxSubmittedAt: ms(),
    mydataIncomeSubmitted: boolean(),
    mydataTaxSubmitted: boolean(),
    syncedAt: ms(),
    rawPayload: jsonb(),
  },
  (t) => ({
    byOrg: index("bookings_org").on(t.organizationId),
    byPublicId: uniqueIndex("bookings_public").on(
      t.organizationId,
      t.publicId,
    ),
    byPlatformBookingId: index("bookings_platform_booking").on(
      t.organizationId,
      t.platformBookingId,
    ),
    byConfirmationCode: index("bookings_confirmation").on(
      t.organizationId,
      t.platformConfirmationCode,
    ),
    byCheckIn: index("bookings_checkin").on(t.organizationId, t.checkInDate),
  }),
);

export const bookingDocuments = pgTable(
  "booking_documents",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    bookingId: text().notNull(),
    documentType: text().notNull(),
    storageKey: text(), // was storageId (-> R2 key)
    fileName: text(),
    fileSize: doublePrecision(),
    mimeType: text(),
  },
  (t) => ({
    byOrg: index("booking_docs_org").on(t.organizationId),
    byBooking: index("booking_docs_booking").on(t.bookingId),
  }),
);

export const accommodationConfig = pgTable(
  "accommodation_config",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    businessName: text(),
    vatNumber: text(),
    doy: text(),
    profession: text(),
    address: text(),
    environmentTax: numeric({ mode: "number", precision: 14, scale: 2 }),
    data: jsonb(),
  },
  (t) => ({ byOrg: index("accommodation_org").on(t.organizationId) }),
);

export const taxSubmissions = pgTable(
  "tax_submissions",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    bookingId: text(),
    mydataMark: text(),
    mydataUid: text(),
    status: text(),
    payload: jsonb(),
  },
  (t) => ({
    byOrg: index("tax_sub_org").on(t.organizationId),
    byBooking: index("tax_sub_booking").on(t.bookingId),
    byMark: index("tax_sub_mark").on(t.mydataMark),
  }),
);

export const mydataSubmissions = pgTable(
  "mydata_submissions",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    bookingId: text(),
    mydataMark: text(),
    mydataUid: text(),
    mydataAuthCode: text(),
    submissionStatus: text(),
    payload: jsonb(),
  },
  (t) => ({
    byOrg: index("mydata_sub_org").on(t.organizationId),
    byBooking: index("mydata_sub_booking").on(t.bookingId),
    byStatus: index("mydata_sub_status").on(t.submissionStatus),
  }),
);

// ── myDATA transmission (invoices → ΑΑΔΕ, compliance track P2) ──────────────

// Per-org AADE ERP-channel credentials (aade-user-id + subscription key from
// the taxpayer's myDATA account). One row per org; the subscription key is
// never returned to the client in full (masked handlers).
export const mydataCredentials = pgTable(
  "mydata_credentials",
  {
    id: pk(),
    organizationId: text().notNull(),
    aadeUserId: text().notNull(),
    subscriptionKey: text().notNull(),
    // "sandbox" (mydataapidev.aade.gr) or "production" (mydatapi.aade.gr).
    environment: text().notNull(),
    createdAt: bigint({ mode: "number" }).notNull(),
    updatedAt: bigint({ mode: "number" }),
    updatedByUserId: text(),
  },
  (t) => ({
    byOrg: uniqueIndex("mydata_credentials_org").on(t.organizationId),
  }),
);

// Append-only audit of every transmission attempt (send + cancel), success or
// failure — raw request/response retained for reconciliation and debugging.
export const mydataTransmissions = pgTable(
  "mydata_transmissions",
  {
    id: pk(),
    organizationId: text().notNull(),
    invoicePublicId: text().notNull(),
    direction: text().notNull(), // "send" | "cancel"
    status: text().notNull(), // "success" | "failed"
    environment: text(),
    mark: text(),
    uid: text(),
    qrUrl: text(),
    errorMessage: text(),
    requestPayload: text(),
    responsePayload: text(),
    createdAt: bigint({ mode: "number" }).notNull(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("mydata_tx_org").on(t.organizationId),
    byInvoice: index("mydata_tx_invoice").on(
      t.organizationId,
      t.invoicePublicId,
    ),
  }),
);

// ── Quotes / προσφορές (Tier 1) — non-fiscal sales offers ───────────────────
// A quote is NOT a fiscal document (no myDATA/series): draft → sent →
// accepted/declined, expires past validUntil. Accepting converts it to a
// customer sale (acceptedSalePublicId links the two).
export const quotes = pgTable(
  "quotes",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    customerPublicId: text(),
    // "draft" | "sent" | "accepted" | "declined"
    status: text().notNull(),
    issueDate: text(),
    validUntil: text(),
    currency: text(),
    subtotal: numeric({ mode: "number", precision: 14, scale: 2 }),
    vatAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    discountAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    total: numeric({ mode: "number", precision: 14, scale: 2 }),
    notes: text(),
    // Set when the quote is accepted → the customer sale it produced.
    acceptedSalePublicId: text(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("quotes_org").on(t.organizationId),
    byPublicId: uniqueIndex("quotes_public").on(t.organizationId, t.publicId),
    byCustomer: index("quotes_customer").on(t.organizationId, t.customerPublicId),
  }),
);

export const quoteItems = pgTable(
  "quote_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    quotePublicId: text().notNull(),
    catalogItemPublicId: text(),
    name: text().notNull(),
    quantity: doublePrecision().notNull(),
    unitPrice: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    discountAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    vatRate: numeric({ mode: "number", precision: 6, scale: 2 }),
    lineTotal: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("quote_items_org").on(t.organizationId),
    byPublicId: uniqueIndex("quote_items_public").on(t.organizationId, t.publicId),
    byQuote: index("quote_items_quote").on(t.quotePublicId),
  }),
);

// ── ψηφιακό πελατολόγιο (AADE digital client registry, compliance P5) ───────
// Real-time log of vehicle entries at the premises (συνεργεία, ενοικιάσεις,
// πλυντήρια, πάρκινγκ — Α.1122/2024 κ.ε., fines live since 1.7.2025). Rows are
// auto-created from repair orders / rentals and can be added manually; the
// exit closes them. dcl* columns hold the AADE transmission state.
export const clientRegistryEntries = pgTable(
  "client_registry_entries",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    vehiclePlate: text().notNull(),
    vehiclePublicId: text(),
    customerPublicId: text(),
    // "service" | "rental" | "wash" | "parking" | "other"
    entryType: text().notNull(),
    enteredAt: bigint({ mode: "number" }).notNull(),
    exitedAt: bigint({ mode: "number" }),
    // Auto-created rows: the business record that triggered the entry.
    relatedEntityType: text(), // "repair_order" | "rental_agreement"
    relatedPublicId: text(),
    // Cross-check link to the issued receipt/invoice.
    invoicePublicId: text(),
    notes: text(),
    // AADE digital-clientele transmission state.
    dclStatus: text(), // null | "submitted" | "failed"
    dclId: text(),
    dclError: text(),
    dclSubmittedAt: bigint({ mode: "number" }),
  },
  (t) => ({
    byOrg: index("client_registry_org").on(t.organizationId),
    byPublicId: uniqueIndex("client_registry_public").on(
      t.organizationId,
      t.publicId,
    ),
    byPlate: index("client_registry_plate").on(
      t.organizationId,
      t.vehiclePlate,
    ),
    byRelated: index("client_registry_related").on(
      t.organizationId,
      t.relatedEntityType,
      t.relatedPublicId,
    ),
  }),
);

// ── platform credentials / sync (external side-effects) ─────────────────────

export const platformCredentials = pgTable(
  "platform_credentials",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    publicId: text().notNull(),
    platform: text().notNull(),
    externalAccountId: text(),
    accountEmail: text(),
    accessToken: text(),
    refreshToken: text(),
    tokenExpiresAt: ms(),
    gmailAccessToken: text(),
    gmailRefreshToken: text(),
    gmailSyncEnabled: boolean(),
    gmailLastSyncAt: ms(),
    gmailLastEmailDate: ms(),
    gmailSyncInterval: text(),
    isActive: boolean(),
    metadata: jsonb(),
  },
  (t) => ({
    byOrg: index("plat_cred_org").on(t.organizationId),
    byPublicId: uniqueIndex("plat_cred_public").on(
      t.organizationId,
      t.publicId,
    ),
    byPlatform: index("plat_cred_platform").on(t.organizationId, t.platform),
  }),
);

export const platformSyncLogs = pgTable(
  "platform_sync_logs",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    credentialId: text(),
    platform: text(),
    trigger: text(),
    status: text(),
    message: text(),
    payload: jsonb(),
  },
  (t) => ({
    byOrg: index("plat_sync_org").on(t.organizationId),
    byCredential: index("plat_sync_cred").on(t.credentialId),
  }),
);

export const platformWebhooks = pgTable(
  "platform_webhooks",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    credentialId: text(),
    platform: text().notNull(),
    webhookType: text(),
    webhookUrl: text(),
    webhookSecret: text(),
    platformWebhookId: text(),
    isActive: boolean(),
    metadata: jsonb(),
  },
  (t) => ({
    byOrg: index("plat_wh_org").on(t.organizationId),
    byCredential: index("plat_wh_cred").on(t.credentialId),
    byPlatform: index("plat_wh_platform").on(t.organizationId, t.platform),
    byProviderIdentity: uniqueIndex("plat_wh_provider_identity")
      .on(t.organizationId, t.platform, t.platformWebhookId)
      .where(sql`platform_webhook_id is not null`),
  }),
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    webhookId: text(),
    eventType: text(),
    platformEventId: text(),
    bookingId: text(),
    processed: boolean(),
    receivedAt: ms(),
    payload: jsonb(),
  },
  (t) => ({
    byOrg: index("wh_events_org").on(t.organizationId),
    byWebhook: index("wh_events_webhook").on(t.webhookId),
    byPlatformEventId: uniqueIndex("wh_events_platform_event")
      .on(t.organizationId, t.platformEventId)
      .where(sql`platform_event_id is not null`),
  }),
);

export const processedEmails = pgTable(
  "processed_emails",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    credentialId: text(),
    messageId: text().notNull(),
    threadId: text(),
    subject: text(),
    processedAt: ms().notNull(),
    payload: jsonb(),
  },
  (t) => ({
    byOrg: index("proc_emails_org").on(t.organizationId),
    byMessageId: uniqueIndex("proc_emails_message").on(
      t.organizationId,
      t.messageId,
    ),
    byCredential: index("proc_emails_cred").on(t.credentialId),
  }),
);

// ── inventory ───────────────────────────────────────────────────────────────

export const inventorySuppliers = pgTable(
  "inventory_suppliers",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    companyName: text().notNull(),
    tradeName: text(),
    taxId: text(),
    taxOffice: text(),
    phone: text(),
    mobile: text(),
    email: text(),
    website: text(),
    address: text(),
    city: text(),
    postalCode: text(),
    country: text(),
    paymentTerms: text(),
    paymentMethod: text(),
    supplierType: text(),
    creditLimit: numeric({ mode: "number", precision: 14, scale: 2 }),
    currency: text(),
    bankName: text(),
    bankIban: text(),
    rating: doublePrecision(),
    avatarKey: text(),
    notes: text(),
    isActive: boolean(),
  },
  (t) => ({
    byOrg: index("inv_sup_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_sup_public").on(t.organizationId, t.publicId),
    byCompanyName: index("inv_sup_company").on(
      t.organizationId,
      t.companyName,
    ),
  }),
);

export const inventorySupplierContacts = pgTable(
  "inventory_supplier_contacts",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    supplierId: text().notNull(),
    fullName: text().notNull(),
    role: text(),
    email: text(),
    phone: text(),
    mobile: text(),
    isPrimary: boolean(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("inv_sup_contact_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_sup_contact_public").on(
      t.organizationId,
      t.publicId,
    ),
    bySupplier: index("inv_sup_contact_supplier").on(t.supplierId),
  }),
);

export const inventoryCategories = pgTable(
  "inventory_categories",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    name: text().notNull(),
    slug: text(),
    description: text(),
    parentCategoryId: text(),
    sortOrder: integer(),
    isActive: boolean(),
  },
  (t) => ({
    byOrg: index("inv_cat_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_cat_public").on(t.organizationId, t.publicId),
    byName: index("inv_cat_name").on(t.organizationId, t.name),
  }),
);

// Physical business locations (warehouse / store / office / garage / site).
// Referenced (by publicId, per the FK convention) from every entity with a
// physical footprint — the field is mandatory on create for those entities.
export const locations = pgTable(
  "locations",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LOC-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    code: text(), // short internal code, e.g. "ATH-01"
    type: text().notNull(), // warehouse | store | office | garage | site | other
    address: text(),
    city: text(),
    postalCode: text(),
    region: text(),
    country: text(),
    phone: text(),
    email: text(),
    notes: text(),
    isDefault: boolean(),
    isActive: boolean(),
  },
  (t) => ({
    byOrg: index("locations_org").on(t.organizationId),
    byPublicId: uniqueIndex("locations_public").on(t.organizationId, t.publicId),
    byName: index("locations_name").on(t.organizationId, t.name),
  }),
);

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    sku: text().notNull(),
    barcode: text(),
    barcodeType: text(),
    itemName: text().notNull(),
    itemNameEn: text(),
    itemDescription: text(),
    categoryId: text(),
    primarySupplierId: text(),
    locationId: text(), // LOC- publicId; mandatory on create (zod), nullable for legacy rows
    unitOfMeasure: text(),
    costPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    retailPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    wholesalePrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    currentStock: doublePrecision(),
    reservedStock: doublePrecision(),
    minimumStock: doublePrecision(),
    reorderQuantity: doublePrecision(),
    warehouseLocation: text(),
    weightKg: doublePrecision(),
    trackStock: boolean(),
    allowNegativeStock: boolean(),
    storageNotes: text(),
    // Unit tracking (Tier 1): null (none) | 'serial' | 'lot'. Settable only
    // while currentStock is 0 — tracked stock must enter through movements
    // that carry serial/lot detail (strict; see routes/tracking.ts).
    trackingMode: text(),
    // Default warranty granted when a serial is sold (months); copied onto
    // the serial row at sale time as a concrete warrantyUntil date.
    warrantyMonths: integer(),
    isActive: boolean(),
  },
  (t) => ({
    byOrg: index("inv_items_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_items_public").on(
      t.organizationId,
      t.publicId,
    ),
    bySku: index("inv_items_sku").on(t.organizationId, t.sku),
    byCategory: index("inv_items_category").on(t.categoryId),
  }),
);

export const inventoryItemSuppliers = pgTable(
  "inventory_item_suppliers",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    publicId: text().notNull(),
    inventoryItemId: text().notNull(),
    supplierId: text().notNull(),
    supplierSku: text(),
    costPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    leadTimeDays: doublePrecision(),
    minimumOrderQty: doublePrecision(),
    isPrimary: boolean(),
  },
  (t) => ({
    byOrg: index("inv_item_sup_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_item_sup_public").on(
      t.organizationId,
      t.publicId,
    ),
    byItem: index("inv_item_sup_item").on(t.inventoryItemId),
    bySupplier: index("inv_item_sup_supplier").on(t.supplierId),
  }),
);

export const inventoryStockMovements = pgTable(
  "inventory_stock_movements",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    inventoryItemId: text().notNull(),
    movementType: text().notNull(),
    quantity: doublePrecision().notNull(),
    stockBefore: doublePrecision(),
    stockAfter: doublePrecision(),
    unitCost: numeric({ mode: "number", precision: 14, scale: 2 }),
    referenceType: text(),
    referenceId: text(),
    batchNumber: text(),
    expiryDate: text(),
    // Serial/lot allocations this movement carried, for tracked items:
    // { serials: string[] } or { lots: [{ lotNumber, quantity, expiryDate? }] }.
    // Written by routes/tracking.ts; reversals invert exactly this detail.
    trackingDetail: jsonb(),
    notes: text(),
    performedByUserId: text(),
  },
  (t) => ({
    byOrg: index("inv_mov_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_mov_public").on(t.organizationId, t.publicId),
    byItem: index("inv_mov_item").on(t.inventoryItemId),
    byType: index("inv_mov_type").on(t.organizationId, t.movementType),
  }),
);

// Per-unit serial register (trackingMode='serial'). One row per physical
// unit; status lifecycle: in_stock -> sold | consumed (repair order) ->
// (reversal) in_stock. Warranty: warrantyUntil stamped at sale from the
// item's warrantyMonths.
export const inventorySerials = pgTable(
  "inventory_serials",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // SER-XXXXXXXX
    ...syncState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    serialNumber: text().notNull(),
    status: text().notNull(), // in_stock | sold | consumed | removed
    receivedAt: bigint({ mode: "number" }).notNull(),
    sourceType: text(), // purchase_order | manual | transfer
    sourceId: text(),
    soldAt: bigint({ mode: "number" }),
    soldRefType: text(), // customer_sale | repair_order | manual
    soldRefId: text(),
    warrantyMonths: integer(),
    warrantyUntil: text(), // YYYY-MM-DD, stamped at sale
    notes: text(),
  },
  (t) => ({
    byOrg: index("inv_serials_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_serials_public").on(t.organizationId, t.publicId),
    byItem: index("inv_serials_item").on(t.organizationId, t.inventoryItemId),
    // A serial number is unique per item while not soft-deleted.
    byNumber: uniqueIndex("inv_serials_number")
      .on(t.organizationId, t.inventoryItemId, t.serialNumber)
      .where(sql`deleted_at is null`),
    byStatus: index("inv_serials_status").on(t.organizationId, t.status),
  }),
);

// Lot/batch register (trackingMode='lot'). quantityRemaining is the live
// balance; FEFO picks the earliest expiry first. Expiring lots feed the
// 'expiring_lots' alert digest (routes/schedules.ts).
export const inventoryLots = pgTable(
  "inventory_lots",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LTN-XXXXXXXX
    ...syncState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    lotNumber: text().notNull(),
    expiryDate: text(), // YYYY-MM-DD (nullable: non-perishable batches)
    quantityReceived: doublePrecision().notNull(),
    quantityRemaining: doublePrecision().notNull(),
    receivedAt: bigint({ mode: "number" }).notNull(),
    sourceType: text(),
    sourceId: text(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("inv_lots_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_lots_public").on(t.organizationId, t.publicId),
    byItem: index("inv_lots_item").on(t.organizationId, t.inventoryItemId),
    byNumber: uniqueIndex("inv_lots_number")
      .on(t.organizationId, t.inventoryItemId, t.lotNumber)
      .where(sql`deleted_at is null`),
    byExpiry: index("inv_lots_expiry").on(t.organizationId, t.expiryDate),
  }),
);

export type InventorySerial = typeof inventorySerials.$inferSelect;
export type InventoryLot = typeof inventoryLots.$inferSelect;

export const inventoryStockCounts = pgTable(
  "inventory_stock_counts",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    publicId: text().notNull(),
    countNumber: text(),
    countType: text(),
    locationId: text(), // LOC- publicId (counted location); mandatory on create (zod)
    status: text(),
    scheduledAt: ms(),
    completedAt: ms(),
    notes: text(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("inv_count_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_count_public").on(
      t.organizationId,
      t.publicId,
    ),
    byStatus: index("inv_count_status").on(t.organizationId, t.status),
  }),
);

export const inventoryStockCountItems = pgTable(
  "inventory_stock_count_items",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    publicId: text().notNull(),
    stockCountId: text().notNull(),
    inventoryItemId: text().notNull(),
    expectedQuantity: doublePrecision(),
    countedQuantity: doublePrecision(),
    varianceQuantity: doublePrecision(),
    status: text(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("inv_count_item_org").on(t.organizationId),
    byPublicId: uniqueIndex("inv_count_item_public").on(
      t.organizationId,
      t.publicId,
    ),
    byCount: index("inv_count_item_count").on(t.stockCountId),
    byItem: index("inv_count_item_item").on(t.inventoryItemId),
  }),
);

export const productInventoryComponents = pgTable(
  "product_inventory_components",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    productServiceId: text().notNull(),
    inventoryItemId: text().notNull(),
    componentType: text(),
    quantityRequired: doublePrecision().notNull(),
    unitCost: numeric({ mode: "number", precision: 14, scale: 2 }),
    wastagePercent: numeric({ mode: "number", precision: 7, scale: 4 }),
    notes: text(),
  },
  (t) => ({
    byOrg: index("pic_org").on(t.organizationId),
    byPublicId: uniqueIndex("pic_public").on(t.organizationId, t.publicId),
    byProductService: index("pic_ps").on(t.productServiceId),
    byItem: index("pic_item").on(t.inventoryItemId),
  }),
);

export const productServiceSuppliers = pgTable(
  "product_service_suppliers",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    productServiceId: text().notNull(),
    supplierId: text().notNull(),
    supplierSku: text(),
    costPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    leadTimeDays: doublePrecision(),
    minimumOrderQty: doublePrecision(),
    isPrimary: boolean(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("pss_org").on(t.organizationId),
    byPublicId: uniqueIndex("pss_public").on(t.organizationId, t.publicId),
    byProductService: index("pss_ps").on(t.productServiceId),
    bySupplier: index("pss_supplier").on(t.supplierId),
  }),
);

export const productServiceBundleComponents = pgTable(
  "product_service_bundle_components",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    parentProductServiceId: text().notNull(),
    childProductServiceId: text().notNull(),
    quantityRequired: doublePrecision().notNull(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("psbc_org").on(t.organizationId),
    byPublicId: uniqueIndex("psbc_public").on(t.organizationId, t.publicId),
    byParent: index("psbc_parent").on(t.parentProductServiceId),
    byChild: index("psbc_child").on(t.childProductServiceId),
  }),
);

// ── invoices ────────────────────────────────────────────────────────────────

export const invoices = pgTable(
  "invoices",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    sourceType: text().notNull(),
    sourcePublicId: text().notNull(),
    sourceSalePublicId: text(),
    // Legal sequential numbering: per-org, per-series counter (Greek invoices
    // need an unbroken series+AA; the random publicId is NOT a document number).
    series: text(),
    sequenceNumber: integer(),
    documentNumber: text(),
    // Legal cancellation (ακύρωση): a numbered document is never deleted from
    // the series — reversing its creation stamps it cancelled instead.
    cancelledAt: bigint({ mode: "number" }),
    cancelledByUserId: text(),
    documentKind: text().notNull(),
    // myDATA document-type code (Α.1138/2020 annex, e.g. "1.1", "2.1", "5.1",
    // "11.1", "11.2", "11.4") — derived from documentKind + counterparty at
    // issue time; the transmission layer (P2) reads it verbatim.
    mydataDocType: text(),
    // Transmission state (P2). A document with a MARK is registered with ΑΑΔΕ:
    // it can only be cancelled (CancelInvoice), never edited or hard-deleted.
    mydataStatus: text(), // null | "submitted" | "cancelled" | "failed"
    mydataMark: text(),
    mydataUid: text(),
    mydataQrUrl: text(),
    mydataSubmittedAt: bigint({ mode: "number" }),
    mydataError: text(),
    // Delivery notes (δελτία αποστολής, kind "delivery_note"): transport data
    // — { vehiclePlate, loadingAddress, unloadingAddress, purpose,
    //     dispatchDate, dispatchTime, status, deliveredAt }.
    // status lifecycle: issued → in_transit → delivered.
    deliveryDetails: jsonb(),
    // Document emailing (Tier 1): when the PDF was last emailed and to whom.
    lastEmailedAt: bigint({ mode: "number" }),
    lastEmailedTo: text(),
    // Credit notes: the publicId of the invoice being credited (συσχετιζόμενο
    // πιστωτικό). Null for all non-credit documents.
    relatedInvoicePublicId: text(),
    template: text().notNull(),
    language: text().notNull(),
    issueDate: text().notNull(),
    dueDate: text(),
    currency: text().notNull(),
    paymentMethod: text(),
    issuerSnapshot: jsonb().notNull(),
    customerSnapshot: jsonb().notNull(),
    lineItems: jsonb().notNull(),
    totals: jsonb().notNull(),
    labels: jsonb().notNull(),
    sourceMetadata: jsonb(),
    notes: text(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("invoices_org").on(t.organizationId),
    byPublicId: uniqueIndex("invoices_public").on(
      t.organizationId,
      t.publicId,
    ),
    bySource: index("invoices_source").on(
      t.organizationId,
      t.sourceType,
      t.sourcePublicId,
    ),
    oneLiveDocumentPerSource: uniqueIndex("invoices_source_live")
      .on(t.organizationId, t.sourceType, t.sourcePublicId)
      .where(sql`deleted_at is null`),
    byIssueDate: index("invoices_issue_date").on(
      t.organizationId,
      t.issueDate,
    ),
    bySeriesNumber: uniqueIndex("invoices_series_number")
      .on(t.organizationId, t.series, t.sequenceNumber)
      .where(sql`series is not null`),
  }),
);

// Per-org, per-series document number counter. Allocation is a single atomic
// INSERT ... ON CONFLICT DO UPDATE ... RETURNING (safe on the HTTP driver).
export const invoiceSequences = pgTable(
  "invoice_sequences",
  {
    id: pk(),
    organizationId: text().notNull(),
    series: text().notNull(),
    lastNumber: integer().notNull(),
    createdAt: bigint({ mode: "number" }).notNull(),
    updatedAt: bigint({ mode: "number" }),
  },
  (t) => ({
    byOrgSeries: uniqueIndex("invoice_sequences_org_series").on(
      t.organizationId,
      t.series,
    ),
  }),
);

// Recurring expense templates (rent, utilities, subscriptions). No cron on
// Workers, so these don't auto-post: `nextDueDate` surfaces a reminder, and
// the user generates the actual bill (a canonical purchase order) on click,
// which advances nextDueDate by the cadence.
export const recurringExpenses = pgTable(
  "recurring_expenses",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    name: text().notNull(),
    supplierId: text(), // publicId of an inventory supplier (optional)
    amount: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    cadence: text().notNull(), // weekly | monthly | quarterly | yearly
    nextDueDate: text().notNull(), // ISO date (YYYY-MM-DD)
    isActive: boolean(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("recurring_expenses_org").on(t.organizationId),
    byPublicId: uniqueIndex("recurring_expenses_public").on(
      t.organizationId,
      t.publicId,
    ),
    byNextDue: index("recurring_expenses_next_due").on(
      t.organizationId,
      t.nextDueDate,
    ),
  }),
);

// ── purchase orders ─────────────────────────────────────────────────────────

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    supplierId: text().notNull(),
    status: text(),
    locationId: text(), // LOC- publicId (receiving location); mandatory on create (zod)
    orderDate: text(),
    expectedDeliveryDate: text(),
    receivedDate: text(),
    notes: text(),
    internalNotes: text(),
    paymentStatus: text(),
    paymentMethod: text(),
    paymentReference: text(),
    shippingAddress: text(),
    subtotal: numeric({ mode: "number", precision: 14, scale: 2 }),
    taxAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    shippingCost: numeric({ mode: "number", precision: 14, scale: 2 }),
    discountAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    currency: text(),
    totalAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    paidAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    createdByUserId: text(),
    approvedByUserId: text(),
    approvedAt: ms(),
  },
  (t) => ({
    byOrg: index("po_org").on(t.organizationId),
    byPublicId: uniqueIndex("po_public").on(t.organizationId, t.publicId),
    bySupplier: index("po_supplier").on(t.supplierId),
  }),
);

export const purchaseOrderItems = pgTable(
  "purchase_order_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    purchaseOrderId: text().notNull(),
    inventoryItemId: text().notNull(),
    description: text(),
    quantityOrdered: doublePrecision().notNull(),
    quantityReceived: doublePrecision(),
    unitPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    discountPercent: numeric({ mode: "number", precision: 7, scale: 4 }),
    taxRate: numeric({ mode: "number", precision: 7, scale: 4 }),
    lineTotal: numeric({ mode: "number", precision: 14, scale: 2 }),
    status: text(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("poi_org").on(t.organizationId),
    byPublicId: uniqueIndex("poi_public").on(t.organizationId, t.publicId),
    byPurchaseOrder: index("poi_po").on(t.purchaseOrderId),
    byItem: index("poi_item").on(t.inventoryItemId),
  }),
);

export const purchaseOrderReceipts = pgTable(
  "purchase_order_receipts",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    purchaseOrderId: text().notNull(),
    status: text(),
    receivedAt: ms(),
    receiptDate: text(),
    notes: text(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("por_org").on(t.organizationId),
    byPublicId: uniqueIndex("por_public").on(t.organizationId, t.publicId),
    byPurchaseOrder: index("por_po").on(t.purchaseOrderId),
  }),
);

export const purchaseOrderReceiptItems = pgTable(
  "purchase_order_receipt_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    receiptId: text().notNull(),
    purchaseOrderItemId: text().notNull(),
    inventoryItemId: text().notNull(),
    quantityReceived: doublePrecision().notNull(),
    inspectionStatus: text(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("pori_org").on(t.organizationId),
    byPublicId: uniqueIndex("pori_public").on(t.organizationId, t.publicId),
    byReceipt: index("pori_receipt").on(t.receiptId),
    byPoItem: index("pori_po_item").on(t.purchaseOrderItemId),
  }),
);

// ── vehicles / repair / appointments / sales listings / rentals ─────────────

export const vehicles = pgTable(
  "vehicles",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    ownership: text().notNull(),
    customerId: text(),
    customerPublicId: text(),
    vin: text(),
    licensePlate: text(),
    locationId: text(), // LOC- publicId; mandatory on create (zod)
    make: text().notNull(),
    model: text().notNull(),
    year: integer(),
    trim: text(),
    bodyType: text(),
    fuelType: text(),
    transmission: text(),
    color: text(),
    engineSizeCc: doublePrecision(),
    enginePowerKw: doublePrecision(),
    driveType: text(),
    mileage: doublePrecision(),
    mileageUpdatedAt: text(),
    firstRegistrationDate: text(),
    nextServiceDueDate: text(),
    nextServiceDueMileage: doublePrecision(),
    motDueDate: text(),
    insuranceExpiryDate: text(),
    notes: text(),
    photoKeys: jsonb().$type<string[]>(), // was photoStorageIds
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("vehicles_org").on(t.organizationId),
    byPublicId: uniqueIndex("vehicles_public").on(
      t.organizationId,
      t.publicId,
    ),
    byCustomer: index("vehicles_customer").on(t.customerId),
    byVin: index("vehicles_vin").on(t.organizationId, t.vin),
    byLicensePlate: index("vehicles_plate").on(
      t.organizationId,
      t.licensePlate,
    ),
    byOwnership: index("vehicles_ownership").on(t.organizationId, t.ownership),
  }),
);

export const repairOrders = pgTable(
  "repair_orders",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    vehicleId: text().notNull(),
    vehiclePublicId: text(),
    customerId: text(),
    customerPublicId: text(),
    status: text().notNull(),
    locationId: text(), // LOC- publicId; mandatory on create (zod)
    openedAt: text(),
    closedAt: text(),
    mileageAtService: doublePrecision(),
    complaint: text(),
    diagnosis: text(),
    recommendation: text(),
    technicianUserId: text(),
    technicianName: text(),
    customerSaleId: text(),
    customerSalePublicId: text(),
    subtotalAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    discountAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    vatAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    totalAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    // Warranty work (Tier 2): the serviced unit's serial number (free text —
    // may or may not exist in the org's serial register) + whether this repair
    // is performed under warranty. The dialog auto-checks the register via
    // tracking.lookupSerial and prefills the flag.
    serialNumber: text(),
    isWarrantyWork: boolean(),
    notes: text(),
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("ro_org").on(t.organizationId),
    byPublicId: uniqueIndex("ro_public").on(t.organizationId, t.publicId),
    byVehicle: index("ro_vehicle").on(t.vehicleId),
    byCustomer: index("ro_customer").on(t.customerId),
    byStatus: index("ro_status").on(t.organizationId, t.status),
  }),
);

export const repairOrderItems = pgTable(
  "repair_order_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    repairOrderId: text().notNull(),
    lineType: text().notNull(),
    productServiceId: text(),
    productServicePublicId: text(),
    inventoryItemId: text(),
    inventoryItemPublicId: text(),
    description: text(),
    quantity: doublePrecision().notNull(),
    unitPrice: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    discountAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    vatRate: numeric({ mode: "number", precision: 7, scale: 4 }),
    lineTotal: numeric({ mode: "number", precision: 14, scale: 2 }),
    consumedFromStock: boolean(),
    notes: text(),
  },
  (t) => ({
    byOrg: index("roi_org").on(t.organizationId),
    byPublicId: uniqueIndex("roi_public").on(t.organizationId, t.publicId),
    byRepairOrder: index("roi_ro").on(t.repairOrderId),
    byItem: index("roi_item").on(t.inventoryItemId),
    byProductService: index("roi_ps").on(t.productServiceId),
  }),
);

export const serviceAppointments = pgTable(
  "service_appointments",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    vehicleId: text(),
    vehiclePublicId: text(),
    customerId: text(),
    customerPublicId: text(),
    customerName: text(),
    customerPhone: text(),
    customerEmail: text(),
    personnelPublicId: text(),
    servicePublicId: text(),
    durationMinutes: integer(),
    totalPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    source: text(),
    publicManageToken: text(),
    scheduledStart: text().notNull(),
    scheduledEnd: text(),
    // Canonical instants used by the database reservation constraint. The
    // legacy text fields remain during the compatibility/backfill window.
    scheduledStartUtc: timestamp({ withTimezone: true, mode: "date" }),
    scheduledEndUtc: timestamp({ withTimezone: true, mode: "date" }),
    bayLabel: text(),
    locationId: text(), // LOC- publicId; mandatory on create (zod)
    assignedTechnicianUserId: text(),
    assignedTechnicianName: text(),
    status: text().notNull(),
    appointmentType: text().notNull(),
    notes: text(),
    repairOrderId: text(),
    repairOrderPublicId: text(),
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("appt_org").on(t.organizationId),
    byPublicId: uniqueIndex("appt_public").on(t.organizationId, t.publicId),
    byVehicle: index("appt_vehicle").on(t.vehicleId),
    byPersonnel: index("appt_personnel").on(
      t.organizationId,
      t.personnelPublicId,
    ),
    byService: index("appt_service").on(t.organizationId, t.servicePublicId),
    byManageToken: uniqueIndex("appt_manage_token").on(t.publicManageToken),
    byScheduledStart: index("appt_start").on(
      t.organizationId,
      t.scheduledStart,
    ),
    byStatus: index("appt_status").on(t.organizationId, t.status),
  }),
);

export const vehicleSalesListings = pgTable(
  "vehicle_sales_listings",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    vehicleId: text().notNull(),
    vehiclePublicId: text(),
    acquisitionCost: numeric({ mode: "number", precision: 14, scale: 2 }),
    acquisitionDate: text(),
    acquisitionSource: text(),
    tradeInVehicleId: text(),
    askingPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    minimumPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    listingStatus: text().notNull(),
    listedAt: text(),
    soldAt: text(),
    soldPrice: numeric({ mode: "number", precision: 14, scale: 2 }),
    soldToCustomerId: text(),
    soldToCustomerPublicId: text(),
    customerSaleId: text(),
    customerSalePublicId: text(),
    description: text(),
    featurePoints: jsonb().$type<string[]>(),
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("vsl_org").on(t.organizationId),
    byPublicId: uniqueIndex("vsl_public").on(t.organizationId, t.publicId),
    byVehicle: index("vsl_vehicle").on(t.vehicleId),
    byStatus: index("vsl_status").on(t.organizationId, t.listingStatus),
  }),
);

export const rentalAgreements = pgTable(
  "rental_agreements",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    vehicleId: text().notNull(),
    vehiclePublicId: text(),
    customerId: text(),
    customerPublicId: text(),
    pickupAt: text().notNull(),
    expectedReturnAt: text().notNull(),
    actualReturnAt: text(),
    pickupMileage: doublePrecision(),
    returnMileage: doublePrecision(),
    dailyRate: numeric({ mode: "number", precision: 14, scale: 2 }).notNull(),
    depositAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    totalAmount: numeric({ mode: "number", precision: 14, scale: 2 }),
    paymentStatus: text().notNull(),
    agreementStatus: text().notNull(),
    pickupLocation: text(),
    returnLocation: text(),
    damageNotes: text(),
    customerSaleId: text(),
    customerSalePublicId: text(),
    notes: text(),
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("rental_org").on(t.organizationId),
    byPublicId: uniqueIndex("rental_public").on(t.organizationId, t.publicId),
    byVehicle: index("rental_vehicle").on(t.vehicleId),
    byCustomer: index("rental_customer").on(t.customerId),
    byStatus: index("rental_status").on(t.organizationId, t.agreementStatus),
  }),
);

// ── calendar ────────────────────────────────────────────────────────────────

export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    calendarId: text(),
    title: text().notNull(),
    description: text(),
    location: text(),
    startAt: text().notNull(),
    endAt: text(),
    allDay: boolean(),
    color: text(),
    notes: text(),
    recurrence: jsonb(), // { frequency, interval, until?, count? }
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("cal_events_org").on(t.organizationId),
    byPublicId: uniqueIndex("cal_events_public").on(
      t.organizationId,
      t.publicId,
    ),
    byStartAt: index("cal_events_start").on(t.organizationId, t.startAt),
  }),
);

export const calendarSources = pgTable(
  "calendar_sources",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    title: text().notNull(),
    color: text().notNull(),
    defaultVisible: boolean(),
    isActive: boolean(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("cal_sources_org").on(t.organizationId),
    byPublicId: uniqueIndex("cal_sources_public").on(
      t.organizationId,
      t.publicId,
    ),
  }),
);

// ── events / community ──────────────────────────────────────────────────────

export const domainEvents = pgTable(
  "domain_events",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    aggregateType: text().notNull(),
    aggregateId: text().notNull(),
    eventType: text().notNull(),
    payload: jsonb().notNull(),
    published: boolean(),
    publishedAt: ms(),
  },
  (t) => ({
    byOrg: index("domain_events_org").on(t.organizationId),
    byAggregate: index("domain_events_aggregate").on(
      t.aggregateType,
      t.aggregateId,
    ),
    byPublished: index("domain_events_published").on(t.published),
  }),
);

// Append-only audit/history log of business actions (create/update/delete) on
// the main entities, plus their reversals. Drives the Operations → History page.
// Org-scoped; NEVER included in a portable backup (operational, can hold PII
// snapshots). `clientMutationId` makes recording idempotent: the same retried
// mutation logs exactly once. `before`/`after` snapshots power the diff view and
// the reversal engine; `reversedAt`/`reversalOfId` track undo state.
export const activityLog = pgTable(
  "activity_log",
  {
    id: pk(),
    organizationId: text().notNull(),
    // epoch-ms when the action happened (NOT a row-version timestamp).
    createdAt: bigint({ mode: "number" }).notNull(),
    actorUserId: text(), // who acted (null for system/unknown)
    actorName: text(), // denormalized display name/email at action time
    action: text().notNull(), // create | update | delete | reverse
    entityType: text().notNull(), // customer | vehicle | inventory_item | ...
    entityPublicId: text(), // the affected entity's stable public id
    entityLabel: text(), // denormalized human label at action time
    before: jsonb(), // snapshot before the action (null for create)
    after: jsonb(), // snapshot after the action (null for delete)
    clientMutationId: text(), // dedupe key — idempotent recording
    reversedAt: bigint({ mode: "number" }), // set when this entry was reversed
    reversedByUserId: text(),
    reversalOfId: text(), // if this entry IS a reversal, the reversed entry id
  },
  (t) => ({
    byOrg: index("activity_log_org").on(t.organizationId, t.createdAt),
    byEntity: index("activity_log_entity").on(
      t.organizationId,
      t.entityType,
      t.entityPublicId,
    ),
    byActor: index("activity_log_actor").on(t.organizationId, t.actorUserId),
    // Idempotent recording: one (org, clientMutationId, entity, action) row.
    // NULL clientMutationId rows never collide (Postgres NULL-distinct), which
    // is fine — only retried local-first mutations carry a clientMutationId.
    byCmid: uniqueIndex("activity_log_cmid").on(
      t.organizationId,
      t.clientMutationId,
      t.entityPublicId,
      t.action,
    ),
  }),
);

export const featureRequests = pgTable(
  "feature_requests",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    userId: text().notNull(),
    title: text().notNull(),
    description: text(),
    status: text().notNull(), // open | under_review | planned | in_progress | completed | declined
    priority: text().notNull(), // low | medium | high
  },
  (t) => ({
    byOrg: index("feature_req_org").on(t.organizationId),
    byUser: index("feature_req_user").on(t.userId),
    byStatus: index("feature_req_status").on(t.organizationId, t.status),
  }),
);

export const bugReports = pgTable(
  "bug_reports",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    userId: text().notNull(),
    title: text().notNull(),
    description: text(),
    status: text().notNull(), // open | confirmed | in_progress | resolved | closed | wont_fix
    severity: text().notNull(), // low | medium | high | critical
  },
  (t) => ({
    byOrg: index("bug_reports_org").on(t.organizationId),
    byUser: index("bug_reports_user").on(t.userId),
    byStatus: index("bug_reports_status").on(t.organizationId, t.status),
  }),
);

// ── idempotency receipts ────────────────────────────────────────────────────

export const mutationReceipts = pgTable(
  "mutation_receipts",
  {
    id: pk(),
    organizationId: text().notNull(),
    clientMutationId: text().notNull(),
    operationName: text().notNull().default("legacy"),
    requestHash: text(),
    status: text().notNull().default("completed"),
    claimedAt: ms(),
    completedAt: ms(),
    deviceId: text(),
    result: jsonb(),
    touchedSyncIds: jsonb().$type<string[]>(),
    entityKinds: jsonb().$type<string[]>(),
    appliedAt: ms().notNull(),
  },
  (t) => ({
    byOrgClientMutationId: index("mutation_receipts_org_cmid").on(
      t.organizationId,
      t.clientMutationId,
    ),
    byOrgOperationClientMutationId: uniqueIndex(
      "mutation_receipts_org_operation_cmid",
    ).on(t.organizationId, t.operationName, t.clientMutationId),
  }),
);

export const userMutationReceipts = pgTable(
  "user_mutation_receipts",
  {
    id: pk(),
    userId: text().notNull(),
    clientMutationId: text().notNull(),
    operationName: text().notNull().default("legacy"),
    requestHash: text(),
    status: text().notNull().default("completed"),
    claimedAt: ms(),
    completedAt: ms(),
    deviceId: text(),
    result: jsonb(),
    appliedAt: ms().notNull(),
  },
  (t) => ({
    byUserClientMutationId: index("user_mutation_receipts_user_cmid").on(
      t.userId,
      t.clientMutationId,
    ),
    byUserOperationClientMutationId: uniqueIndex(
      "user_mutation_receipts_user_operation_cmid",
    ).on(t.userId, t.operationName, t.clientMutationId),
    byAppliedAt: index("user_mutation_receipts_applied_at").on(t.appliedAt),
  }),
);

// ── B.R.O. (Business Records Orchestrator) agent chat ───────────────────────
// Conversations + messages persist the chat; usage meters org token spend for
// the daily budget. Message content stores the raw Anthropic content blocks
// (text / tool_use / tool_result) so the agent loop can rebuild context.

export const agentConversations = pgTable(
  "agent_conversations",
  {
    id: pk(),
    organizationId: text().notNull(),
    userId: text().notNull(),
    title: text(),
    createdAt: bigint({ mode: "number" }).notNull(),
    updatedAt: bigint({ mode: "number" }).notNull(),
    // Write-confirmation checkpoint: set when the assistant proposed write
    // actions and is waiting for the user's approve/decline. Shape:
    // { assistantAt, readResults: ContentBlock[], actions: [{id,name,input,cmid}] }
    pending: jsonb(),
  },
  (t) => ({
    byOrgUser: index("agent_conv_org_user").on(t.organizationId, t.userId, t.updatedAt),
  }),
);

export const agentMessages = pgTable(
  "agent_messages",
  {
    id: pk(),
    conversationId: text().notNull(),
    organizationId: text().notNull(),
    role: text().notNull(), // user | assistant
    content: jsonb().notNull(), // Anthropic content block array
    createdAt: bigint({ mode: "number" }).notNull(),
  },
  (t) => ({
    byConversation: index("agent_msg_conv").on(t.conversationId, t.createdAt),
    byOrg: index("agent_msg_org").on(t.organizationId),
  }),
);

export const agentUsage = pgTable(
  "agent_usage",
  {
    id: pk(),
    organizationId: text().notNull(),
    userId: text().notNull(),
    // UTC day bucket, e.g. "2026-07-05" — budget window key.
    day: text().notNull(),
    inputTokens: bigint({ mode: "number" }).notNull().default(0),
    outputTokens: bigint({ mode: "number" }).notNull().default(0),
    requestCount: bigint({ mode: "number" }).notNull().default(0),
    updatedAt: bigint({ mode: "number" }).notNull(),
  },
  (t) => ({
    byOrgDay: uniqueIndex("agent_usage_org_user_day").on(t.organizationId, t.userId, t.day),
  }),
);

export const agentJobs = pgTable(
  "agent_jobs",
  {
    id: pk(),
    organizationId: text().notNull(),
    userId: text().notNull(),
    conversationId: text(),
    // extracting | ready | applying | done | failed | cancelled
    status: text().notNull(),
    instruction: text(),
    // [{key,name,mime,size,status:pending|extracted|failed,extraction?,error?}]
    files: jsonb().notNull(),
    // Consolidated proposal built after extraction (suppliers/bills/items rows,
    // each carrying a frozen cmid so apply is idempotent).
    plan: jsonb(),
    // Apply outcome summary.
    result: jsonb(),
    createdAt: bigint({ mode: "number" }).notNull(),
    updatedAt: bigint({ mode: "number" }).notNull(),
  },
  (t) => ({
    byOrgUser: index("agent_jobs_org_user").on(t.organizationId, t.userId, t.updatedAt),
  }),
);

// ── saved reports (report builder) ───────────────────────────────────────────
// A user-composed report definition (source + metric + grouping + filters +
// chart type), stored as an opaque config blob. Org-scoped, shared across the
// org's members; disposable config (not reversible business data), so no
// activity-log/History wiring. The aggregation it describes is computed live by
// reports.getReportData against a server-side whitelist — never stored SQL.
export const savedReports = pgTable(
  "saved_reports",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // RPT-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    // Full report query definition: { source, metric:{field,agg}, groupBy,
    // filters:[{field,value}], dateRange:{from,to}, chartType, sort }.
    config: jsonb().notNull(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("saved_reports_org").on(t.organizationId),
    byPublicId: uniqueIndex("saved_reports_public").on(t.organizationId, t.publicId),
  }),
);

// Scheduled emails: a saved report on a cadence, or a threshold-alert digest
// (low stock / receivables). Executed by the Worker's hourly cron trigger —
// see routes/schedules.ts. Disposable config like saved_reports (receipts +
// soft-delete, no activity-log/History wiring).
export const reportSchedules = pgTable(
  "report_schedules",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // SCH-XXXXXXXX
    ...syncState(),
    // 'report' (emails a saved report) | 'low_stock' | 'receivables' (alert digests)
    kind: text().notNull(),
    savedReportPublicId: text(), // RPT- reference; required when kind = 'report'
    name: text().notNull(),
    cadence: text().notNull(), // 'daily' | 'weekly' | 'monthly'
    dayOfWeek: integer(), // ISO 1=Mon … 7=Sun (weekly)
    dayOfMonth: integer(), // 1–28 (monthly)
    hourLocal: integer().notNull(), // 0–23, Europe/Athens
    recipients: jsonb().notNull(), // string[] of emails
    enabled: boolean().notNull(),
    lastRunAt: ms(), // claim marker: at most one run per Athens day
    lastStatus: text(), // 'sent' | 'skipped' | 'empty' | 'error'
    lastError: text(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("report_schedules_org").on(t.organizationId),
    byPublicId: uniqueIndex("report_schedules_public").on(t.organizationId, t.publicId),
    // Cron scans enabled schedules across ALL orgs.
    byEnabled: index("report_schedules_enabled").on(t.enabled),
  }),
);

export type ReportSchedule = typeof reportSchedules.$inferSelect;

// Customer share-links (Tier 1): tokenized public URLs for quotes (accept/
// decline online) and invoices (view + PDF). The token IS the capability —
// long, random, revocable, optionally expiring. Public reads/actions are
// rate-limited and expose only the sanitized document payload.
export const shareLinks = pgTable(
  "share_links",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // SHL-XXXXXXXX
    ...syncState(),
    token: text().notNull(), // 32+ chars base64url, unguessable
    entityType: text().notNull(), // 'quote' | 'invoice'
    entityPublicId: text().notNull(), // QUO- | INV-
    expiresAt: bigint({ mode: "number" }), // ms; null = no expiry
    revokedAt: bigint({ mode: "number" }),
    lastViewedAt: bigint({ mode: "number" }),
    viewCount: integer(),
    createdByUserId: text(),
  },
  (t) => ({
    byOrg: index("share_links_org").on(t.organizationId),
    byPublicId: uniqueIndex("share_links_public").on(t.organizationId, t.publicId),
    byToken: uniqueIndex("share_links_token").on(t.token),
    byEntity: index("share_links_entity").on(t.organizationId, t.entityType, t.entityPublicId),
  }),
);

export type ShareLink = typeof shareLinks.$inferSelect;

// ── billing (Polar.sh) ──────────────────────────────────────────────────────
// One entitlement row per org. Server-authoritative, webhook-driven config —
// NOT part of the client sync layer, so no syncState()/soft-delete. Entitlement
// override columns (seatLimit…features) are null on catalog plans and only set
// for `isCustom` (enterprise) subscriptions, where they win over PLAN_CATALOG.
export const orgSubscriptions = pgTable(
  "org_subscriptions",
  {
    id: pk(),
    ...orgTimestamps(), // organizationId + createdAt/updatedAt
    plan: text().notNull(), // free|starter|growth|business|enterprise
    status: text().notNull(), // active|trialing|past_due|canceled|paused
    isCustom: boolean().default(false),
    // entitlement overrides (null → fall back to PLAN_CATALOG[plan])
    seatLimit: integer(),
    orgLimit: integer(),
    creditAllowance: integer(), // credits/period
    features: jsonb(),
    priceCents: integer(),
    trialEndsAt: ms(),
    currentPeriodStart: ms(),
    currentPeriodEnd: ms(),
    cancelAtPeriodEnd: boolean().default(false),
    polarCustomerId: text(),
    polarSubscriptionId: text(),
  },
  (t) => ({
    byOrg: uniqueIndex("org_subscriptions_org").on(t.organizationId),
    byPolarSub: index("org_subscriptions_polar_sub").on(t.polarSubscriptionId),
    byStatus: index("org_subscriptions_status").on(t.status),
  }),
);

// Fast-path credit counter (source of truth for the B.R.O. hard cap). Stored in
// millicredits — 1 credit = 1000 B.R.O. tokens, so 1 token = 1 millicredit and
// consumption is lossless integer math. Allowance resets each period; top-ups
// persist. Remaining credits = (allowance + topup) / 1000. Consumption drains
// allowance first, then topup (both floored at 0).
export const creditBalances = pgTable(
  "credit_balances",
  {
    id: pk(),
    organizationId: text().notNull(),
    allowanceMillicredits: bigint({ mode: "number" }).default(0),
    topupMillicredits: bigint({ mode: "number" }).default(0),
    periodEnd: ms(),
    updatedAt: bigint({ mode: "number" }).notNull(),
  },
  (t) => ({
    byOrg: uniqueIndex("credit_balances_org").on(t.organizationId),
  }),
);

// Append-only audit of every credit movement (grant/topup/consume/reset/adjust).
export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // CRL-XXXXXXXX
    kind: text().notNull(), // grant|topup|consume|reset|admin_adjust
    millicredits: bigint({ mode: "number" }).notNull(), // signed
    balanceAfter: bigint({ mode: "number" }),
    source: text(), // subscription_renewal | order:<id> | bro_turn | admin:<userId>
    userId: text(),
    metadata: jsonb(),
  },
  (t) => ({
    byOrg: index("credit_ledger_org").on(t.organizationId, t.createdAt),
  }),
);

// Polar webhook idempotency: one row per delivered event id (Standard Webhooks
// `webhook-id`) with a UNIQUE index, so a redelivered event applies exactly once.
export const polarEvents = pgTable(
  "polar_events",
  {
    id: pk(),
    eventId: text().notNull(), // Polar webhook-id header
    eventType: text(),
    processed: boolean().default(false),
    payload: jsonb(),
    receivedAt: ms(),
  },
  (t) => ({
    byEvent: uniqueIndex("polar_events_event").on(t.eventId),
  }),
);

// Sales-qualified enterprise inquiries submitted from the public pricing page.
// These are platform-owned, not org-scoped: a lead may arrive before signup and
// is triaged from the cross-tenant console.
export const enterpriseLeads = pgTable(
  "enterprise_leads",
  {
    id: pk(),
    publicId: text().notNull(),
    companyName: text().notNull(),
    contactName: text(),
    email: text().notNull(),
    phone: text(),
    message: text(),
    seatsEstimate: integer(),
    orgsEstimate: integer(),
    status: text().notNull(), // new | contacted | qualified | won | lost
    source: text(),
    assignedToUserId: text(),
    internalNotes: text(),
    createdAt: ms().notNull(),
    updatedAt: ms(),
  },
  (t) => ({
    byPublicId: uniqueIndex("enterprise_leads_public").on(t.publicId),
    byStatus: index("enterprise_leads_status").on(t.status, t.createdAt),
    byEmail: index("enterprise_leads_email").on(t.email),
  }),
);

// Immutable log of every platform-admin action (including impersonation request,
// completion, and failure). Append-only; never updated/deleted.
export const adminAudit = pgTable(
  "admin_audit",
  {
    id: pk(),
    actorUserId: text().notNull(),
    action: text().notNull(), // impersonate.start | impersonate.stop | entitlements.set | admin.grant | admin.revoke | …
    targetType: text(), // user | organization | subscription
    targetId: text(),
    metadata: jsonb(),
    createdAt: ms().notNull(),
  },
  (t) => ({
    byActor: index("admin_audit_actor").on(t.actorUserId, t.createdAt),
    byTarget: index("admin_audit_target").on(t.targetType, t.targetId),
  }),
);

// ── inferred types (selectively exported; add as handlers need them) ─────────
export type Customer = typeof customers.$inferSelect;
export type NewCustomer = typeof customers.$inferInsert;
export type SavedReport = typeof savedReports.$inferSelect;
export type OrgSubscription = typeof orgSubscriptions.$inferSelect;
export type CreditBalance = typeof creditBalances.$inferSelect;
export type CreditLedgerRow = typeof creditLedger.$inferSelect;
export type PolarEvent = typeof polarEvents.$inferSelect;
export type EnterpriseLead = typeof enterpriseLeads.$inferSelect;
export type AdminAudit = typeof adminAudit.$inferSelect;
export type Location = typeof locations.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type MydataCredentialRow = typeof mydataCredentials.$inferSelect;
