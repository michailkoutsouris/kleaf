import { sql } from "drizzle-orm";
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

/**
 * The business file's tables in Drizzle's SQLite dialect (ADR-0002). Types:
 *  - money/rate/quantity -> REAL through money()/rate()/quantity(),
 *    which round on save;
 *  - epoch-ms -> INTEGER; boolean -> INTEGER (boolean mode);
 *  - JSON -> JSON text.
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

// ── price lists ─────────────────────────────────────────────────────────────

/**
 * Customer price lists: per-item quantity tiers (price_list_items) plus a
 * percentage adjustment for every other item. Customers refer to theirs by
 * PLS- publicId (customers.price_list_id).
 */
export const priceLists = sqliteTable(
  "price_lists",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // PLS-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    adjustmentPercent: rate(),
    // Whether the list's prices include tax; lists from before the setting were tax-included.
    pricesIncludeTax: bool().notNull().default(true),
    notes: text(),
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("price_lists_org").on(t.organizationId),
    uniqueIndex("price_lists_public").on(t.organizationId, t.publicId),
  ],
);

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
    taxGroupId: text(), // a tax group id from settings; overrides the items' groups (e.g. exempt)
    createdByUserId: text(),
  },
  (t) => [
    index("customers_org").on(t.organizationId),
    uniqueIndex("customers_public").on(t.organizationId, t.publicId),
    index("customers_full_name").on(t.organizationId, t.fullName),
    index("customers_email").on(t.organizationId, t.email),
    foreignKey({
      name: "customers_price_list_fk",
      columns: [t.organizationId, t.priceListId],
      foreignColumns: [priceLists.organizationId, priceLists.publicId],
    }),
  ],
);

export type Customer = typeof customers.$inferSelect;

// ── customer sales ──────────────────────────────────────────────────────────

/** A sale (SAL-) with its payment: paid, partial (`paid_amount` of `amount`) or unpaid. */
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
    // The business currency when the record was made (ISO 4217): a later change never relabels it.
    currency: text(),
  },
  (t) => [
    index("cust_sales_org").on(t.organizationId),
    uniqueIndex("cust_sales_public").on(t.organizationId, t.publicId),
    index("cust_sales_customer").on(t.customerId),
  ],
);

// ── locations ───────────────────────────────────────────────────────────────

/**
 * Warehouses, stores, offices, garages and sites. Records that carry a
 * location store its LOC- publicId in `location_id`. One live location is the
 * default: the one marked `is_default`, else the oldest (routes/locations.ts).
 */
export const locations = sqliteTable(
  "locations",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LOC-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    code: text(), // short internal code, e.g. "WHS-01"
    type: text().notNull(), // warehouse | store | office | garage | site | other
    address: text(),
    city: text(),
    postalCode: text(),
    region: text(),
    country: text(),
    phone: text(),
    email: text(),
    notes: text(),
    isDefault: bool(),
    isActive: bool(),
  },
  (t) => [
    index("locations_org").on(t.organizationId),
    uniqueIndex("locations_public").on(t.organizationId, t.publicId),
    index("locations_name").on(t.organizationId, t.name),
  ],
);

export type Location = typeof locations.$inferSelect;

/** A record's `location_id` refers to a location of its organization by LOC- publicId. */
const locationReference = (name: string, t: { organizationId: SQLiteColumn; locationId: SQLiteColumn }) =>
  foreignKey({
    name,
    columns: [t.organizationId, t.locationId],
    foreignColumns: [locations.organizationId, locations.publicId],
  });

// Vehicles, repair orders, appointments, rental agreements and vehicle sales
// listings run on the business file.

export const vehicles = sqliteTable(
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
    locationId: text(), // LOC- publicId; mandatory on create
    make: text().notNull(),
    model: text().notNull(),
    year: integer(),
    trim: text(),
    bodyType: text(),
    fuelType: text(),
    transmission: text(),
    color: text(),
    engineSizeCc: real(),
    enginePowerKw: real(),
    driveType: text(),
    mileage: real(),
    mileageUpdatedAt: text(),
    firstRegistrationDate: text(),
    nextServiceDueDate: text(),
    nextServiceDueMileage: real(),
    motDueDate: text(),
    insuranceExpiryDate: text(),
    notes: text(),
    photoKeys: text({ mode: "json" }).$type<string[]>(),
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("vehicles_org").on(t.organizationId),
    uniqueIndex("vehicles_public").on(t.organizationId, t.publicId),
    index("vehicles_customer").on(t.customerId),
    index("vehicles_vin").on(t.organizationId, t.vin),
    index("vehicles_plate").on(t.organizationId, t.licensePlate),
    index("vehicles_ownership").on(t.organizationId, t.ownership),
    locationReference("vehicles_location_fk", t),
  ],
);

export const repairOrders = sqliteTable(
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
    locationId: text(), // LOC- publicId; mandatory on create
    openedAt: text(),
    closedAt: text(),
    mileageAtService: real(),
    complaint: text(),
    diagnosis: text(),
    recommendation: text(),
    technicianUserId: text(),
    technicianName: text(),
    customerSaleId: text(),
    customerSalePublicId: text(),
    subtotalAmount: money(),
    discountAmount: money(),
    vatAmount: money(),
    totalAmount: money(),
    serialNumber: text(),
    isWarrantyWork: bool(),
    notes: text(),
    isActive: bool(),
    createdByUserId: text(),
    // The business currency when the record was made (ISO 4217): a later change never relabels it.
    currency: text(),
  },
  (t) => [
    index("ro_org").on(t.organizationId),
    uniqueIndex("ro_public").on(t.organizationId, t.publicId),
    index("ro_vehicle").on(t.vehicleId),
    index("ro_customer").on(t.customerId),
    index("ro_status").on(t.organizationId, t.status),
    locationReference("ro_location_fk", t),
  ],
);

