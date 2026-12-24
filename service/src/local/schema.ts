import { sql } from "drizzle-orm";
import { toSnakeCase } from "drizzle-orm/casing";

import { MAX_CURRENCY_DECIMALS } from "../../../src/shared/currency";
import { roundTo } from "../../../src/shared/rounding";
import {
  blob,
  customType,
  foreignKey,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type SQLiteColumn,
} from "drizzle-orm/sqlite-core";
import type { AgentArea } from "../../../src/shared/agent-access";
import type {
  DeliveryDetails,
  DocumentLabels,
  DocumentLine,
  DocumentNotice,
  PartySnapshot,
  DocumentTotals,
  InvoiceDocumentKind,
  IssuerSnapshot,
  SourceDetail,
} from "../../../src/shared/business-documents";
import type { Language } from "../../../src/shared/i18n-core";
import type { LineTax } from "../../../src/shared/tax-engine";
import type { SavedReportConfig } from "../../../src/shared/rpc-schemas/reports";
import type { Link } from "../../../src/shared/links";
import type { RecurrenceRule } from "../../../src/shared/recurrence";
import type { WeekHours } from "../../../src/shared/schedule";
import {
  DEFAULT_BILL_PAYMENT_STATUS,
  DEFAULT_BOOKING_PLATFORM,
  DEFAULT_BOOKING_STATUS,
  DEFAULT_PURCHASE_ORDER_STATUS,
  DEFAULT_SALE_PAYMENT_STATUS,
} from "../../../src/shared/vocabularies";
import type {
  ActivityAction,
  AttentionFacts,
  BookingPlatform,
  BookingStatus,
  ContactMethod,
  FiscalDocumentChannel,
  InvoiceSourceType,
  OrderSourceType,
  SaleSourceType,
  StockReferenceType,
  NotificationKind,
  NotificationSource,
  PaymentMethod,
  PaymentStatus,
  PurchaseOrderKind,
  RepairOrderLineType,
  SerialStatus,
  SUPPLIER_PAYMENT_METHODS,
  SUPPLIER_PAYMENT_TERMS,
  SUPPLIER_TYPES,
  TrackingMode,
  APPOINTMENT_STATUSES,
  APPOINTMENT_TYPES,
  CATALOG_ITEM_TYPES,
  CHECK_IN_ENTRY_TYPES,
  CUSTOMER_SEGMENTS,
  CUSTOMER_TYPES,
  LEAD_ACTIVITY_KINDS,
  LEAD_STAGES,
  LISTING_STATUSES,
  LOCATION_TYPES,
  PERSONNEL_EMPLOYMENT_TYPES,
  PERSONNEL_PAY_TYPES,
  PERSONNEL_STATUSES,
  PURCHASE_ORDER_STATUSES,
  QUOTE_STATUSES,
  RENTAL_PAYMENT_STATUSES,
  RENTAL_STATUSES,
  REPAIR_ORDER_STATUSES,
  STAFF_AVAILABILITY_KINDS,
  STOCK_MOVEMENT_TYPES,
  VEHICLE_FUEL_TYPES,
  VEHICLE_OWNERSHIPS,
  VEHICLE_TRANSMISSIONS,
  ACQUISITION_SOURCES,
} from "../../../src/shared/vocabularies";
import type { EnumValue as V } from "../../../src/shared/vocabulary";

/**
 * The business file's tables in Drizzle's SQLite dialect (ADR-0002). Types:
 *  - money/rate/quantity -> REAL through money()/rate()/quantity(),
 *    which round on save;
 *  - epoch-ms -> INTEGER; boolean -> INTEGER (boolean mode);
 *  - JSON -> JSON text.
 * Column names are snake_case through `casing: "snake_case"`.
 */

const roundedReal = (decimals: number) =>
  customType<{ data: number; driverData: number }>({
    dataType: () => "real",
    toDriver: (value) => {
      if (!Number.isFinite(value)) throw new TypeError(`Cannot store a non-finite number (${value}) in a rounded column`);
      return roundTo(value, decimals);
    },
  });

// Keeps up to 3 minor-unit decimals (e.g. KWD/BHD); handlers round each amount to its currency.
export const money = roundedReal(MAX_CURRENCY_DECIMALS);
export const rate = roundedReal(4);
export const quantity = roundedReal(3);
// A unit's cost: a price over many units runs to parts of a cent.
const unitCost = roundedReal(6);

// Column builders return fresh instances: one per table.
const pk = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const timestamps = () => ({
  createdAt: integer().notNull(),
  updatedAt: integer().notNull(),
});

/** A new row's timestamps: created and last changed now. Every insert into a table with timestamps spreads it. */
export const createStamp = (now: number) => ({ createdAt: now, updatedAt: now });

/** A row's version (the column default starts it at 1) and its soft delete. */
const rowState = () => ({
  version: integer().notNull().default(1),
  deletedAt: integer(),
});

const bool = () => integer({ mode: "boolean" });

/** The one address shape for customers, suppliers, locations and the business profile. */
const addressColumns = () => ({
  address: text(),
  city: text(),
  postalCode: text(),
  region: text(),
});

/**
 * Customer price lists: per-item quantity tiers (price_list_items) plus a
 * percentage adjustment for every other item. Customers refer to theirs by
 * PLS- publicId (customers.price_list_id).
 */
export const priceLists = sqliteTable(
  "price_lists",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // PLS-XXXXXXXX
    ...rowState(),
    name: text().notNull(),
    adjustmentPercent: rate(),
    // Whether the list's prices include tax.
    pricesIncludeTax: bool().notNull().default(true),
    notes: text(),
  },
  (t) => [
    uniqueIndex("price_lists_public").on(t.publicId),
  ],
);

export const customers = sqliteTable(
  "customers",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    customerType: text().$type<V<typeof CUSTOMER_TYPES>>(),
    fullName: text().notNull(),
    companyName: text(),
    taxId: text(),
    taxOffice: text(),
    email: text(),
    phone: text(),
    countryCode: text(),
    ...addressColumns(),
    country: text(),
    lastPurchaseDate: text(),
    totalPurchases: money(),
    totalVisits: real(),
    averagePurchaseValue: money(),
    customerSegment: text().$type<V<typeof CUSTOMER_SEGMENTS>>(),
    preferredContactMethod: text().$type<ContactMethod>(),
    marketingConsent: bool(),
    avatarKey: text(),
    notes: text(),
    priceListId: text(), // PLS- publicId (FK-by-publicId)
    creditLimit: money(),
    taxGroupId: text(), // a tax group id from settings; overrides the items' groups (e.g. exempt)
  },
  (t) => [
    uniqueIndex("customers_public").on(t.publicId),
    index("customers_full_name").on(t.fullName),
    index("customers_email").on(t.email),
    foreignKey({
      name: "customers_price_list_fk",
      columns: [t.priceListId],
      foreignColumns: [priceLists.publicId],
    }),
  ],
);

export type Customer = typeof customers.$inferSelect;

/**
 * A sale (SAL-). What was paid of it is its `payments`; the payment status, `paid_amount` and
 * `payment_method` (the last payment's, or the one expected) are kept from them by ./payments.ts.
 */
export const customerSales = sqliteTable(
  "customer_sales",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    customerId: text(),
    saleDate: text(),
    amount: money(),
    paymentMethod: text().$type<PaymentMethod>().notNull(),
    paymentStatus: text().$type<PaymentStatus>().notNull().default(DEFAULT_SALE_PAYMENT_STATUS),
    // Its payments less what was paid back for returns (./payments.ts).
    paidAmount: money(),
    // What came back of it and what was paid back for that: the sums of its live returns (./sale-returns.ts).
    // `amount` stays what was sold.
    returnedAmount: money().notNull().default(0),
    refundedAmount: money().notNull().default(0),
    notes: text(),
    // The record that made the sale by itself (quote, repair_order, rental_agreement,
    // vehicle_sales_listing) and its publicId; null for a sale entered by hand.
    // The window words it (src/lib/record-source.ts): the service stores no text for it.
    sourceType: text().$type<SaleSourceType>(),
    sourceId: text(),
    // The business currency when the record was made (ISO 4217): a later change never relabels it.
    currency: text(),
  },
  (t) => [
    uniqueIndex("cust_sales_public").on(t.publicId),
    index("cust_sales_customer").on(t.customerId),
  ],
);

