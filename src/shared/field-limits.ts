// The longest text each field takes: one value per field, read by the window's
// form schemas (src/features/*/form-schemas.ts) and the service's argument schema
// (src/shared/rpc-schemas), so the form never accepts what the service
// refuses. service/tests/field-limits.test.ts checks the two sides agree.

/** A vehicle's odometer reading. */
export const MILEAGE_MAX = 99_999_999;

/**
 * A vehicle's model year: 1900 to next year (fixed when the module loads), the
 * same range for the Year picker and the service.
 */
export const MODEL_YEAR = { min: 1900, max: new Date().getUTCFullYear() + 1 } as const;

/** The bank account documents print (Settings → Bank account). */
export const PAYMENT_ACCOUNT_MAX = { beneficiary: 70, bic: 11 } as const;

/** A record's notes (NotesSection). */
export const NOTES_MAX = 2000;

/** The shortest name a customer or supplier takes, on both sides: one character keeps every stored record valid. */
export const NAME_MIN = 1;

/** What the record search takes: shorter finds too much, longer is no name anyone types. */
export const SEARCH_QUERY_LIMITS = { min: 2, max: 200 } as const;

/** The most rows a list read returns at once (its pageSize cap); a window that wants them all asks for this many. */
/** How many rows a record's own list may hold, for its form and its RPC alike. */
export const RECORD_LIST_MAX = { supplierContacts: 1000, supplierLinks: 1000 } as const;

export const LIST_MAX = {
  activity: 300,
  inventoryItems: 500,
  suppliers: 500,
  purchaseOrders: 500,
  stockMovements: 200,
  stockCounts: 200,
  checkInLog: 1000,
  reportRows: 1000,
} as const;

/**
 * How many rows a "most recent" list returns when the caller names no limit.
 * Every other list read (records, pickers, page data, search) returns every
 * live row unless the caller asks for fewer.
 */
export const RECENT_LIST_DEFAULT = {
  activity: 200,
  stockMovements: 100,
  stockCounts: 100,
  templates: 100,
} as const;

/** A country as typed or picked, before it becomes its code. */
export const COUNTRY_MAX = 100;

/** A currency code as typed or picked. */
export const CURRENCY_MAX = 10;

/** A party's email and phone (customers, suppliers and their contacts, guests). */
export const CONTACT_MAX = { email: 255, phone: 30 } as const;

/** A party's address (AddressFields). */
export const ADDRESS_MAX = { address: 255, city: 100, postalCode: 20, region: 100 } as const;

/** A tax identity, the one limit per field for parties, staff and the business profile (TaxIdField). */
export const TAX_IDENTITY_MAX = { taxId: 32, taxOffice: 200 } as const;

/** One line of an order or a document: its description and its notes. */
export const LINE_MAX = { description: 500, notes: 500 } as const;

export const CUSTOMER_MAX = { fullName: 200, companyName: 200 } as const;

export const BOOKING_MAX = { propertyName: 200, platformBookingId: 100, guestName: 200 } as const;

export const INVENTORY_CATEGORY_MAX = { name: 100, description: 500 } as const;

export const INVENTORY_ITEM_MAX = {
  sku: 100,
  barcode: 100,
  name: 255,
  description: 2000,
  unit: 20,
} as const;

/** A supplier link's own code for what it sells, an inventory item's or a catalog entry's (SupplierLinkCard). */
export const SUPPLIER_LINK_MAX = { supplierSku: 100 } as const;

export const SUPPLIER_MAX = {
  name: 100,
  legalName: 200,
  website: 255,
  bankName: 200,
  /** A contact person's name and role. */
  contactName: 100,
  contactRole: 100,
} as const;

export const PURCHASE_ORDER_MAX = { shippingAddress: 1000 } as const;

export const CATALOG_ITEM_MAX = {
  customName: 255,
  unitLabel: 50,
  categoryCode: 50,
  categoryLabel: 255,
  templateName: 255,
  templateDescription: 1000,
} as const;

/** A stock movement's batch or lot number. */
export const BATCH_NUMBER_MAX = 100;

/** A tracked unit's serial number, or a lot's number. */
export const TRACKING_CODE_MAX = 120;

/** The longest warranty a serial or an item takes, in months. */
export const WARRANTY_MONTHS_MAX = 240;

/** A price list's name, and its adjustment in percent (-100 is free, 1000 is eleven times the price). */
export const PRICE_LIST_MAX = { name: 200, adjustment: { min: -100, max: 1000 }, tierMinQuantity: 1 } as const;

/** The most starter templates one search lists: more than the starter catalog holds, so a page can ask for them all. */
export const TEMPLATE_LIST_MAX = 2000;

export const BUSINESS_PROFILE_MAX = {
  companyName: 200,
  ...TAX_IDENTITY_MAX,
  registryNumber: 50,
  registryOffice: 200,
  businessProfession: 200,
  ...ADDRESS_MAX,
} as const;

export const VEHICLE_MAX = {
  vin: 17,
  licensePlate: 15,
  make: 100,
  model: 100,
  trim: 100,
  color: 60,
} as const;

/** What the customer reported, what was found and what is advised. */
export const REPAIR_ORDER_MAX = { complaint: 2000, diagnosis: 2000, recommendation: 2000 } as const;

/** What one entry of job hours takes: one person's hours on one order in one day, to two places. */
export const JOB_HOURS = { min: 0.01, max: 24, decimals: 2 } as const;

/** A walk-in's name, phone and email, and the bay or chair it is booked into. */
export const APPOINTMENT_MAX = { customerName: 200, bayLabel: 60 } as const;

export const LISTING_MAX = { description: 4000, featurePoint: 200 } as const;

/** A rental's pickup and return place. */
export const RENTAL_MAX = { location: 255 } as const;

export const PERSONNEL_MAX = {
  name: 120,
  department: 120,
  officialTitleCode: 32,
  taxId: TAX_IDENTITY_MAX.taxId,
  socialInsuranceNumber: 64,
  emergencyContactName: 160,
} as const;

/** A tax code's or tax group's name and a tax code's note, in each language. */
export const TAX_WORDING_MAX = { name: 200, note: 2000 } as const;

export const LEAD_MAX = { title: 300, contactName: 200, companyName: 200 } as const;

export const LOCATION_MAX = { name: 200, code: 40 } as const;

/** A vehicle's plate on a movement record (a check-in, a delivery note), as typed. */
export const MOVEMENT_PLATE_MAX = 20;

/** A delivery note's loading and unloading addresses. */
export const DELIVERY_ADDRESS_MAX = 500;

/** A fiscal document issued outside the app: its number and the tax authority's mark. */
export const FISCAL_DOCUMENT_MAX = { documentNumber: 200, authorityMark: 200 } as const;

/** A local calendar's name, and one of its events' title and description. */
export const CALENDAR_MAX = { title: 80, eventTitle: 500, eventDescription: 5000 } as const;

/** A saved report's name. */
export const REPORT_NAME_MAX = 200;

/** A recurring expense's name. */
export const RECURRING_EXPENSE_NAME_MAX = 500;

/** What a record's file may be: a photo the window made smaller, or a PDF as it is. */
export const RECORD_FILE_TYPES = ["image/jpeg", "application/pdf"] as const;
export const RECORD_FILE_MAX = { name: 255, megabytes: 10 } as const;

/** The image types an avatar may be stored as. */
export const AVATAR_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type AvatarMimeType = (typeof AVATAR_MIME_TYPES)[number];