export const repairOrderItems = sqliteTable(
  "repair_order_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // ROI-XXXXXXXX
    ...syncState(),
    repairOrderId: text().notNull(), // ROR- publicId
    lineType: text().notNull(), // labor | part | misc
    productServiceId: text(),
    productServicePublicId: text(),
    inventoryItemId: text(),
    inventoryItemPublicId: text(),
    description: text(),
    quantity: quantity().notNull(),
    unitPrice: money().notNull(),
    discountAmount: money(),
    vatRate: rate(), // lines saved before the tax engine; newer ones keep their taxes below
    lineTotal: money(), // the gross
    taxGroupId: text(), // the tax group the line used
    netAmount: money(),
    taxAmount: money(),
    taxes: text({ mode: "json" }), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved
    consumedFromStock: bool(),
    notes: text(),
  },
  (t) => [
    index("roi_org").on(t.organizationId),
    uniqueIndex("roi_public").on(t.organizationId, t.publicId),
    index("roi_ro").on(t.repairOrderId),
    index("roi_item").on(t.inventoryItemId),
    index("roi_ps").on(t.productServiceId),
  ],
);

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
    ...orgTimestamps(),
    publicId: text().notNull(), // VCI-XXXXXXXX
    ...syncState(),
    vehiclePlate: text().notNull(),
    vehiclePublicId: text(),
    customerPublicId: text(),
    entryType: text().notNull(), // service | rental | wash | parking | other
    checkedInAt: integer().notNull(),
    checkedOutAt: integer(),
    // An automatic entry's business record.
    relatedEntityType: text(), // repair_order | rental_agreement
    relatedPublicId: text(),
    notes: text(),
  },
  (t) => [
    index("vehicle_check_ins_org").on(t.organizationId),
    uniqueIndex("vehicle_check_ins_public").on(t.organizationId, t.publicId),
    index("vehicle_check_ins_plate").on(t.organizationId, t.vehiclePlate),
    index("vehicle_check_ins_related").on(t.organizationId, t.relatedEntityType, t.relatedPublicId),
  ],
);

export const serviceAppointments = sqliteTable(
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
    totalPrice: money(),
    source: text(),
    scheduledStart: text().notNull(),
    scheduledEnd: text(),
    scheduledStartUtc: integer({ mode: "timestamp_ms" }),
    scheduledEndUtc: integer({ mode: "timestamp_ms" }),
    bayLabel: text(),
    locationId: text(), // LOC- publicId; mandatory on create
    assignedTechnicianUserId: text(),
    assignedTechnicianName: text(),
    status: text().notNull(),
    appointmentType: text().notNull(),
    notes: text(),
    repairOrderId: text(),
    repairOrderPublicId: text(),
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("appt_org").on(t.organizationId),
    uniqueIndex("appt_public").on(t.organizationId, t.publicId),
    index("appt_vehicle").on(t.vehicleId),
    index("appt_personnel").on(t.organizationId, t.personnelPublicId),
    index("appt_service").on(t.organizationId, t.servicePublicId),
    index("appt_start").on(t.organizationId, t.scheduledStart),
    index("appt_status").on(t.organizationId, t.status),
    locationReference("appt_location_fk", t),
  ],
);

export const rentalAgreements = sqliteTable(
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
    pickupMileage: real(),
    returnMileage: real(),
    dailyRate: money().notNull(),
    depositAmount: money(),
    totalAmount: money(), // the gross: the days times the daily rate (or the final amount) through the tax engine
    taxGroupId: text(), // the rental's own tax group (an id from settings); none means the customer's, else the business default
    netAmount: money(),
    taxAmount: money(),
    taxes: text({ mode: "json" }), // LineTax[]: the codes as they were when last computed
    paymentStatus: text().notNull(),
    agreementStatus: text().notNull(),
    pickupLocation: text(),
    returnLocation: text(),
    damageNotes: text(),
    customerSaleId: text(),
    customerSalePublicId: text(),
    notes: text(),
    isActive: bool(),
    createdByUserId: text(),
    // The business currency when the record was made (ISO 4217): a later change never relabels it.
    currency: text(),
  },
  (t) => [
    index("rental_org").on(t.organizationId),
    uniqueIndex("rental_public").on(t.organizationId, t.publicId),
    index("rental_vehicle").on(t.vehicleId),
    index("rental_customer").on(t.customerId),
    index("rental_status").on(t.organizationId, t.agreementStatus),
  ],
);

export const vehicleSalesListings = sqliteTable(
  "vehicle_sales_listings",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    vehicleId: text().notNull(),
    vehiclePublicId: text(),
    acquisitionCost: money(),
    acquisitionDate: text(),
    acquisitionSource: text(),
    tradeInVehicleId: text(),
    askingPrice: money(),
    minimumPrice: money(),
    listingStatus: text().notNull(),
    listedAt: text(),
    soldAt: text(),
    soldPrice: money(), // in the business default's pricing basis, like a catalog price
    taxGroupId: text(), // the listing's own tax group; none means the buyer's, else the business default (its sale line keeps the taxes)
    soldToCustomerId: text(),
    soldToCustomerPublicId: text(),
    customerSaleId: text(),
    customerSalePublicId: text(),
    description: text(),
    featurePoints: text({ mode: "json" }).$type<string[]>(),
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("vsl_org").on(t.organizationId),
    uniqueIndex("vsl_public").on(t.organizationId, t.publicId),
    index("vsl_vehicle").on(t.vehicleId),
    index("vsl_status").on(t.organizationId, t.listingStatus),
  ],
);

// ── suppliers ───────────────────────────────────────────────────────────────

export const inventorySuppliers = sqliteTable(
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
    index("inv_sup_org").on(t.organizationId),
    uniqueIndex("inv_sup_public").on(t.organizationId, t.publicId),
    index("inv_sup_company").on(t.organizationId, t.companyName),
  ],
);

export type InventorySupplier = typeof inventorySuppliers.$inferSelect;

export const inventorySupplierContacts = sqliteTable(
  "inventory_supplier_contacts",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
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
    index("inv_sup_contact_org").on(t.organizationId),
    uniqueIndex("inv_sup_contact_public").on(t.organizationId, t.publicId),
    index("inv_sup_contact_supplier").on(t.supplierId),
  ],
);

// ── catalog ─────────────────────────────────────────────────────────────────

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
    organizationId: text().notNull(),
    ...syncState(),
    categoryCode: text(), // optional classification code; never decides the item type
    categoryLabel: text(),
    templateName: text().notNull(),
    sectorCode: text(),
    sectorLabel: text(),
    itemType: text(),
    vatRate: rate(),
    unitLabel: text(),
    isCustom: bool(),
    isActive: bool(),
    description: text(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("pst_public").on(t.publicId),
    index("pst_org").on(t.organizationId),
    index("pst_category").on(t.categoryCode),
    index("pst_name").on(t.templateName),
  ],
);