/**
 * Warehouses, stores, offices, garages and sites. Records that carry a
 * location store its LOC- publicId in `location_id`. One live location is the
 * default: the one marked `is_default`, else the oldest (routes/locations.ts).
 */
export const locations = sqliteTable(
  "locations",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // LOC-XXXXXXXX
    ...rowState(),
    name: text().notNull(),
    code: text(), // short internal code, e.g. "WHS-01"
    type: text().$type<V<typeof LOCATION_TYPES>>().notNull(),
    ...addressColumns(),
    country: text(),
    phone: text(),
    email: text(),
    notes: text(),
    isDefault: bool(),
  },
  (t) => [
    uniqueIndex("locations_public").on(t.publicId),
    index("locations_name").on(t.name),
  ],
);

export type Location = typeof locations.$inferSelect;

/** A record's `location_id` refers to a location by LOC- publicId. */
const locationReference = (name: string, t: { locationId: SQLiteColumn }) =>
  foreignKey({
    name,
    columns: [t.locationId],
    foreignColumns: [locations.publicId],
  });

// Vehicles, repair orders, appointments, rental agreements and vehicle sales
// listings run on the business file.

export const vehicles = sqliteTable(
  "vehicles",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    ownership: text().$type<V<typeof VEHICLE_OWNERSHIPS>>().notNull(),
    customerId: text(),
    vin: text(),
    licensePlate: text(),
    locationId: text(), // LOC- publicId; mandatory on create
    make: text().notNull(),
    model: text().notNull(),
    year: integer(),
    trim: text(),
    bodyType: text(),
    fuelType: text().$type<V<typeof VEHICLE_FUEL_TYPES>>(),
    transmission: text().$type<V<typeof VEHICLE_TRANSMISSIONS>>(),
    color: text(),
    engineSizeCc: real(),
    enginePowerKw: real(),
    driveType: text(),
    mileage: real(),
    firstRegistrationDate: text(),
    nextServiceDueDate: text(),
    nextServiceDueMileage: real(),
    inspectionDueDate: text(),
    insuranceExpiryDate: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("vehicles_public").on(t.publicId),
    index("vehicles_customer").on(t.customerId),
    index("vehicles_vin").on(t.vin),
    index("vehicles_plate").on(t.licensePlate),
    index("vehicles_ownership").on(t.ownership),
    locationReference("vehicles_location_fk", t),
  ],
);

export const repairOrders = sqliteTable(
  "repair_orders",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    vehicleId: text().notNull(),
    customerId: text(),
    status: text().$type<V<typeof REPAIR_ORDER_STATUSES>>().notNull(),
    locationId: text(), // LOC- publicId; mandatory on create
    openedAt: text(),
    closedAt: text(),
    // The day the customer accepted the estimate and what it came to then (acceptanceAfter); none while they have not.
    acceptedAt: text(),
    acceptedTotal: money(),
    mileageAtService: real(),
    complaint: text(),
    diagnosis: text(),
    recommendation: text(),
    technicianId: text(), // PER- publicId of the staff member doing the work
    customerSaleId: text(),
    subtotalAmount: money(),
    discountAmount: money(),
    vatAmount: money(),
    totalAmount: money(),
    serialNumber: text(),
    isWarrantyWork: bool(),
    notes: text(),
    // The business currency when the record was made (ISO 4217): a later change never relabels it.
    currency: text(),
  },
  (t) => [
    uniqueIndex("ro_public").on(t.publicId),
    index("ro_vehicle").on(t.vehicleId),
    index("ro_customer").on(t.customerId),
    index("ro_status").on(t.status),
    locationReference("ro_location_fk", t),
  ],
);

export const repairOrderItems = sqliteTable(
  "repair_order_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // ROI-XXXXXXXX
    ...rowState(),
    repairOrderId: text().notNull(), // ROR- publicId
    lineType: text().$type<RepairOrderLineType>().notNull(),
    productServiceId: text(),
    inventoryItemId: text(),
    description: text(),
    quantity: quantity().notNull(),
    unitPrice: money().notNull(),
    discountAmount: money(),
    lineTotal: money().notNull(), // the gross
    taxGroupId: text(), // the tax group the line used
    netAmount: money().notNull(),
    taxAmount: money().notNull(),
    taxes: text({ mode: "json" }).$type<LineTax[]>(), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved
    consumedFromStock: bool(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("roi_public").on(t.publicId),
    index("roi_ro").on(t.repairOrderId),
    index("roi_item").on(t.inventoryItemId),
    index("roi_ps").on(t.productServiceId),
  ],
);

/**
 * Hours a staff member worked on a repair order on one day (JHR-): the time spent, apart from the
 * hours the order's labour lines bill and from the shifts the accountant reads.
 */
export const jobHours = sqliteTable(
  "job_hours",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // JHR-XXXXXXXX
    ...rowState(),
    repairOrderId: text().notNull(), // ROR- publicId
    personnelId: text().notNull(), // PER- publicId
    date: text().notNull(), // YYYY-MM-DD
    hours: real().notNull(), // 2dp
    notes: text(),
  },
  (t) => [
    uniqueIndex("job_hours_public").on(t.publicId),
    index("job_hours_order").on(t.repairOrderId),
    index("job_hours_person").on(t.personnelId, t.date),
    index("job_hours_date").on(t.date),
  ],
);

export type JobHours = typeof jobHours.$inferSelect;

/**
 * The vehicle check-in log: a vehicle's arrival and departure. Entries open
 * on their own when a repair order or rental is created (while the
 * automatic-entries setting is on) and close when it is completed; walk-ins
 * are added by hand.
 * Nothing in it is ever transmitted.
 */
export const vehicleCheckIns = sqliteTable(
  "vehicle_check_ins",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // VCI-XXXXXXXX
    ...rowState(),
    vehiclePlate: text().notNull(),
    vehicleId: text(),
    customerId: text(),
    entryType: text().$type<V<typeof CHECK_IN_ENTRY_TYPES>>().notNull(),
    checkedInAt: integer().notNull(),
    checkedOutAt: integer(),
    // An automatic entry's business record.
    relatedEntityType: text(), // repair_order | rental_agreement
    relatedId: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("vehicle_check_ins_public").on(t.publicId),
    index("vehicle_check_ins_plate").on(t.vehiclePlate),
    index("vehicle_check_ins_related").on(t.relatedEntityType, t.relatedId),
  ],
);

export const serviceAppointments = sqliteTable(
  "service_appointments",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    vehicleId: text(),
    customerId: text(),
    customerName: text(),
    customerPhone: text(),
    customerEmail: text(),
    personnelId: text(),
    serviceId: text(),
    durationMinutes: integer(),
    totalPrice: money(),
    source: text(),
    scheduledStart: text().notNull(),
    scheduledEnd: text(),
    scheduledStartUtc: integer({ mode: "timestamp_ms" }),
    scheduledEndUtc: integer({ mode: "timestamp_ms" }),
    bayLabel: text(),
    locationId: text(), // LOC- publicId; mandatory on create
    status: text().$type<V<typeof APPOINTMENT_STATUSES>>().notNull(),
    appointmentType: text().$type<V<typeof APPOINTMENT_TYPES>>().notNull(),
    notes: text(),
    repairOrderId: text(),
  },
  (t) => [
    uniqueIndex("appt_public").on(t.publicId),
    index("appt_vehicle").on(t.vehicleId),
    index("appt_personnel").on(t.personnelId),
    index("appt_service").on(t.serviceId),
    index("appt_start").on(t.scheduledStart),
    index("appt_status").on(t.status),
    locationReference("appt_location_fk", t),
  ],
);

export const rentalAgreements = sqliteTable(
  "rental_agreements",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    vehicleId: text().notNull(),
    customerId: text(),
    pickupAt: text().notNull(),
    expectedReturnAt: text().notNull(),
    actualReturnAt: text(),
    pickupMileage: real(),
    returnMileage: real(),
    dailyRate: money().notNull(),
    depositAmount: money(),
    totalAmount: money(), // the gross: the days times the daily rate (or the final amount) through the tax engine
    taxGroupId: text(), // the rental's own tax group (an id from settings); none means the customer's, else the business default
    netAmount: money(),
    taxAmount: money(),
    taxes: text({ mode: "json" }).$type<LineTax[]>(), // LineTax[]: the codes as they were when last computed
    paymentStatus: text().$type<V<typeof RENTAL_PAYMENT_STATUSES>>().notNull(),
    agreementStatus: text().$type<V<typeof RENTAL_STATUSES>>().notNull(),
    pickupLocation: text(),
    returnLocation: text(),
    damageNotes: text(),
    customerSaleId: text(),
    notes: text(),
    // The business currency when the record was made (ISO 4217): a later change never relabels it.
    currency: text(),
  },
  (t) => [
    uniqueIndex("rental_public").on(t.publicId),
    index("rental_vehicle").on(t.vehicleId),
    index("rental_customer").on(t.customerId),
    index("rental_status").on(t.agreementStatus),
  ],
);

