// Port of convex/lib/publicIds.ts — stable client-facing IDs (CUS-XXXXXXXX, …).
const PUBLIC_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const PUBLIC_ID_SUFFIX_LENGTH = 8;
const MAX_PUBLIC_ID_ATTEMPTS = 32;

export const PUBLIC_ID_PATTERN = /^[A-Z]{3}-[A-Z0-9]{8}$/;

export const PUBLIC_ID_PREFIXES = {
  productServiceTemplates: "TPL",
  productsServices: "PSV",
  productInventoryComponents: "CMP",
  productServiceSuppliers: "PSS",
  productServiceBundleComponents: "PBC",
  customers: "CUS",
  personnel: "PER",
  customerSales: "SAL",
  customerSaleItems: "SLI",
  customerSaleItemStockImpacts: "SSI",
  invoices: "INV",
  fiscalDocuments: "FDC",
  inventorySuppliers: "SUP",
  inventorySupplierContacts: "SPC",
  inventoryCategories: "CTG",
  inventoryItems: "ITM",
  inventoryItemSuppliers: "IAS",
  inventoryStockMovements: "MOV",
  purchaseOrders: "POR",
  recurringExpenses: "REX",
  purchaseOrderItems: "POI",
  purchaseOrderReceipts: "RCT",
  purchaseOrderReceiptItems: "RCI",
  bookings: "BKG",
  registerClosures: "RCL",
  platformCredentials: "PLC",
  vehicles: "VEH",
  repairOrders: "ROR",
  repairOrderItems: "ROI",
  serviceAppointments: "APT",
  vehicleSalesListings: "VSL",
  rentalAgreements: "RNT",
  calendarSources: "CLS",
  calendarEvents: "CAL",
  savedReports: "RPT",
  locations: "LOC",
  clientRegistryEntries: "CRE",
  vehicleCheckIns: "VCI",
  quotes: "QUO",
  quoteItems: "QUI",
  priceLists: "PLS",
  priceListItems: "PLI",
  inventorySerials: "SER",
  inventoryLots: "LTN",
  workShifts: "WSH",
  leads: "LED",
  leadActivities: "LDA",
  agentGrants: "AGT",
} as const;

export type PublicIdTableName = keyof typeof PUBLIC_ID_PREFIXES;

let fillRandom = (bytes: Uint8Array) => crypto.getRandomValues(bytes);

/**
 * Draws public ids from `next` (uniform in [0, 1)) instead of the system's
 * random source until the returned restore runs: the sample business file's
 * seeded ids (src/local/sample-business.ts). Public ids are not secrets.
 */
export function drawPublicIdsFrom(next: () => number) {
  const previous = fillRandom;
  fillRandom = (bytes) => bytes.map(() => Math.floor(next() * 256));
  return () => void (fillRandom = previous);
}

function randomSuffix() {
  const bytes = fillRandom(new Uint8Array(PUBLIC_ID_SUFFIX_LENGTH));
  let suffix = "";
  for (const byte of bytes) {
    suffix += PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length];
  }
  return suffix;
}

export function normalizePublicId(value: string) {
  const normalized = value.trim().toUpperCase();
  if (!PUBLIC_ID_PATTERN.test(normalized)) {
    throw new Error("Invalid public ID");
  }
  return normalized;
}

// Non-throwing variant: returns null for missing/malformed ids so lookups can
// resolve to "not found" (404) instead of crashing with a 500.
export function safeNormalizePublicId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return PUBLIC_ID_PATTERN.test(normalized) ? normalized : null;
}

export function generatePublicIdCandidate(tableName: PublicIdTableName) {
  return `${PUBLIC_ID_PREFIXES[tableName]}-${randomSuffix()}`;
}

/**
 * Allocate a collision-free public id. `exists` checks whether a candidate is
 * already taken (org-scoped lookup lives in the caller so this stays storage
 * agnostic and reusable across tables).
 */
export async function allocatePublicId(
  tableName: PublicIdTableName,
  exists: (candidate: string) => Promise<boolean>,
) {
  for (let attempt = 0; attempt < MAX_PUBLIC_ID_ATTEMPTS; attempt += 1) {
    const candidate = generatePublicIdCandidate(tableName);
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
  throw new Error(`Unable to allocate public ID for ${tableName}`);
}
