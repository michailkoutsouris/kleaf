// Public ids (CUS-XXXXXXXX, …): a record's stable id. The service draws every
// one (service/src/lib/publicIds.ts); the window sends a new record without an
// id. One alphabet, one shape and one prefix per kind of record.

const PUBLIC_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const PUBLIC_ID_SUFFIX_LENGTH = 8;
const PUBLIC_ID_PATTERN = /^[A-Z]{3}-[A-Z0-9]{8}$/;

/** The prefix of each kind of record's id, by its table (or, for tax codes and groups, its settings list). */
export const PUBLIC_ID_PREFIXES = {
  productServiceTemplates: "TPL",
  productsServices: "PSV",
  productInventoryComponents: "CMP",
  productServiceSuppliers: "PSS",
  productServiceBundleComponents: "PBC",
  customers: "CUS",
  personnel: "PER",
  customerSales: "SAL",
  recurringSales: "RSL",
  customerSaleItems: "SLI",
  customerSaleItemStockImpacts: "SSI",
  payments: "PAY",
  saleReturns: "RET",
  saleReturnItems: "RTI",
  invoices: "INV",
  fiscalDocuments: "FDC",
  inventorySuppliers: "SUP",
  inventorySupplierContacts: "SPC",
  inventoryCategories: "CTG",
  inventoryItems: "ITM",
  inventoryItemSuppliers: "IAS",
  inventoryStockMovements: "MOV",
  inventoryStockCounts: "CNT",
  inventoryStockCountItems: "CTI",
  purchaseOrders: "POR",
  recurringExpenses: "REX",
  purchaseOrderItems: "POI",
  purchaseOrderReceipts: "RCT",
  purchaseOrderReceiptItems: "RCI",
  bookings: "BKG",
  registerClosures: "RCL",
  vehicles: "VEH",
  repairOrders: "ROR",
  repairOrderItems: "ROI",
  jobHours: "JHR",
  serviceAppointments: "APT",
  vehicleSalesListings: "VSL",
  rentalAgreements: "RNT",
  calendarSources: "CLS",
  calendarEvents: "CAL",
  savedReports: "RPT",
  locations: "LOC",
  vehicleCheckIns: "VCI",
  quotes: "QUO",
  quoteItems: "QUI",
  priceLists: "PLS",
  priceListItems: "PLI",
  inventorySerials: "SER",
  inventoryLots: "LTN",
  workShifts: "WSH",
  staffAvailability: "SAV",
  leads: "LED",
  leadActivities: "LDA",
  agentGrants: "AGT",
  taxCodes: "TAX",
  taxGroups: "TXG",
} as const;

export type PublicIdTableName = keyof typeof PUBLIC_ID_PREFIXES;
export type PublicIdPrefix = (typeof PUBLIC_ID_PREFIXES)[PublicIdTableName];

/** A new id with `prefix`, its suffix drawn from `randomBytes` (the system's random source unless a caller seeds it). */
export function publicIdWith(
  prefix: PublicIdPrefix,
  randomBytes: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes),
): string {
  const bytes = randomBytes(new Uint8Array(PUBLIC_ID_SUFFIX_LENGTH));
  return `${prefix}-${Array.from(bytes, (byte) => PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length]).join("")}`;
}

/** A text where an id belongs: the caller's mistake, which the service answers as one (service/src/lib/rpc-error.ts). */
export class InvalidPublicId extends Error {
  constructor(readonly value: string) {
    super("Invalid public ID");
    this.name = "InvalidPublicId";
  }
}

/** The id in its stored form (trimmed, upper case); throws InvalidPublicId for one that isn't an id. */
export function normalizePublicId(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (!PUBLIC_ID_PATTERN.test(normalized)) throw new InvalidPublicId(value);
  return normalized;
}

/** As normalizePublicId, but null for a missing or malformed id, so a lookup can answer "not found". */
export function safeNormalizePublicId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return PUBLIC_ID_PATTERN.test(normalized) ? normalized : null;
}