export const vehicleSalesListings = sqliteTable(
  "vehicle_sales_listings",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    vehicleId: text().notNull(),
    acquisitionCost: money(),
    acquisitionDate: text(),
    acquisitionSource: text().$type<V<typeof ACQUISITION_SOURCES>>(),
    askingPrice: money(),
    minimumPrice: money(),
    listingStatus: text().$type<V<typeof LISTING_STATUSES>>().notNull(),
    listedAt: text(),
    soldAt: text(),
    soldPrice: money(), // in the business default's pricing basis, like a catalog price
    taxGroupId: text(), // the listing's own tax group; none means the buyer's, else the business default (its sale line keeps the taxes)
    soldToCustomerId: text(),
    customerSaleId: text(),
    description: text(),
    featurePoints: text({ mode: "json" }).$type<string[]>(),
  },
  (t) => [
    uniqueIndex("vsl_public").on(t.publicId),
    index("vsl_vehicle").on(t.vehicleId),
    index("vsl_status").on(t.listingStatus),
  ],
);

export const inventorySuppliers = sqliteTable(
  "inventory_suppliers",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    name: text().notNull(),
    legalName: text(),
    taxId: text(),
    taxOffice: text(),
    phone: text(),
    mobile: text(),
    email: text(),
    website: text(),
    ...addressColumns(),
    country: text(),
    paymentTerms: text().$type<V<typeof SUPPLIER_PAYMENT_TERMS>>(),
    paymentMethod: text().$type<V<typeof SUPPLIER_PAYMENT_METHODS>>(),
    supplierType: text().$type<V<typeof SUPPLIER_TYPES>>(),
    creditLimit: money(),
    currency: text(),
    bankName: text(),
    bankIban: text(),
    rating: real(),
    avatarKey: text(),
    notes: text(),
    isActive: bool(),
  },
  (t) => [
    uniqueIndex("inv_sup_public").on(t.publicId),
    index("inv_sup_name").on(t.name),
  ],
);

export type InventorySupplier = typeof inventorySuppliers.$inferSelect;

export const inventorySupplierContacts = sqliteTable(
  "inventory_supplier_contacts",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    supplierId: text().notNull(), // SUP- publicId (FK-by-publicId)
    fullName: text().notNull(),
    role: text(),
    email: text(),
    phone: text(),
    mobile: text(),
    isPrimary: bool(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("inv_sup_contact_public").on(t.publicId),
    index("inv_sup_contact_supplier").on(t.supplierId),
  ],
);

/**
 * The owner's own templates, one per manual catalog item's classification
 * code (optional) and name. The Greek starter catalog is not stored here: it
 * ships with the app (data/greek-starter-catalog.json, routes/catalog.ts).
 */
export const productServiceTemplates = sqliteTable(
  "product_service_templates",
  {
    id: pk(),
    publicId: text().notNull(), // TPL-XXXXXXXX
    ...rowState(),
    categoryCode: text(), // optional classification code; never decides the item type
    categoryLabel: text(),
    templateName: text().notNull(),
    sectorCode: text(),
    itemType: text().$type<V<typeof CATALOG_ITEM_TYPES>>(),
    unitLabel: text(),
    description: text(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("pst_public").on(t.publicId),
    index("pst_category").on(t.categoryCode),
    index("pst_name").on(t.templateName),
  ],
);

/** Catalog items: products, services and bundles, as the owner classifies them. */
export const productsServices = sqliteTable(
  "products_services",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // PSV-XXXXXXXX
    ...rowState(),
    templateId: text().notNull(),
    customName: text().notNull(),
    defaultPrice: money(),
    taxGroupId: text(), // the item's default tax group (an id from settings); none means the business default
    itemType: text().$type<V<typeof CATALOG_ITEM_TYPES>>(), // chosen by the owner
    unitLabel: text(), // a unit code ("pcs", "hour", …) the UI shows in its language
    locationId: text(), // LOC- publicId; mandatory on create
    isMadeInHouse: bool(),
    // The stock item (ITM-) an ordinary product is sold from, one of it for each one sold; none: its sales take no stock.
    inventoryItemId: text(),
    isActive: bool(),
    isAppointmentTopic: bool(),
    appointmentDurationMinutes: integer(),
    notes: text(),
    categoryCode: text(),
    categoryLabel: text(),
    templateName: text(),
  },
  (t) => [
    uniqueIndex("ps_public").on(t.publicId),
    index("ps_template").on(t.templateId),
    index("ps_inventory_item").on(t.inventoryItemId),
    locationReference("ps_location_fk", t),
  ],
);

/** A price list's tier: its unit price for a catalog item from `min_quantity` up. */
export const priceListItems = sqliteTable(
  "price_list_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // PLI-XXXXXXXX
    ...rowState(),
    priceListId: text().notNull(), // PLS-
    catalogItemId: text().notNull(), // PSV- (products_services)
    minQuantity: quantity().notNull(),
    unitPrice: money().notNull(),
  },
  (t) => [
    uniqueIndex("pli_public").on(t.publicId),
    index("pli_list").on(t.priceListId),
    index("pli_list_item").on(t.priceListId, t.catalogItemId),
    foreignKey({
      name: "pli_price_list_fk",
      columns: [t.priceListId],
      foreignColumns: [priceLists.publicId],
    }),
    foreignKey({
      name: "pli_catalog_item_fk",
      columns: [t.catalogItemId],
      foreignColumns: [productsServices.publicId],
    }),
  ],
);

export type PriceList = typeof priceLists.$inferSelect;
export type PriceListItem = typeof priceListItems.$inferSelect;

export const productInventoryComponents = sqliteTable(
  "product_inventory_components",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    productServiceId: text().notNull(),
    inventoryItemId: text().notNull(),
    quantityRequired: quantity().notNull(),
    unitCost: money(),
    wastePercent: rate(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("pic_public").on(t.publicId),
    index("pic_ps").on(t.productServiceId),
    index("pic_item").on(t.inventoryItemId),
  ],
);

export const productServiceSuppliers = sqliteTable(
  "product_service_suppliers",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    productServiceId: text().notNull(),
    supplierId: text().notNull(),
    supplierSku: text(),
    costPrice: money(),
    leadTimeDays: real(),
    minimumOrderQty: quantity(),
    isPrimary: bool(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("pss_public").on(t.publicId),
    index("pss_ps").on(t.productServiceId),
    index("pss_supplier").on(t.supplierId),
  ],
);

export const productServiceBundleComponents = sqliteTable(
  "product_service_bundle_components",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    parentProductServiceId: text().notNull(),
    childProductServiceId: text().notNull(),
    quantityRequired: quantity().notNull(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("psbc_public").on(t.publicId),
    index("psbc_parent").on(t.parentProductServiceId),
    index("psbc_child").on(t.childProductServiceId),
  ],
);

export const inventoryCategories = sqliteTable(
  "inventory_categories",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // CTG-XXXXXXXX
    ...rowState(),
    name: text().notNull(),
    description: text(),
    parentCategoryId: text(),
    sortOrder: integer(),
  },
  (t) => [
    uniqueIndex("inv_cat_public").on(t.publicId),
    index("inv_cat_name").on(t.name),
  ],
);