/** Catalog items: products, services and bundles, as the owner classifies them. */
export const productsServices = sqliteTable(
  "products_services",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // PSV-XXXXXXXX
    ...syncState(),
    templateId: text(),
    templatePublicId: text().notNull(),
    customName: text().notNull(),
    defaultPrice: money(),
    vatRate: rate(),
    taxGroupId: text(), // the item's default tax group (an id from settings); none means the business default
    itemType: text(), // product | service | bundle, chosen by the owner
    unitLabel: text(), // a unit code ("pcs", "hour", …) the UI shows in its language
    locationId: text(), // LOC- publicId; mandatory on create
    linkedInventoryItemId: text(),
    linkedInventoryItemPublicId: text(),
    isMadeInHouse: bool(),
    isActive: bool(),
    isPotentialSale: bool(),
    appointmentDurationMinutes: integer(),
    bookableOnline: bool(),
    notes: text(),
    categoryCode: text(),
    categoryLabel: text(),
    templateName: text(),
  },
  (t) => [
    index("ps_org").on(t.organizationId),
    uniqueIndex("ps_public").on(t.organizationId, t.publicId),
    index("ps_template").on(t.templateId),
    index("ps_template_public").on(t.organizationId, t.templatePublicId),
    index("ps_linked_item").on(t.linkedInventoryItemId),
    locationReference("ps_location_fk", t),
  ],
);

/** A price list's tier: its unit price for a catalog item from `min_quantity` up. */
export const priceListItems = sqliteTable(
  "price_list_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // PLI-XXXXXXXX
    ...syncState(),
    priceListPublicId: text().notNull(), // PLS-
    catalogItemPublicId: text().notNull(), // PSV- (products_services)
    minQuantity: quantity().notNull(),
    unitPrice: money().notNull(),
  },
  (t) => [
    index("pli_org").on(t.organizationId),
    uniqueIndex("pli_public").on(t.organizationId, t.publicId),
    index("pli_list").on(t.priceListPublicId),
    index("pli_list_item").on(t.priceListPublicId, t.catalogItemPublicId),
    foreignKey({
      name: "pli_price_list_fk",
      columns: [t.organizationId, t.priceListPublicId],
      foreignColumns: [priceLists.organizationId, priceLists.publicId],
    }),
    foreignKey({
      name: "pli_catalog_item_fk",
      columns: [t.organizationId, t.catalogItemPublicId],
      foreignColumns: [productsServices.organizationId, productsServices.publicId],
    }),
  ],
);

export type PriceList = typeof priceLists.$inferSelect;
export type PriceListItem = typeof priceListItems.$inferSelect;

export const productInventoryComponents = sqliteTable(
  "product_inventory_components",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    productServiceId: text().notNull(),
    inventoryItemId: text().notNull(),
    componentType: text(),
    quantityRequired: quantity().notNull(),
    unitCost: money(),
    wastagePercent: rate(),
    notes: text(),
  },
  (t) => [
    index("pic_org").on(t.organizationId),
    uniqueIndex("pic_public").on(t.organizationId, t.publicId),
    index("pic_ps").on(t.productServiceId),
    index("pic_item").on(t.inventoryItemId),
  ],
);

export const productServiceSuppliers = sqliteTable(
  "product_service_suppliers",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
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
    index("pss_org").on(t.organizationId),
    uniqueIndex("pss_public").on(t.organizationId, t.publicId),
    index("pss_ps").on(t.productServiceId),
    index("pss_supplier").on(t.supplierId),
  ],
);

export const productServiceBundleComponents = sqliteTable(
  "product_service_bundle_components",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    parentProductServiceId: text().notNull(),
    childProductServiceId: text().notNull(),
    quantityRequired: quantity().notNull(),
    notes: text(),
  },
  (t) => [
    index("psbc_org").on(t.organizationId),
    uniqueIndex("psbc_public").on(t.organizationId, t.publicId),
    index("psbc_parent").on(t.parentProductServiceId),
    index("psbc_child").on(t.childProductServiceId),
  ],
);

// ── inventory ───────────────────────────────────────────────────────────────

export const inventoryCategories = sqliteTable(
  "inventory_categories",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // CTG-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    slug: text(),
    description: text(),
    parentCategoryId: text(),
    sortOrder: integer(),
    isActive: bool(),
  },
  (t) => [
    index("inv_cat_org").on(t.organizationId),
    uniqueIndex("inv_cat_public").on(t.organizationId, t.publicId),
    index("inv_cat_name").on(t.organizationId, t.name),
  ],
);

export const inventoryItems = sqliteTable(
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
    locationId: text(), // LOC- publicId; mandatory on create
    unitOfMeasure: text(),
    costPrice: money(),
    retailPrice: money(),
    wholesalePrice: money(),
    currentStock: quantity(),
    reservedStock: quantity(),
    minimumStock: quantity(),
    reorderQuantity: quantity(),
    warehouseLocation: text(),
    weightKg: real(),
    trackStock: bool(),
    allowNegativeStock: bool(),
    storageNotes: text(),
    trackingMode: text(), // null | serial | lot
    warrantyMonths: integer(),
    isActive: bool(),
    // The item's default tax group (settings), as a catalog item has; null follows the business default.
    taxGroupId: text(),
  },
  (t) => [
    index("inv_items_org").on(t.organizationId),
    uniqueIndex("inv_items_public").on(t.organizationId, t.publicId),
    index("inv_items_sku").on(t.organizationId, t.sku),
    index("inv_items_category").on(t.categoryId),
    locationReference("inv_items_location_fk", t),
  ],
);

export type InventoryItem = typeof inventoryItems.$inferSelect;

export const inventoryItemSuppliers = sqliteTable(
  "inventory_item_suppliers",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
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
    index("inv_item_sup_org").on(t.organizationId),
    uniqueIndex("inv_item_sup_public").on(t.organizationId, t.publicId),
    index("inv_item_sup_item").on(t.inventoryItemId),
    index("inv_item_sup_supplier").on(t.supplierId),
  ],
);