export const inventoryItems = sqliteTable(
  "inventory_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    sku: text().notNull(),
    barcode: text(),
    name: text().notNull(),
    description: text(),
    categoryId: text(),
    primarySupplierId: text(),
    locationId: text(), // LOC- publicId; mandatory on create
    unit: text(),
    costPrice: money(),
    sellingPrice: money(),
    wholesalePrice: money(),
    currentStock: quantity(),
    minimumStock: quantity(),
    reorderQuantity: quantity(),
    weightKg: real(),
    trackStock: bool(),
    allowNegativeStock: bool(),
    notes: text(),
    trackingMode: text().$type<TrackingMode>(),
    warrantyMonths: integer(),
    isActive: bool(),
    // The item's default tax group (settings), as a catalog item has; null follows the business default.
    taxGroupId: text(),
  },
  (t) => [
    uniqueIndex("inv_items_public").on(t.publicId),
    index("inv_items_sku").on(t.sku),
    index("inv_items_category").on(t.categoryId),
    locationReference("inv_items_location_fk", t),
  ],
);

export type InventoryItem = typeof inventoryItems.$inferSelect;

export const inventoryItemSuppliers = sqliteTable(
  "inventory_item_suppliers",
  {
    id: pk(),
    ...timestamps(),
    ...rowState(),
    publicId: text().notNull(), // IAS-XXXXXXXX
    inventoryItemId: text().notNull(), // ITM- publicId
    supplierId: text().notNull(), // SUP- publicId
    supplierSku: text(),
    costPrice: money(),
    leadTimeDays: real(),
    minimumOrderQty: quantity(),
    isPrimary: bool(),
  },
  (t) => [
    uniqueIndex("inv_item_sup_public").on(t.publicId),
    index("inv_item_sup_item").on(t.inventoryItemId),
    index("inv_item_sup_supplier").on(t.supplierId),
  ],
);

export const inventoryStockMovements = sqliteTable(
  "inventory_stock_movements",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // MOV-XXXXXXXX
    ...rowState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    movementType: text().$type<V<typeof STOCK_MOVEMENT_TYPES>>().notNull(),
    quantity: quantity().notNull(),
    stockBefore: quantity(),
    stockAfter: quantity(),
    // What one unit cost, in the business currency. "net": what a delivery really cost, without tax, from its order's
    // line; null: the item's typed cost at that moment, whichever way the business types it. No cost or 0: not known.
    unitCost: unitCost(),
    costBasis: text().$type<"net">(),
    // The tax in a typed cost if typed costs include it, at the rates of that moment (taxInCost, local/business-settings.ts).
    // No value: a delivery's real price, no cost, or written before kleaf kept it.
    unitTax: unitCost(),
    referenceType: text().$type<StockReferenceType>(),
    referenceId: text(),
    batchNumber: text(),
    expiryDate: text(),
    // Serial/lot allocations the movement carried, for tracked items, so
    // reversing it inverts exactly them (local/stock.ts TrackingDetail).
    trackingDetail: text({ mode: "json" }).$type<{
      serials?: string[];
      lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
    }>(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("inv_mov_public").on(t.publicId),
    index("inv_mov_item").on(t.inventoryItemId),
    index("inv_mov_type").on(t.movementType),
  ],
);

export type InventoryStockMovement = typeof inventoryStockMovements.$inferSelect;

/** A sale's line (SLI-): the catalog item as it was sold, by its PSV- publicId. */
export const customerSaleItems = sqliteTable(
  "customer_sale_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // SLI-XXXXXXXX
    ...rowState(),
    customerSaleId: text().notNull(), // SAL- publicId
    // The repair order's line (ROI-) it was invoiced from; none on any other sale's, nor on one of 1.0.4.
    sourceLineId: text(),
    productServiceId: text(),
    templateId: text(),
    quantity: quantity(),
    unitPrice: money(),
    discountAmount: money(),
    lineTotal: money().notNull(), // the gross: what the customer pays for the line
    taxGroupId: text(), // the tax group the line used
    netAmount: money().notNull(),
    taxAmount: money().notNull(),
    taxes: text({ mode: "json" }).$type<LineTax[]>(), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved
    notes: text(),
    name: text(),
    unitLabel: text(),
    categoryCode: text(),
    categoryLabel: text(),
    // The goods in it that took no stock, as they were when it was saved: what a unit's had cost, as typed (a sold vehicle, a
    // repair's part whose stock is not counted), with the tax in it as a movement's `unitTax`; 0 for none (a service, or all
    // of it came from stock), null when nobody knows. No value: saved before kleaf kept it.
    otherGoods: text({ mode: "json" }).$type<{ cost: number | null; tax?: number | null }>(),
  },
  (t) => [
    uniqueIndex("csi_public").on(t.publicId),
    index("csi_sale").on(t.customerSaleId),
    index("csi_ps").on(t.productServiceId),
    foreignKey({
      name: "csi_sale_fk",
      columns: [t.customerSaleId],
      foreignColumns: [customerSales.publicId],
    }),
    foreignKey({
      name: "csi_product_service_fk",
      columns: [t.productServiceId],
      foreignColumns: [productsServices.publicId],
    }),
  ],
);

/** What a sale line took out of stock: one row per inventory item it consumed (SSI-). */
export const customerSaleItemStockImpacts = sqliteTable(
  "customer_sale_item_stock_impacts",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // SSI-XXXXXXXX
    ...rowState(),
    customerSaleId: text().notNull(), // SAL- publicId
    customerSaleItemId: text().notNull(), // SLI- publicId
    inventoryItemId: text().notNull(), // ITM- publicId
    quantityConsumed: quantity().notNull(),
    impactSource: text().notNull(), // linked_inventory | made_in_house_component | bundle_child
    sourceProductServiceId: text(),
    stockMovementId: text(),
    stockReversalMovementId: text(),
    // The serials or lots this impact took of a tracked item, so giving the
    // sale's stock back (an edit, a delete, History undo) restores exactly them.
    trackingDetail: text({ mode: "json" }).$type<{
      serials?: string[];
      lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
    }>(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("csisi_public").on(t.publicId),
    index("csisi_sale").on(t.customerSaleId),
    index("csisi_sale_item").on(t.customerSaleItemId),
    index("csisi_item").on(t.inventoryItemId),
    foreignKey({
      name: "csisi_sale_fk",
      columns: [t.customerSaleId],
      foreignColumns: [customerSales.publicId],
    }),
    foreignKey({
      name: "csisi_inventory_item_fk",
      columns: [t.inventoryItemId],
      foreignColumns: [inventoryItems.publicId],
    }),
  ],
);

export type CustomerSale = typeof customerSales.$inferSelect;
export type CustomerSaleItem = typeof customerSaleItems.$inferSelect;
export type CustomerSaleItemStockImpact = typeof customerSaleItemStockImpacts.$inferSelect;

/**
 * Quotes/pro-formas (QUO-): draft → sent → accepted or declined. Accepting one
 * converts it into a customer sale, which `accepted_sale_id` names. A
 * quote is numbered in the quote series when it is first saved.
 */
export const quotes = sqliteTable(
  "quotes",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    customerId: text(),
    status: text().$type<V<typeof QUOTE_STATUSES>>().notNull(),
    issueDate: text(),
    validUntil: text(),
    currency: text(),
    subtotal: money(),
    vatAmount: money(),
    discountAmount: money(),
    total: money(),
    notes: text(),
    acceptedSaleId: text(), // SAL- once accepted
    series: text(),
    sequenceNumber: integer(),
    documentNumber: text(),
    // The validity notice it was issued with (DocumentNotice, src/shared/business-documents.ts); null for none.
    notice: text({ mode: "json" }).$type<DocumentNotice>(),
    // The language the quote is written in (src/shared/document-wording.ts); upsert always sets it.
    language: text().$type<Language>().notNull(),
    // The issuer as it was when the quote left draft (IssuerSnapshot); null on a draft, which prints the live profile.
    issuerSnapshot: text({ mode: "json" }).$type<IssuerSnapshot>(),
  },
  (t) => [
    uniqueIndex("quotes_public").on(t.publicId),
    uniqueIndex("quotes_series_number")
      .on(t.series, t.sequenceNumber)
      .where(sql`series is not null`),
    index("quotes_customer").on(t.customerId),
    foreignKey({
      name: "quotes_customer_fk",
      columns: [t.customerId],
      foreignColumns: [customers.publicId],
    }),
    foreignKey({
      name: "quotes_accepted_sale_fk",
      columns: [t.acceptedSaleId],
      foreignColumns: [customerSales.publicId],
    }),
  ],
);