export const inventoryStockMovements = sqliteTable(
  "inventory_stock_movements",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // MOV-XXXXXXXX
    ...syncState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    movementType: text().notNull(),
    quantity: quantity().notNull(),
    stockBefore: quantity(),
    stockAfter: quantity(),
    unitCost: money(),
    referenceType: text(),
    referenceId: text(),
    batchNumber: text(),
    expiryDate: text(),
    // Serial/lot allocations the movement carried, for tracked items, so
    // reversing it inverts exactly them (routes/tracking.ts TrackingDetail).
    trackingDetail: text({ mode: "json" }).$type<{
      serials?: string[];
      lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
    }>(),
    notes: text(),
    performedByUserId: text(),
  },
  (t) => [
    index("inv_mov_org").on(t.organizationId),
    uniqueIndex("inv_mov_public").on(t.organizationId, t.publicId),
    index("inv_mov_item").on(t.inventoryItemId),
    index("inv_mov_type").on(t.organizationId, t.movementType),
  ],
);

export type InventoryStockMovement = typeof inventoryStockMovements.$inferSelect;

/** A sale's line (SLI-): the catalog item as it was sold, by its PSV- publicId. */
export const customerSaleItems = sqliteTable(
  "customer_sale_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // SLI-XXXXXXXX
    ...syncState(),
    customerSaleId: text().notNull(), // SAL- publicId
    productServiceId: text(),
    productServicePublicId: text(),
    templatePublicId: text(),
    quantity: quantity(),
    unitPrice: money(),
    discountAmount: money(),
    lineTotal: money(), // the gross: what the customer pays for the line
    vatRate: rate(),
    taxGroupId: text(), // the tax group the line used
    netAmount: money(),
    taxAmount: money(),
    taxes: text({ mode: "json" }), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved
    notes: text(),
    name: text(),
    unitLabel: text(),
    categoryCode: text(),
    categoryLabel: text(),
  },
  (t) => [
    index("csi_org").on(t.organizationId),
    uniqueIndex("csi_public").on(t.organizationId, t.publicId),
    index("csi_sale").on(t.customerSaleId),
    index("csi_ps").on(t.productServiceId),
    foreignKey({
      name: "csi_sale_fk",
      columns: [t.organizationId, t.customerSaleId],
      foreignColumns: [customerSales.organizationId, customerSales.publicId],
    }),
    foreignKey({
      name: "csi_product_service_fk",
      columns: [t.organizationId, t.productServicePublicId],
      foreignColumns: [productsServices.organizationId, productsServices.publicId],
    }),
  ],
);

/** What a sale line took out of stock: one row per inventory item it consumed (SSI-). */
export const customerSaleItemStockImpacts = sqliteTable(
  "customer_sale_item_stock_impacts",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // SSI-XXXXXXXX
    ...syncState(),
    customerSaleId: text().notNull(), // SAL- publicId
    customerSaleItemId: text().notNull(), // SLI- publicId
    inventoryItemId: text().notNull(), // ITM- publicId
    quantityConsumed: quantity().notNull(),
    impactSource: text().notNull(), // linked_inventory | made_in_house_component | bundle_child
    sourceProductServiceId: text(),
    sourceProductServicePublicId: text(),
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
    index("csisi_org").on(t.organizationId),
    uniqueIndex("csisi_public").on(t.organizationId, t.publicId),
    index("csisi_sale").on(t.customerSaleId),
    index("csisi_sale_item").on(t.customerSaleItemId),
    index("csisi_item").on(t.inventoryItemId),
    foreignKey({
      name: "csisi_sale_fk",
      columns: [t.organizationId, t.customerSaleId],
      foreignColumns: [customerSales.organizationId, customerSales.publicId],
    }),
    foreignKey({
      name: "csisi_inventory_item_fk",
      columns: [t.organizationId, t.inventoryItemId],
      foreignColumns: [inventoryItems.organizationId, inventoryItems.publicId],
    }),
  ],
);

export type CustomerSale = typeof customerSales.$inferSelect;
export type CustomerSaleItem = typeof customerSaleItems.$inferSelect;
export type CustomerSaleItemStockImpact = typeof customerSaleItemStockImpacts.$inferSelect;

// ── quotes ──────────────────────────────────────────────────────────────────

/**
 * Quotes/pro-formas (QUO-): draft → sent → accepted or declined. Accepting one
 * converts it into a customer sale, which `accepted_sale_public_id` names. A
 * quote is numbered in the quote series when it is first saved.
 */
export const quotes = sqliteTable(
  "quotes",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    customerPublicId: text(),
    status: text().notNull(), // draft | sent | accepted | declined
    issueDate: text(),
    validUntil: text(),
    currency: text(),
    subtotal: money(),
    vatAmount: money(),
    discountAmount: money(),
    total: money(),
    notes: text(),
    acceptedSalePublicId: text(), // SAL- once accepted
    series: text(),
    sequenceNumber: integer(),
    documentNumber: text(),
    // The validity notice it was issued with (DocumentNotice, src/shared/business-documents.ts); null for none.
    notice: text({ mode: "json" }),
    createdByUserId: text(),
    // The language the quote is written in (src/shared/document-wording.ts); null reads as Greek.
    language: text(),
  },
  (t) => [
    index("quotes_org").on(t.organizationId),
    uniqueIndex("quotes_public").on(t.organizationId, t.publicId),
    uniqueIndex("quotes_series_number")
      .on(t.organizationId, t.series, t.sequenceNumber)
      .where(sql`series is not null`),
    index("quotes_customer").on(t.organizationId, t.customerPublicId),
    foreignKey({
      name: "quotes_customer_fk",
      columns: [t.organizationId, t.customerPublicId],
      foreignColumns: [customers.organizationId, customers.publicId],
    }),
    foreignKey({
      name: "quotes_accepted_sale_fk",
      columns: [t.organizationId, t.acceptedSalePublicId],
      foreignColumns: [customerSales.organizationId, customerSales.publicId],
    }),
  ],
);

export const quoteItems = sqliteTable(
  "quote_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // QUI-XXXXXXXX
    ...syncState(),
    quotePublicId: text().notNull(),
    catalogItemPublicId: text(),
    name: text().notNull(),
    quantity: quantity().notNull(),
    unitPrice: money().notNull(),
    discountAmount: money(),
    vatRate: rate(), // lines saved before the tax engine; newer ones keep their taxes below
    lineTotal: money(), // the gross
    taxGroupId: text(), // the tax group the line used
    netAmount: money(),
    taxAmount: money(),
    taxes: text({ mode: "json" }), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved
    notes: text(),
  },
  (t) => [
    index("quote_items_org").on(t.organizationId),
    uniqueIndex("quote_items_public").on(t.organizationId, t.publicId),
    index("quote_items_quote").on(t.organizationId, t.quotePublicId),
    foreignKey({
      name: "quote_items_quote_fk",
      columns: [t.organizationId, t.quotePublicId],
      foreignColumns: [quotes.organizationId, quotes.publicId],
    }),
    foreignKey({
      name: "quote_items_catalog_item_fk",
      columns: [t.organizationId, t.catalogItemPublicId],
      foreignColumns: [productsServices.organizationId, productsServices.publicId],
    }),
  ],
);

export type Quote = typeof quotes.$inferSelect;
export type QuoteItem = typeof quoteItems.$inferSelect;

// ── invoices ────────────────────────────────────────────────────────────────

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
    ...orgTimestamps(),
    publicId: text().notNull(), // INV-XXXXXXXX
    ...syncState(),
    sourceType: text().notNull(),
    sourcePublicId: text().notNull(),
    sourceSalePublicId: text(),
    series: text(),
    sequenceNumber: integer(),
    documentNumber: text(),
    cancelledAt: integer(),
    cancelledByUserId: text(),
    documentKind: text().notNull(),
    // The kind's tax-authority document-type code; never printed on the document.
    mydataDocType: text(),
    // Delivery notes: { vehiclePlate, loadingAddress, unloadingAddress, purpose, dispatchDate, dispatchTime, status, deliveredAt }.
    deliveryDetails: text({ mode: "json" }),
    relatedInvoicePublicId: text(), // credit notes: the credited INV- publicId
    template: text().notNull(),
    language: text().notNull(),
    issueDate: text().notNull(),
    dueDate: text(),
    currency: text().notNull(),
    paymentMethod: text(),
    issuerSnapshot: text({ mode: "json" }).notNull(),
    customerSnapshot: text({ mode: "json" }).notNull(),
    lineItems: text({ mode: "json" }).notNull(),
    totals: text({ mode: "json" }).notNull(),
    labels: text({ mode: "json" }).notNull(),
    sourceMetadata: text({ mode: "json" }),
    notes: text(),
    // The validity notice it was issued with (DocumentNotice, src/shared/business-documents.ts); null for none.
    notice: text({ mode: "json" }),
    createdByUserId: text(),
  },
  (t) => [
    index("invoices_org").on(t.organizationId),
    uniqueIndex("invoices_public").on(t.organizationId, t.publicId),
    index("invoices_source").on(t.organizationId, t.sourceType, t.sourcePublicId),
    uniqueIndex("invoices_source_live")
      .on(t.organizationId, t.sourceType, t.sourcePublicId)
      .where(sql`deleted_at is null`),
    index("invoices_issue_date").on(t.organizationId, t.issueDate),
    uniqueIndex("invoices_series_number")
      .on(t.organizationId, t.series, t.sequenceNumber)
      .where(sql`series is not null`),
    foreignKey({
      name: "invoices_related_invoice_fk",
      columns: [t.organizationId, t.relatedInvoicePublicId],
      foreignColumns: [t.organizationId, t.publicId],
    }),
  ],
);

/** Each series' last document number: the next one is allocated in one statement. */
export const invoiceSequences = sqliteTable(
  "invoice_sequences",
  {
    id: pk(),
    organizationId: text().notNull(),
    series: text().notNull(),
    lastNumber: integer().notNull(),
    createdAt: integer().notNull(),
    updatedAt: integer(),
  },
  (t) => [uniqueIndex("invoice_sequences_org_series").on(t.organizationId, t.series)],
);

export type Invoice = typeof invoices.$inferSelect;

// ── recorded fiscal documents ───────────────────────────────────────────────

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
    ...orgTimestamps(),
    publicId: text().notNull(), // FDC-XXXXXXXX
    ...syncState(),
    channel: text().notNull(), // authority_app | provider | fiscal_device
    documentNumber: text().notNull(),
    authorityMark: text().notNull(),
    customerSalePublicId: text(),
    invoicePublicId: text(),
  },
  (t) => [
    index("fiscal_documents_org").on(t.organizationId),
    uniqueIndex("fiscal_documents_public").on(t.organizationId, t.publicId),
    index("fiscal_documents_sale").on(t.organizationId, t.customerSalePublicId),
    index("fiscal_documents_invoice").on(t.organizationId, t.invoicePublicId),
    foreignKey({
      name: "fiscal_documents_sale_fk",
      columns: [t.organizationId, t.customerSalePublicId],
      foreignColumns: [customerSales.organizationId, customerSales.publicId],
    }),
    foreignKey({
      name: "fiscal_documents_invoice_fk",
      columns: [t.organizationId, t.invoicePublicId],
      foreignColumns: [invoices.organizationId, invoices.publicId],
    }),
  ],
);

export type FiscalDocument = typeof fiscalDocuments.$inferSelect;

// ── register closures ───────────────────────────────────────────────────────

/** A location's daily register closure (RCL-): the declared takings and the counted drawer. */
export const registerClosures = sqliteTable(
  "register_closures",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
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
    index("reg_closures_org").on(t.organizationId),
    uniqueIndex("reg_closures_public").on(t.organizationId, t.publicId),
    index("reg_closures_sync").on(t.organizationId, t.syncId),
    index("reg_closures_date").on(t.organizationId, t.date),
    // One live closure per location per day.
    uniqueIndex("reg_closures_org_date_loc_live")
      .on(t.organizationId, t.date, t.locationId)
      .where(sql`deleted_at is null`),
    locationReference("reg_closures_location_fk", t),
  ],
);

export type RegisterClosure = typeof registerClosures.$inferSelect;

// ── accommodation bookings ──────────────────────────────────────────────────

/**
 * An accommodation booking (BKG-): the guest, the stay and its amounts, with
 * one per-stay tourist or city tax (`touristTax`, the Greek climate fee before).
 * The retired platform integrations' tables (accommodation config, tax
 * submissions, platform credentials, sync logs, webhooks, webhook events,
 * processed emails, booking documents) are not carried into the business file.
 */