export const quoteItems = sqliteTable(
  "quote_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // QUI-XXXXXXXX
    ...rowState(),
    quoteId: text().notNull(),
    catalogItemId: text(),
    name: text().notNull(),
    quantity: quantity().notNull(),
    unitPrice: money().notNull(),
    discountAmount: money(),
    lineTotal: money().notNull(), // the gross
    taxGroupId: text(), // the tax group the line used
    netAmount: money().notNull(),
    taxAmount: money().notNull(),
    taxes: text({ mode: "json" }).$type<LineTax[]>(), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved
    notes: text(),
  },
  (t) => [
    uniqueIndex("quote_items_public").on(t.publicId),
    index("quote_items_quote").on(t.quoteId),
    foreignKey({
      name: "quote_items_quote_fk",
      columns: [t.quoteId],
      foreignColumns: [quotes.publicId],
    }),
    foreignKey({
      name: "quote_items_catalog_item_fk",
      columns: [t.catalogItemId],
      foreignColumns: [productsServices.publicId],
    }),
  ],
);

export type Quote = typeof quotes.$inferSelect;
export type QuoteItem = typeof quoteItems.$inferSelect;

/**
 * Issued business documents (INV-): invoices, receipts, credit notes and
 * delivery notes, each a snapshot of its source. A document number is the
 * series' next number (invoice_sequences) and is unique per series; one live
 * document per source. A numbered document is never deleted from its series:
 * undoing its creation stamps `cancelled_at` instead.
 */
export const invoices = sqliteTable(
  "invoices",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // INV-XXXXXXXX
    ...rowState(),
    sourceType: text().$type<InvoiceSourceType>().notNull(),
    sourceId: text().notNull(),
    sourceSaleId: text(),
    series: text(),
    sequenceNumber: integer(),
    documentNumber: text(),
    cancelledAt: integer(),
    documentKind: text().$type<InvoiceDocumentKind>().notNull(),
    // Delivery notes only.
    deliveryDetails: text({ mode: "json" }).$type<DeliveryDetails>(),
    relatedInvoiceId: text(), // credit notes: the credited INV- publicId
    language: text().$type<Language>().notNull(),
    issueDate: text().notNull(),
    dueDate: text(),
    currency: text().notNull(),
    paymentMethod: text().$type<PaymentMethod>(),
    issuerSnapshot: text({ mode: "json" }).$type<PartySnapshot>().notNull(),
    customerSnapshot: text({ mode: "json" }).$type<PartySnapshot>().notNull(),
    lineItems: text({ mode: "json" }).$type<DocumentLine[]>().notNull(),
    totals: text({ mode: "json" }).$type<DocumentTotals>().notNull(),
    labels: text({ mode: "json" }).$type<DocumentLabels>().notNull(),
    sourceMetadata: text({ mode: "json" }).$type<SourceDetail[]>(),
    notes: text(),
    // The validity notice it was issued with (DocumentNotice, src/shared/business-documents.ts); null for none.
    notice: text({ mode: "json" }).$type<DocumentNotice>(),
    // What a draft of a sale copied of it, field by field, to see at issue whether any of that changed since
    // (takenFrom, ../routes/invoices.ts); null for any other document and a draft from before.
    draftedFrom: text({ mode: "json" }).$type<{ language: Language } & Record<string, unknown>>(),
  },
  (t) => [
    uniqueIndex("invoices_public").on(t.publicId),
    index("invoices_source").on(t.sourceType, t.sourceId),
    uniqueIndex("invoices_source_live")
      .on(t.sourceType, t.sourceId)
      .where(sql`deleted_at is null and cancelled_at is null`),
    index("invoices_issue_date").on(t.issueDate),
    uniqueIndex("invoices_series_number")
      .on(t.series, t.sequenceNumber)
      .where(sql`series is not null`),
    foreignKey({
      name: "invoices_related_invoice_fk",
      columns: [t.relatedInvoiceId],
      foreignColumns: [t.publicId],
    }),
  ],
);

/** Each series' last document number: the next one is allocated in one statement. */
export const invoiceSequences = sqliteTable(
  "invoice_sequences",
  {
    id: pk(),
    series: text().notNull(),
    lastNumber: integer().notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("invoice_sequences_org_series").on(t.series)],
);

export type Invoice = typeof invoices.$inferSelect;

/**
 * A tax document issued outside the app (through the tax authority's own app,
 * a provider or a fiscal device) that the owner records (FDC-): its channel,
 * number and authority mark, against the sale or the business document it
 * covers (exactly one). Entered by the owner and never verified; the app
 * prints none of it on its own documents.
 */
export const fiscalDocuments = sqliteTable(
  "fiscal_documents",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // FDC-XXXXXXXX
    ...rowState(),
    channel: text().$type<FiscalDocumentChannel>().notNull(),
    documentNumber: text().notNull(),
    authorityMark: text().notNull(),
    customerSaleId: text(),
    invoiceId: text(),
  },
  (t) => [
    uniqueIndex("fiscal_documents_public").on(t.publicId),
    index("fiscal_documents_sale").on(t.customerSaleId),
    index("fiscal_documents_invoice").on(t.invoiceId),
    foreignKey({
      name: "fiscal_documents_sale_fk",
      columns: [t.customerSaleId],
      foreignColumns: [customerSales.publicId],
    }),
    foreignKey({
      name: "fiscal_documents_invoice_fk",
      columns: [t.invoiceId],
      foreignColumns: [invoices.publicId],
    }),
  ],
);

export type FiscalDocument = typeof fiscalDocuments.$inferSelect;

/** A location's daily register closure (RCL-): the declared takings and the counted drawer. */
export const registerClosures = sqliteTable(
  "register_closures",
  {
    id: pk(),
    ...timestamps(),
    ...rowState(),
    publicId: text().notNull(),
    date: text().notNull(),
    locationId: text(), // LOC- publicId; mandatory on create
    openingCash: money(),
    cashSales: money().notNull(),
    cardSales: money().notNull(),
    totalSales: money().notNull(),
    closingCash: money().notNull(),
    notes: text(),
    // The business currency when the record was made (ISO 4217): a later change never relabels it.
    currency: text(),
  },
  (t) => [
    uniqueIndex("reg_closures_public").on(t.publicId),
    index("reg_closures_date").on(t.date),
    // One live closure per location per day.
    uniqueIndex("reg_closures_date_loc_live")
      .on(t.date, t.locationId)
      .where(sql`deleted_at is null`),
    locationReference("reg_closures_location_fk", t),
  ],
);

export type RegisterClosure = typeof registerClosures.$inferSelect;

/**
 * An accommodation booking (BKG-): the guest, the stay and its amounts, with
 * one per-stay tourist or city tax (`touristTax`).
 */
export const bookings = sqliteTable(
  "bookings",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    platform: text().$type<BookingPlatform>().notNull().default(DEFAULT_BOOKING_PLATFORM),
    platformBookingId: text(),
    propertyName: text(),
    guestName: text(),
    guestEmail: text(),
    guestPhone: text(),
    guestTaxId: text(),
    guestCountry: text(),
    checkInDate: text(),
    checkOutDate: text(),
    numGuests: quantity(),
    numNights: quantity(),
    totalPrice: money(),
    currency: text(),
    netAmount: money().notNull().default(0),
    touristTax: money(),
    guestServiceFee: money(),
    hostServiceFee: money(),
    grossRevenue: money(),
    bookingStatus: text().$type<BookingStatus>().notNull().default(DEFAULT_BOOKING_STATUS),
    bookingDate: text(),
  },
  (t) => [
    uniqueIndex("bookings_public").on(t.publicId),
    index("bookings_platform_booking").on(t.platformBookingId),
    index("bookings_checkin").on(t.checkInDate),
  ],
);

export type Booking = typeof bookings.$inferSelect;

/** One unit of a serial-tracked item (SER-), with its warranty once sold. */
export const inventorySerials = sqliteTable(
  "inventory_serials",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // SER-XXXXXXXX
    ...rowState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    serialNumber: text().notNull(),
    status: text().$type<SerialStatus>().notNull(),
    receivedAt: integer().notNull(),
    sourceType: text().$type<StockReferenceType>(),
    sourceId: text(),
    soldAt: integer(),
    soldRefType: text(), // customer_sale | repair_order | manual
    soldRefId: text(),
    warrantyMonths: integer(),
    warrantyUntil: text(), // YYYY-MM-DD, stamped at sale
    notes: text(),
  },
  (t) => [
    uniqueIndex("inv_serials_public").on(t.publicId),
    index("inv_serials_item").on(t.inventoryItemId),
    // A serial number is unique per item while not deleted.
    uniqueIndex("inv_serials_number")
      .on(t.inventoryItemId, t.serialNumber)
      .where(sql`deleted_at is null`),
    index("inv_serials_status").on(t.status),
  ],
);