export const bookings = sqliteTable(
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
    netAmount: money(),
    touristTax: money(),
    guestServiceFee: money(),
    hostServiceFee: money(),
    grossRevenue: money(),
    bookingStatus: text(),
    bookingDate: text(),
  },
  (t) => [
    index("bookings_org").on(t.organizationId),
    uniqueIndex("bookings_public").on(t.organizationId, t.publicId),
    index("bookings_platform_booking").on(t.organizationId, t.platformBookingId),
    index("bookings_confirmation").on(t.organizationId, t.platformConfirmationCode),
    index("bookings_checkin").on(t.organizationId, t.checkInDate),
  ],
);

export type Booking = typeof bookings.$inferSelect;

/** One unit of a serial-tracked item (SER-), with its warranty once sold. */
export const inventorySerials = sqliteTable(
  "inventory_serials",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // SER-XXXXXXXX
    ...syncState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    serialNumber: text().notNull(),
    status: text().notNull(), // in_stock | sold | consumed | removed
    receivedAt: integer().notNull(),
    sourceType: text(), // purchase_order | manual | transfer | reversal
    sourceId: text(),
    soldAt: integer(),
    soldRefType: text(), // customer_sale | repair_order | manual
    soldRefId: text(),
    warrantyMonths: integer(),
    warrantyUntil: text(), // YYYY-MM-DD, stamped at sale
    notes: text(),
  },
  (t) => [
    index("inv_serials_org").on(t.organizationId),
    uniqueIndex("inv_serials_public").on(t.organizationId, t.publicId),
    index("inv_serials_item").on(t.organizationId, t.inventoryItemId),
    // A serial number is unique per item while not deleted.
    uniqueIndex("inv_serials_number")
      .on(t.organizationId, t.inventoryItemId, t.serialNumber)
      .where(sql`deleted_at is null`),
    index("inv_serials_status").on(t.organizationId, t.status),
  ],
);

export type InventorySerial = typeof inventorySerials.$inferSelect;

/** A batch of a lot-tracked item (LTN-), with its expiry date. */
export const inventoryLots = sqliteTable(
  "inventory_lots",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LTN-XXXXXXXX
    ...syncState(),
    inventoryItemId: text().notNull(), // ITM- publicId
    lotNumber: text().notNull(),
    expiryDate: text(), // YYYY-MM-DD; null for a batch that does not expire
    quantityReceived: quantity().notNull(),
    quantityRemaining: quantity().notNull(),
    receivedAt: integer().notNull(),
    sourceType: text(),
    sourceId: text(),
    notes: text(),
  },
  (t) => [
    index("inv_lots_org").on(t.organizationId),
    uniqueIndex("inv_lots_public").on(t.organizationId, t.publicId),
    index("inv_lots_item").on(t.organizationId, t.inventoryItemId),
    uniqueIndex("inv_lots_number")
      .on(t.organizationId, t.inventoryItemId, t.lotNumber)
      .where(sql`deleted_at is null`),
    index("inv_lots_expiry").on(t.organizationId, t.expiryDate),
  ],
);

export type InventoryLot = typeof inventoryLots.$inferSelect;

/** A reconciled stock count at one location; its lines are inventory_stock_count_items. */
export const inventoryStockCounts = sqliteTable(
  "inventory_stock_counts",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    publicId: text().notNull(),
    countNumber: text(),
    countType: text(),
    locationId: text(), // LOC- publicId; mandatory on create
    status: text(),
    scheduledAt: integer(),
    completedAt: integer(),
    notes: text(),
    createdByUserId: text(),
  },
  (t) => [
    index("inv_count_org").on(t.organizationId),
    uniqueIndex("inv_count_public").on(t.organizationId, t.publicId),
    index("inv_count_status").on(t.organizationId, t.status),
    locationReference("inv_count_location_fk", t),
  ],
);

export const inventoryStockCountItems = sqliteTable(
  "inventory_stock_count_items",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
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
    index("inv_count_item_org").on(t.organizationId),
    uniqueIndex("inv_count_item_public").on(t.organizationId, t.publicId),
    index("inv_count_item_count").on(t.stockCountId),
    index("inv_count_item_item").on(t.inventoryItemId),
  ],
);

// ── purchase orders ─────────────────────────────────────────────────────────

/** Orders to suppliers. Only receiving one (a receipt) changes stock. */
export const purchaseOrders = sqliteTable(
  "purchase_orders",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // POR-XXXXXXXX
    ...syncState(),
    supplierId: text().notNull(), // SUP- publicId
    status: text(),
    locationId: text(), // LOC- publicId (receiving location); mandatory on create
    orderDate: text(),
    expectedDeliveryDate: text(),
    receivedDate: text(),
    notes: text(),
    internalNotes: text(),
    paymentStatus: text(),
    paymentMethod: text(),
    paymentReference: text(),
    shippingAddress: text(),
    subtotal: money(),
    taxAmount: money(),
    shippingCost: money(),
    discountAmount: money(),
    currency: text(),
    totalAmount: money(),
    paidAmount: money(),
    createdByUserId: text(),
    approvedByUserId: text(),
    approvedAt: integer(),
  },
  (t) => [
    index("po_org").on(t.organizationId),
    uniqueIndex("po_public").on(t.organizationId, t.publicId),
    index("po_supplier").on(t.supplierId),
    locationReference("po_location_fk", t),
  ],
);

export const purchaseOrderItems = sqliteTable(
  "purchase_order_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // POI-XXXXXXXX
    ...syncState(),
    purchaseOrderId: text().notNull(), // POR- publicId
    inventoryItemId: text().notNull(), // ITM- publicId
    description: text(),
    quantityOrdered: quantity().notNull(),
    quantityReceived: quantity(),
    unitPrice: money(),
    discountPercent: rate(),
    taxRate: rate(), // lines saved before the tax engine; newer ones keep their taxes below
    lineTotal: money(), // the gross
    taxGroupId: text(), // the tax group the line used
    netAmount: money(),
    taxAmount: money(),
    taxes: text({ mode: "json" }), // LineTax[] (src/shared/tax-engine.ts): the codes as they were when saved

    status: text(),
    notes: text(),
  },
  (t) => [
    index("poi_org").on(t.organizationId),
    uniqueIndex("poi_public").on(t.organizationId, t.publicId),
    index("poi_po").on(t.purchaseOrderId),
    index("poi_item").on(t.inventoryItemId),
  ],
);

export const purchaseOrderReceipts = sqliteTable(
  "purchase_order_receipts",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    purchaseOrderId: text().notNull(), // POR- publicId
    status: text(),
    receivedAt: integer(),
    receiptDate: text(),
    notes: text(),
    createdByUserId: text(),
  },
  (t) => [
    index("por_org").on(t.organizationId),
    uniqueIndex("por_public").on(t.organizationId, t.publicId),
    index("por_po").on(t.purchaseOrderId),
  ],
);

export const purchaseOrderReceiptItems = sqliteTable(
  "purchase_order_receipt_items",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(),
    ...syncState(),
    receiptId: text().notNull(), // receipt publicId
    purchaseOrderItemId: text().notNull(), // POI- publicId
    inventoryItemId: text().notNull(), // ITM- publicId
    quantityReceived: quantity().notNull(),
    inspectionStatus: text(),
    notes: text(),
  },
  (t) => [
    index("pori_org").on(t.organizationId),
    uniqueIndex("pori_public").on(t.organizationId, t.publicId),
    index("pori_receipt").on(t.receiptId),
    index("pori_po_item").on(t.purchaseOrderItemId),
  ],
);

// ── recurring expenses ──────────────────────────────────────────────────────

/**
 * Rent, utilities, subscriptions: an amount, a cadence and the next due date.
 * Posting a due one (by hand, never on its own) creates its expense, a
 * header-only purchase order, and moves the next due date on by the cadence.
 */
export const recurringExpenses = sqliteTable(
  "recurring_expenses",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // REX-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    supplierId: text(), // SUP- publicId, optional
    amount: money().notNull(),
    cadence: text().notNull(), // weekly | monthly | quarterly | yearly
    nextDueDate: text().notNull(), // YYYY-MM-DD
    isActive: bool(),
    notes: text(),
  },
  (t) => [
    index("recurring_expenses_org").on(t.organizationId),
    uniqueIndex("recurring_expenses_public").on(t.organizationId, t.publicId),
    index("recurring_expenses_next_due").on(t.organizationId, t.nextDueDate),
  ],
);

// ── staff and shifts ────────────────────────────────────────────────────────

/**
 * Staff members: ordinary records of who works where, when and on what. A
 * staff member grants nobody access to the business file. The official job
 * title (an ESCO occupation) is optional.
 */
export const personnel = sqliteTable(
  "personnel",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // PER-XXXXXXXX
    ...syncState(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    fullName: text().notNull(),
    preferredName: text(),
    officialTitleUri: text(),
    officialTitleCode: text(),
    officialTitleLabelEn: text(),
    officialTitleLabelEl: text(),
    iscoCode: text(),
    iscoGroup: text(),
    department: text(),
    workLocation: text(), // legacy free text; superseded by locationId
    locationId: text(), // LOC- publicId; mandatory on create
    employmentType: text().notNull(),
    employmentStatus: text().notNull(),
    startDate: text(),
    endDate: text(),
    weeklyHours: quantity(),
    workingHours: text({ mode: "json" }).$type<
      Record<string, { enabled: boolean; start: string; end: string; breakStart?: string | null; breakEnd?: string | null }>
    >(),
    bookableServiceIds: text({ mode: "json" }).$type<string[]>(),
    bookableServiceOverrides: text({ mode: "json" }).$type<
      Record<string, { durationMinutes?: number | null; price?: number | null }>
    >(),
    calendarColor: text(),
    payType: text(),
    salaryAmount: money(),
    hourlyRate: money(),
    email: text(),
    phone: text(),
    taxId: text(),
    socialInsuranceNumber: text(),
    emergencyContactName: text(),
    emergencyContactPhone: text(),
    notes: text(),
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("personnel_org").on(t.organizationId),
    uniqueIndex("personnel_public").on(t.organizationId, t.publicId),
    index("personnel_full_name").on(t.organizationId, t.fullName),
    index("personnel_status").on(t.organizationId, t.employmentStatus),
    index("personnel_title").on(t.organizationId, t.officialTitleCode),
    locationReference("personnel_location_fk", t),
  ],
);

export type Person = typeof personnel.$inferSelect;

/** Worked shifts per staff member; `hours` is computed on save (routes/shifts.ts). */
export const workShifts = sqliteTable(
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
    hours: real().notNull(), // computed, 2dp
    notes: text(),
    createdByUserId: text(),
  },
  (t) => [
    index("work_shifts_org").on(t.organizationId),
    uniqueIndex("work_shifts_public").on(t.organizationId, t.publicId),
    index("work_shifts_person").on(t.organizationId, t.personnelPublicId, t.date),
    index("work_shifts_date").on(t.organizationId, t.date),
  ],
);

export type WorkShift = typeof workShifts.$inferSelect;

// ── calendar ────────────────────────────────────────────────────────────────

/** Custom events. `calendar_id` is a built-in calendar id ("custom", …) or a local calendar's CLS- publicId. */
export const calendarEvents = sqliteTable(
  "calendar_events",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // CAL-XXXXXXXX
    ...syncState(),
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
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("cal_events_org").on(t.organizationId),
    uniqueIndex("cal_events_public").on(t.organizationId, t.publicId),
    index("cal_events_start").on(t.organizationId, t.startAt),
  ],
);

/** Local calendars: the owner's own calendars beside the built-in ones. */
export const calendarSources = sqliteTable(
  "calendar_sources",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // CLS-XXXXXXXX
    ...syncState(),
    title: text().notNull(),
    color: text().notNull(),
    defaultVisible: bool(),
    isActive: bool(),
    createdByUserId: text(),
  },
  (t) => [
    index("cal_sources_org").on(t.organizationId),
    uniqueIndex("cal_sources_public").on(t.organizationId, t.publicId),
  ],
);

// ── CRM ─────────────────────────────────────────────────────────────────────