export type InventorySerial = typeof inventorySerials.$inferSelect;

/** A batch of a lot-tracked item (LTN-), with its expiry date. */
export const inventoryLots = sqliteTable(
  "inventory_lots",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // LTN-XXXXXXXX
    ...rowState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    lotNumber: text().notNull(),
    expiryDate: text(), // YYYY-MM-DD; null for a batch that does not expire
    quantityReceived: quantity().notNull(),
    quantityRemaining: quantity().notNull(),
    receivedAt: integer().notNull(),
    sourceType: text().$type<StockReferenceType>(),
    sourceId: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("inv_lots_public").on(t.publicId),
    index("inv_lots_item").on(t.inventoryItemId),
    uniqueIndex("inv_lots_number")
      .on(t.inventoryItemId, t.lotNumber)
      .where(sql`deleted_at is null`),
    index("inv_lots_expiry").on(t.expiryDate),
  ],
);

export type InventoryLot = typeof inventoryLots.$inferSelect;

/** A reconciled stock count at one location; its lines are inventory_stock_count_items. */
export const inventoryStockCounts = sqliteTable(
  "inventory_stock_counts",
  {
    id: pk(),
    ...timestamps(),
    ...rowState(),
    publicId: text().notNull(),
    countNumber: text(),
    locationId: text(), // LOC- publicId; mandatory on create
    completedAt: integer(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("inv_count_public").on(t.publicId),
    locationReference("inv_count_location_fk", t),
  ],
);

export const inventoryStockCountItems = sqliteTable(
  "inventory_stock_count_items",
  {
    id: pk(),
    ...timestamps(),
    ...rowState(),
    publicId: text().notNull(),
    stockCountId: text().notNull(), // the count's public id
    inventoryItemId: text().notNull(), // ITM- publicId
    expectedQuantity: quantity(),
    countedQuantity: quantity(),
    varianceQuantity: quantity(),
    status: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("inv_count_item_public").on(t.publicId),
    index("inv_count_item_count").on(t.stockCountId),
    index("inv_count_item_item").on(t.inventoryItemId),
  ],
);

/**
 * Money received for a sale or paid for an order or expense (PAY-), in that record's currency.
 * Only ./payments.ts writes these rows and the sums their record keeps of them.
 */
export const payments = sqliteTable(
  "payments",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // PAY-XXXXXXXX
    ...rowState(),
    // What it pays: a sale (SAL-) or a purchase order or expense (POR-), never both.
    customerSaleId: text(),
    purchaseOrderId: text(),
    paidOn: text().notNull(), // YYYY-MM-DD
    amount: money().notNull(),
    // None on a bill's payment entered without one.
    paymentMethod: text().$type<PaymentMethod>(),
    reference: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("payments_public").on(t.publicId),
    index("payments_sale").on(t.customerSaleId),
    index("payments_order").on(t.purchaseOrderId),
    index("payments_day").on(t.paidOn),
  ],
);

export type Payment = typeof payments.$inferSelect;

/**
 * Goods a customer brought back from a sale (RET-), in the sale's currency, and what was paid back
 * for them on the same day. The sale itself stays as it was sold. Only ./sale-returns.ts writes
 * these rows, their lines and the sums the sale keeps of them.
 */
export const saleReturns = sqliteTable(
  "sale_returns",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // RET-XXXXXXXX
    ...rowState(),
    customerSaleId: text().notNull(), // SAL- publicId
    returnDate: text().notNull(), // YYYY-MM-DD
    amount: money().notNull(), // the gross: what the returned goods were sold for
    netAmount: money().notNull(),
    taxAmount: money().notNull(),
    // What of it was paid back; the rest lowered what the customer owed.
    refundAmount: money().notNull(),
    refundMethod: text().$type<PaymentMethod>(), // none when nothing was paid back
    notes: text(),
  },
  (t) => [
    uniqueIndex("sale_returns_public").on(t.publicId),
    index("sale_returns_sale").on(t.customerSaleId),
    index("sale_returns_day").on(t.returnDate),
  ],
);

export type SaleReturn = typeof saleReturns.$inferSelect;

/** What came back of one sale line (RTI-), with its share of the line's figures. */
export const saleReturnItems = sqliteTable(
  "sale_return_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // RTI-XXXXXXXX
    ...rowState(),
    saleReturnId: text().notNull(), // RET- publicId
    customerSaleItemId: text().notNull(), // SLI- publicId
    quantity: quantity().notNull(),
    lineTotal: money().notNull(),
    netAmount: money().notNull(),
    taxAmount: money().notNull(),
    taxes: text({ mode: "json" }).$type<LineTax[]>().notNull(),
    // Came back, but not fit to sell again: it is not put in stock.
    damaged: bool().notNull().default(false),
    // The stock items that came back with it, and which of their serials or lots.
    stock: text({ mode: "json" }).$type<ReturnedStock[]>().notNull(),
  },
  (t) => [
    uniqueIndex("sale_return_items_public").on(t.publicId),
    index("sale_return_items_return").on(t.saleReturnId),
    index("sale_return_items_line").on(t.customerSaleItemId),
  ],
);

export type SaleReturnItem = typeof saleReturnItems.$inferSelect;

/** A stock item (ITM-) that came back with a returned line. */
export interface ReturnedStock {
  inventoryItemId: string;
  quantity: number;
  trackingDetail?: { serials?: string[]; lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }> } | null;
  /** The repair order (ROR-) that took it, where the sale is one's; else the sale's own line did. */
  repairOrderId?: string;
  /**
   * The movements (MOV-) of these very units, in order: back in and, for damaged goods, out at once; then, each time the
   * return goes away, out with the sale again (damaged ones in first), and back in when that is undone.
   */
  movementIds?: string[];
}

/** Orders to suppliers. Only receiving one (a receipt) changes stock. */
export const purchaseOrders = sqliteTable(
  "purchase_orders",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // POR-XXXXXXXX
    ...rowState(),
    supplierId: text().notNull(), // SUP- publicId
    // An order of item lines or an expense (PURCHASE_ORDER_KINDS), fixed on create.
    kind: text().$type<PurchaseOrderKind>().notNull().default("order"),
    status: text().$type<V<typeof PURCHASE_ORDER_STATUSES>>().notNull().default(DEFAULT_PURCHASE_ORDER_STATUS),
    locationId: text(), // LOC- publicId (receiving location); mandatory on create
    orderDate: text(),
    dueDate: text(), // the day it must be paid; without one, Needs attention lists it while it is unpaid
    expectedDeliveryDate: text(),
    receivedDate: text(),
    notes: text(),
    internalNotes: text(),
    paymentStatus: text().$type<PaymentStatus>().notNull().default(DEFAULT_BILL_PAYMENT_STATUS),
    paymentMethod: text().$type<PaymentMethod>(),
    paymentReference: text(),
    shippingAddress: text(),
    subtotal: money(),
    taxAmount: money(),
    shippingCost: money(),
    discountAmount: money(),
    currency: text(),
    totalAmount: money(),
    paidAmount: money(),
    approvedAt: integer(),
    // "auto_replenishment" for a draft the low-stock run made; null for one entered by hand. The window words it.
    sourceType: text().$type<OrderSourceType>(),
  },
  (t) => [
    uniqueIndex("po_public").on(t.publicId),
    index("po_supplier").on(t.supplierId),
    locationReference("po_location_fk", t),
  ],
);

export const purchaseOrderItems = sqliteTable(
  "purchase_order_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // POI-XXXXXXXX
    ...rowState(),
    purchaseOrderId: text().notNull(), // POR- publicId
    inventoryItemId: text().notNull(), // ITM- publicId
    description: text(),
    quantityOrdered: quantity().notNull(),
    quantityReceived: quantity(),
    unitPrice: money(),
    discountPercent: rate(),
    lineTotal: money().notNull(), // the gross
    taxGroupId: text(), // the tax group the line used
    netAmount: money().notNull(),
    taxAmount: money().notNull(),
    taxes: text({ mode: "json" }).$type<LineTax[]>(), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved

    status: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("poi_public").on(t.publicId),
    index("poi_po").on(t.purchaseOrderId),
    index("poi_item").on(t.inventoryItemId),
  ],
);