export const leads = sqliteTable(
  "leads",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LED-XXXXXXXX
    ...syncState(),
    title: text().notNull(),
    contactName: text(),
    companyName: text(),
    phone: text(),
    email: text(),
    source: text(), // referral | phone | walk_in | website | other
    stage: text().notNull(), // new | contacted | offer | won | lost
    valueEstimate: money(),
    customerPublicId: text(), // CUS- once converted or linked
    quotePublicId: text(), // QUO- when an offer went out
    nextFollowUpAt: text(), // YYYY-MM-DD
    wonAt: integer(),
    lostAt: integer(),
    lostReason: text(),
    notes: text(),
    createdByUserId: text(),
  },
  (t) => [
    index("leads_org").on(t.organizationId),
    uniqueIndex("leads_public").on(t.organizationId, t.publicId),
    index("leads_stage").on(t.organizationId, t.stage),
    index("leads_followup").on(t.organizationId, t.nextFollowUpAt),
    foreignKey({
      name: "leads_customer_fk",
      columns: [t.organizationId, t.customerPublicId],
      foreignColumns: [customers.organizationId, customers.publicId],
    }),
  ],
);

export const leadActivities = sqliteTable(
  "lead_activities",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // LDA-XXXXXXXX
    ...syncState(),
    leadPublicId: text().notNull(),
    kind: text().notNull(), // note | call | email | meeting | stage_change
    body: text(),
    happenedAt: integer().notNull(),
    createdByUserId: text(),
  },
  (t) => [
    index("lead_act_org").on(t.organizationId),
    uniqueIndex("lead_act_public").on(t.organizationId, t.publicId),
    index("lead_act_lead").on(t.organizationId, t.leadPublicId),
    foreignKey({
      name: "lead_act_lead_fk",
      columns: [t.organizationId, t.leadPublicId],
      foreignColumns: [leads.organizationId, leads.publicId],
    }),
  ],
);

export type Lead = typeof leads.$inferSelect;
export type LeadActivity = typeof leadActivities.$inferSelect;

// ── settings ────────────────────────────────────────────────────────────────

/**
 * The business file's settings: one row, absent until the owner first saves.
 * `data` holds the payment, procurement and (until the internal schedule)
 * booking settings as JSON.
 */
export const settings = sqliteTable(
  "settings",
  {
    id: pk(),
    ...orgTimestamps(),
    ...syncState(),
    baseRegisterAmount: money(),
    currency: text(),
    data: text({ mode: "json" }),
  },
  (t) => [uniqueIndex("settings_org").on(t.organizationId)],
);

export type Settings = typeof settings.$inferSelect;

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

// ── attachments ─────────────────────────────────────────────────────────────

/**
 * Uploaded files (today: customer and supplier avatars), kept as rows so they
 * are encrypted with the records that point at them (`avatarKey` holds the id).
 */
export const files = sqliteTable(
  "files",
  {
    id: pk(),
    organizationId: text().notNull(),
    createdAt: integer().notNull(),
    mimeType: text().notNull(),
    data: blob({ mode: "buffer" }).notNull(),
  },
  (t) => [index("files_org").on(t.organizationId)],
);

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

// ── agent grants ────────────────────────────────────────────────────────────

/**
 * Permissions for named AI agents to read through the local connector. The
 * token is shown once and only its SHA-256 is kept, so a grant works only on
 * this business file. What the agent's client reports about itself is a
 * display label the service keeps in memory, never stored. A revoked grant keeps its row.
 */
/** The areas an agent grant switches on or off, grouped as the sidebar groups the pages. */
export const AGENT_AREAS = ["sales", "stock", "purchasing", "schedule", "workshop", "stays", "business"] as const;
export type AgentArea = (typeof AGENT_AREAS)[number];
/** The logos a grant can show (src/components/agents/agent-icons.tsx); "other" is the generic robot. */
export const AGENT_ICONS = [
  "claude", "openai", "gemini", "copilot", "cursor", "windsurf", "mistral", "perplexity",
  "deepseek", "grok", "meta", "ollama", "lmstudio", "other",
] as const;

export const agentGrants = sqliteTable(
  "agent_grants",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // AGT-XXXXXXXX
    agentName: text().notNull(),
    tokenHash: text().notNull(),
    revokedAt: integer(),
    // What this agent may do (#81, src/local/agent-policy.ts). The defaults are what a grant
    // made before these columns allowed: reading the catalog and stock, without prices.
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
    // The logo the window shows for this agent (AGENT_ICONS); null shows one guessed from its name.
    icon: text(),
  },
  (t) => [
    uniqueIndex("agent_grants_public").on(t.organizationId, t.publicId),
    uniqueIndex("agent_grants_token").on(t.tokenHash),
  ],
);

// ── saved reports ───────────────────────────────────────────────────────────

/**
 * A report builder definition the owner saved (RPT-): disposable config, with
 * idempotent saves and soft delete but no History entries.
 */
export const savedReports = sqliteTable(
  "saved_reports",
  {
    id: pk(),
    ...orgTimestamps(),
    publicId: text().notNull(), // RPT-XXXXXXXX
    ...syncState(),
    name: text().notNull(),
    // { source, metric: { field, agg }, groupBy, filters: [{ field, value }], dateRange: { from, to }, chartType, sort }
    config: text({ mode: "json" }).notNull(),
    createdByUserId: text(),
  },
  (t) => [
    index("saved_reports_org").on(t.organizationId),
    uniqueIndex("saved_reports_public").on(t.organizationId, t.publicId),
  ],
);

export type SavedReport = typeof savedReports.$inferSelect;

// ── notifications ───────────────────────────────────────────────────────────

/** A related action a notification keeps: a label (an English t() key or text as shown) and an in-app route. */
export type NotificationAction = { label: string; to: string };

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
    organizationId: text().notNull(),
    createdAt: integer().notNull(),
    source: text().notNull(), // toast | update | attention
    kind: text().notNull(), // success | error | warning | info
    title: text().notNull(),
    body: text(),
    actions: text({ mode: "json" }).$type<NotificationAction[]>().notNull(),
    // An attention row's reminder (category, entityId, amount, date, meta), so the window can word it in its language.
    attention: text({ mode: "json" }).$type<Record<string, unknown>>(),
    readAt: integer(),
    dismissedAt: integer(),
    dedupeKey: text(),
  },
  (t) => [
    index("notifications_org_created").on(t.organizationId, t.createdAt),
    uniqueIndex("notifications_dedupe").on(t.organizationId, t.dedupeKey),
  ],
);

export type NotificationRow = typeof notifications.$inferSelect;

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