export const purchaseOrderReceipts = sqliteTable(
  "purchase_order_receipts",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    purchaseOrderId: text().notNull(), // POR- publicId
    status: text(),
    receivedAt: integer(),
    receiptDate: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("por_public").on(t.publicId),
    index("por_po").on(t.purchaseOrderId),
  ],
);

export const purchaseOrderReceiptItems = sqliteTable(
  "purchase_order_receipt_items",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(),
    ...rowState(),
    receiptId: text().notNull(), // receipt publicId
    purchaseOrderItemId: text().notNull(), // POI- publicId
    inventoryItemId: text().notNull(), // ITM- publicId
    quantityReceived: quantity().notNull(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("pori_public").on(t.publicId),
    index("pori_receipt").on(t.receiptId),
    index("pori_po_item").on(t.purchaseOrderItemId),
  ],
);

/** When a recurring expense or sale falls due (./recurring.ts): its repeat, counted from its first due date, and the next one. */
const schedule = () => ({
  recurrence: text({ mode: "json" }).$type<RecurrenceRule>().notNull(),
  firstDueDate: text().notNull(), // YYYY-MM-DD anchor so month-end dates never slide
  postedCount: integer().notNull().default(0),
  nextDueDate: text().notNull(), // YYYY-MM-DD
  isActive: bool(),
});
/** Its columns, as History's snapshots name them. */
export const SCHEDULE_COLUMNS = Object.keys(schedule()).map(toSnakeCase);

/**
 * Rent, utilities, subscriptions: an amount and when it falls due. Posting a
 * due one (by hand, never on its own) creates its expense (a purchase order of
 * kind expense) and steps to the next occurrence from firstDueDate.
 */
export const recurringExpenses = sqliteTable(
  "recurring_expenses",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // REX-XXXXXXXX
    ...rowState(),
    name: text().notNull(),
    supplierId: text(), // SUP- publicId, optional
    amount: money().notNull(),
    ...schedule(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("recurring_expenses_public").on(t.publicId),
    index("recurring_expenses_next_due").on(t.nextDueDate),
  ],
);

/** A line of a recurring sale, as it was typed: its price stays, with its tax in it or not, and a blank tax group follows the customer's and the item's. */
export interface RecurringSaleLine {
  catalogItemId: string; // PSV- publicId
  quantity: number;
  unitPrice: number;
  pricesIncludeTax: boolean; // as it was when the price was agreed, whatever the customer's price list says since
  discountAmount: number;
  taxGroupId: string | null;
  notes: string | null;
}

/**
 * What a customer is sold again and again (a rent, a contract): the lines and
 * when they fall due. Making a due one (by hand, never on its own) creates an
 * unpaid sale and steps to the next occurrence from firstDueDate.
 */
export const recurringSales = sqliteTable(
  "recurring_sales",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // RSL-XXXXXXXX
    ...rowState(),
    customerId: text().notNull(), // CUS- publicId
    items: text({ mode: "json" }).$type<RecurringSaleLine[]>().notNull(),
    amount: money().notNull(), // what the lines came to when they were saved
    // The business currency when it was agreed (ISO 4217): a later change never relabels it, and its sales are made in it.
    currency: text().notNull(),
    paymentMethod: text().$type<PaymentMethod>().notNull(), // how it is expected to be paid
    ...schedule(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("recurring_sales_public").on(t.publicId),
    index("recurring_sales_next_due").on(t.nextDueDate),
  ],
);

/**
 * Staff members: ordinary records of who works where, when and on what. A
 * staff member grants nobody access to the business file. The official job
 * title (an ESCO occupation) is optional.
 */
export const personnel = sqliteTable(
  "personnel",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // PER-XXXXXXXX
    ...rowState(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    fullName: text().notNull(),
    preferredName: text(),
    officialTitleCode: text(), // an ESCO occupation code; labels come from src/shared/official-job-titles.ts
    department: text(),
    locationId: text(), // LOC- publicId; mandatory on create
    employmentType: text().$type<V<typeof PERSONNEL_EMPLOYMENT_TYPES>>().notNull(),
    employmentStatus: text().$type<V<typeof PERSONNEL_STATUSES>>().notNull(),
    startDate: text(),
    endDate: text(),
    workingHours: text({ mode: "json" }).$type<WeekHours>(),
    bookableServiceIds: text({ mode: "json" }).$type<string[]>(),
    bookableServiceOverrides: text({ mode: "json" }).$type<
      Record<string, { durationMinutes?: number | null; price?: number | null }>
    >(),
    calendarColor: text(),
    payType: text().$type<V<typeof PERSONNEL_PAY_TYPES>>(),
    salaryAmount: money(),
    hourlyRate: money(),
    email: text(),
    phone: text(),
    taxId: text(),
    socialInsuranceNumber: text(),
    emergencyContactName: text(),
    emergencyContactPhone: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("personnel_public").on(t.publicId),
    index("personnel_full_name").on(t.fullName),
    index("personnel_status").on(t.employmentStatus),
    index("personnel_title").on(t.officialTitleCode),
    locationReference("personnel_location_fk", t),
  ],
);

export type Person = typeof personnel.$inferSelect;

/** Worked shifts per staff member; `hours` is computed on save (routes/shifts.ts). */
export const workShifts = sqliteTable(
  "work_shifts",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // WSH-XXXXXXXX
    ...rowState(),
    personnelId: text().notNull(), // PER-
    date: text().notNull(), // YYYY-MM-DD
    startTime: text().notNull(), // HH:MM
    endTime: text().notNull(), // HH:MM (may be past midnight → next day)
    breakMinutes: integer(),
    hours: real().notNull(), // computed, 2dp
    notes: text(),
  },
  (t) => [
    uniqueIndex("work_shifts_public").on(t.publicId),
    index("work_shifts_person").on(t.personnelId, t.date),
    index("work_shifts_date").on(t.date),
  ],
);

export type WorkShift = typeof workShifts.$inferSelect;

/** Time off or one-off working hours for some staff members or everyone (src/shared/schedule.ts StaffAvailability says how they read). */
export const staffAvailability = sqliteTable(
  "staff_availability",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // SAV-XXXXXXXX
    ...rowState(),
    // The staff members it is for (PER-), empty when it is for everyone.
    personnelPublicIds: text({ mode: "json" }).$type<string[]>().notNull(),
    everyone: bool().notNull().default(false),
    kind: text().$type<V<typeof STAFF_AVAILABILITY_KINDS>>().notNull(),
    startDate: text().notNull(), // YYYY-MM-DD
    endDate: text().notNull(), // YYYY-MM-DD; the start date for a repeating entry
    allDay: bool(),
    startTime: text(), // HH:MM
    endTime: text(), // HH:MM
    recurrence: text({ mode: "json" }).$type<RecurrenceRule>(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("staff_availability_public").on(t.publicId),
  ],
);

export type StaffAvailabilityRow = typeof staffAvailability.$inferSelect;

/** Custom events. `calendar_id` is a built-in calendar id ("custom", …) or a local calendar's CLS- publicId. */
export const calendarEvents = sqliteTable(
  "calendar_events",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // CAL-XXXXXXXX
    ...rowState(),
    calendarId: text(),
    title: text().notNull(),
    description: text(),
    location: text(),
    startAt: text().notNull(),
    endAt: text(),
    allDay: bool(),
    color: text(),
    notes: text(),
    recurrence: text({ mode: "json" }), // { frequency, interval, until?, count? }
  },
  (t) => [
    uniqueIndex("cal_events_public").on(t.publicId),
    index("cal_events_start").on(t.startAt),
  ],
);

/** Local calendars: the owner's own calendars beside the built-in ones. */
export const calendarSources = sqliteTable(
  "calendar_sources",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // CLS-XXXXXXXX
    ...rowState(),
    title: text().notNull(),
    color: text().notNull(),
    defaultVisible: bool(),
  },
  (t) => [
    uniqueIndex("cal_sources_public").on(t.publicId),
  ],
);

export const leads = sqliteTable(
  "leads",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // LED-XXXXXXXX
    ...rowState(),
    title: text().notNull(),
    contactName: text(),
    companyName: text(),
    phone: text(),
    email: text(),
    source: text(), // referral | phone | walk_in | website | other
    stage: text().$type<V<typeof LEAD_STAGES>>().notNull(),
    valueEstimate: money(),
    customerId: text(), // CUS- once converted or linked
    nextFollowUpAt: text(), // YYYY-MM-DD
    wonAt: integer(),
    lostAt: integer(),
    lostReason: text(),
    notes: text(),
  },
  (t) => [
    uniqueIndex("leads_public").on(t.publicId),
    index("leads_stage").on(t.stage),
    index("leads_followup").on(t.nextFollowUpAt),
    foreignKey({
      name: "leads_customer_fk",
      columns: [t.customerId],
      foreignColumns: [customers.publicId],
    }),
  ],
);

export const leadActivities = sqliteTable(
  "lead_activities",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // LDA-XXXXXXXX
    ...rowState(),
    leadId: text().notNull(),
    kind: text().$type<V<typeof LEAD_ACTIVITY_KINDS>>().notNull(),
    body: text(),
    happenedAt: integer().notNull(),
  },
  (t) => [
    uniqueIndex("lead_act_public").on(t.publicId),
    index("lead_act_lead").on(t.leadId),
    foreignKey({
      name: "lead_act_lead_fk",
      columns: [t.leadId],
      foreignColumns: [leads.publicId],
    }),
  ],
);

export type Lead = typeof leads.$inferSelect;
export type LeadActivity = typeof leadActivities.$inferSelect;

/**
 * The business file's settings: one row, written with the business file
 * (createSettings, business-settings.ts). `data` holds the sections the
 * settings handlers save, as JSON.
 */
export const settings = sqliteTable(
  "settings",
  {
    id: pk(),
    ...timestamps(),
    ...rowState(),
    data: text({ mode: "json" }),
  },
);

export type Settings = typeof settings.$inferSelect;

/**
 * The optional issuer details a business prints on its business documents:
 * one row per business file, absent until the owner first saves it.
 */
export const businessProfile = sqliteTable(
  "business_profile",
  {
    id: pk(),
    ...timestamps(),
    version: integer().notNull().default(1),
    companyName: text(),
    taxId: text(),
    taxOffice: text(),
    registryNumber: text(),
    registryOffice: text(),
    businessProfession: text(),
    ...addressColumns(),
  },
);

export type BusinessProfile = typeof businessProfile.$inferSelect;

/**
 * Uploaded files (customer and supplier avatars, a record's photos and PDFs),
 * kept as rows so they are encrypted with the records that point at them (an
 * avatar's id is in `avatarKey`, a record's file has its `record_files` row).
 */
export const files = sqliteTable(
  "files",
  {
    id: pk(),
    createdAt: integer().notNull(),
    mimeType: text().notNull(),
    data: blob({ mode: "buffer" }).notNull(),
  },
);

/**
 * The photos and PDFs on a record (routes/files.ts): what each is, beside its
 * bytes in `files` under the same id, so a list never reads through the bytes.
 * The record is named by its public id, whose prefix says its kind. No soft
 * delete: a file is deleted for good, and one whose record is deleted stays for
 * the undo that brings the record back.
 */
export const recordFiles = sqliteTable(
  "record_files",
  {
    id: text().primaryKey(),
    createdAt: integer().notNull(),
    recordId: text().notNull(),
    name: text().notNull(),
    mimeType: text().notNull(),
    size: integer().notNull(),
  },
  (t) => [
    index("record_files_record").on(t.recordId),
    foreignKey({ columns: [t.id], foreignColumns: [files.id] }),
  ],
);

export const activityLog = sqliteTable(
  "activity_log",
  {
    id: pk(),
    createdAt: integer().notNull(),
    // Where the change came from: "desktop" or "mcp:<agent name>".
    changeSource: text(),
    action: text().$type<ActivityAction>().notNull(),
    entityType: text().notNull(),
    entityId: text(),
    entityLabel: text(),
    before: text({ mode: "json" }).$type<Record<string, unknown>>(),
    after: text({ mode: "json" }).$type<Record<string, unknown>>(),
    clientMutationId: text(),
    reversedAt: integer(),
    reversalOfId: text(),
    // False for a change History lists but cannot undo (a picture change: the old file is gone).
    reversible: integer({ mode: "boolean" }).notNull().default(true),
  },
  (t) => [
    index("activity_log_org").on(t.createdAt),
    index("activity_log_entity").on(t.entityType, t.entityId),
    uniqueIndex("activity_log_cmid").on(
      t.clientMutationId,
      t.entityId,
      t.action,
    ),
  ],
);

/**
 * Permissions for named AI agents to read through the local connector. The
 * token is shown once and only its SHA-256 is kept, so a grant works only on
 * this business file. What the agent's client reports about itself is a
 * display label the service keeps in memory, never stored. A revoked grant keeps its row.
 */

export const agentGrants = sqliteTable(
  "agent_grants",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // AGT-XXXXXXXX
    agentName: text().notNull(),
    tokenHash: text().notNull(),
    revokedAt: integer(),
    // What this agent may do (#81, src/local/agent-policy.ts).
    enabled: bool().notNull().default(true),
    canRead: bool().notNull().default(true),
    canChange: bool().notNull().default(false),
    canSeePrices: bool().notNull().default(false),
    areas: text({ mode: "json" }).$type<AgentArea[]>().notNull().default(["stock"]),
    // The agent's changes: how many on `changesOn` (a date in the business's time zone), and in all.
    changesOn: text(),
    changesThatDay: integer().notNull().default(0),
    changesTotal: integer().notNull().default(0),
    // When the agent last called (epoch ms), saved at most once a minute: the window's "used 2 min ago".
    lastUsedAt: integer(),
    // The logo the window shows for this agent (AGENT_ICONS, src/shared/agent-access.ts); null shows one guessed from its name.
    icon: text(),
  },
  (t) => [
    uniqueIndex("agent_grants_public").on(t.publicId),
    uniqueIndex("agent_grants_token").on(t.tokenHash),
  ],
);

/**
 * A report builder definition the owner saved (RPT-): disposable config, with
 * idempotent saves and soft delete but no History entries.
 */
export const savedReports = sqliteTable(
  "saved_reports",
  {
    id: pk(),
    ...timestamps(),
    publicId: text().notNull(), // RPT-XXXXXXXX
    ...rowState(),
    name: text().notNull(),
    // { source, metric: { field, agg }, groupBy, filters: [{ field, value }], dateRange: { from, to }, chartType, sort }
    config: text({ mode: "json" }).$type<SavedReportConfig>().notNull(),
  },
  (t) => [
    uniqueIndex("saved_reports_public").on(t.publicId),
  ],
);

export type SavedReport = typeof savedReports.$inferSelect;

/**
 * The notification center's history (routes/notifications.ts): every toast
 * shown, the update alert and each new Needs attention item. Not a business
 * record: no History entries, no version, and pruned to the newest 1000 within
 * 90 days, except an attention row that still holds its key. `dismissedAt`
 * hides a row but keeps its `dedupeKey` taken, so a dismissed attention item
 * is not recorded again while it still applies.
 */
export const notifications = sqliteTable(
  "notifications",
  {
    id: pk(),
    createdAt: integer().notNull(),
    source: text().$type<NotificationSource>().notNull(),
    kind: text().$type<NotificationKind>().notNull(),
    title: text().notNull(),
    body: text(),
    actions: text({ mode: "json" }).$type<Link[]>().notNull(),
    // An attention row's reminder (category, entityId, amount, date, meta), so the window can word it in its language.
    attention: text({ mode: "json" }).$type<AttentionFacts>(),
    readAt: integer(),
    dismissedAt: integer(),
    dedupeKey: text(),
  },
  (t) => [
    index("notifications_org_created").on(t.createdAt),
    uniqueIndex("notifications_dedupe").on(t.dedupeKey),
  ],
);

export type NotificationRow = typeof notifications.$inferSelect;

export const mutationReceipts = sqliteTable(
  "mutation_receipts",
  {
    id: pk(),
    clientMutationId: text().notNull(),
    operationName: text().notNull(),
    requestHash: text().notNull(),
    completedAt: integer(),
    result: text({ mode: "json" }),
  },
  (t) => [
    uniqueIndex("mutation_receipts_org_operation_cmid").on(
      t.operationName,
      t.clientMutationId,
    ),
  ],
);
