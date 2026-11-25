// Domain data access. Business reads/writes go through the Worker RPC transport
// (`rpcQuery`/`rpcMutation`); TanStack Query caches and invalidates them.
import { businessDate, businessToday } from "@/lib/formats";
import {
  createClientMutationId,
  rpcApi,
  rpcMutation,
  rpcQuery,
} from "@/lib/rpc-client";
import {
  invalidateRpc,
  removeRpcListRow,
  removeRpcPageRow,
  upsertRpcListRow,
  upsertRpcPageRow,
} from "@/lib/query-client";
import { normalizeCountryToAlpha3 } from "@/shared/country";
import { normalizeCurrencyCode } from "@/shared/currency";
import { isPhonePrefixOnly, normalizePhoneToE164 } from "@/shared/phone";
import type { LineTax } from "@/shared/tax-engine";

const DEFAULT_COUNTRY_ALPHA3 = "GRC";
const DEFAULT_BASE_REGISTER_AMOUNT = 100;

function createOptimisticId(prefix = "tmp") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function createClientSyncId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const PUBLIC_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

export function createClientPublicId(prefix: string) {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  return `${prefix}-${Array.from(bytes)
    .map((byte) => PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length])
    .join("")}`;
}

const ORGANIZATION_SETTINGS_RECORD_ID = "organization";

function calculatePurchaseOrderLineTotal(item: PurchaseOrderItem) {
  const quantityOrdered = Number(item.quantityOrdered ?? 0);
  const unitPrice = Number(item.unitPrice ?? 0);
  const discountPercent = Number(item.discountPercent ?? 0);
  const taxableAmount = quantityOrdered * unitPrice * (1 - discountPercent / 100);
  return Math.round(taxableAmount * 100) / 100;
}

function buildOptimisticPurchaseOrder(
  order: Partial<PurchaseOrder> & { items: PurchaseOrderItem[] },
  fallbackId: string,
): PurchaseOrder {
  const normalizedItems = order.items.map((item, index) => {
    const lineTotal = calculatePurchaseOrderLineTotal(item);
    return {
      ...item,
      id: item.id ?? createOptimisticId(`tmp-order-item-${index + 1}`),
      quantityReceived: Number(item.quantityReceived ?? 0),
      discountPercent: Number(item.discountPercent ?? 0),
      taxRate: Number(item.taxRate ?? 0),
      lineTotal,
    };
  });
  const lineSubtotal = normalizedItems.reduce(
    (sum, item) => sum + Number(item.lineTotal ?? 0),
    0,
  );
  // Header-only Core bills (no line items) carry the flat invoice total in
  // order.subtotal so the optimistic local-first PO mirrors what the server
  // will store.
  const subtotal =
    normalizedItems.length === 0 && Number(order.subtotal ?? 0) > 0
      ? Number(order.subtotal)
      : lineSubtotal;
  const shippingCost = Number(order.shippingCost ?? 0);
  const discountAmount = Number(order.discountAmount ?? 0);
  const total = Math.round((subtotal + shippingCost - discountAmount) * 100) / 100;
  return {
    id: order.id ?? fallbackId,
    supplierId: String(order.supplierId ?? ""),
    supplierName: order.supplierName,
    supplierEmail: order.supplierEmail,
    supplierPhone: order.supplierPhone,
    status: order.status || "draft",
    orderDate: order.orderDate || businessToday(),
    expectedDate: order.expectedDate,
    receivedDate: order.receivedDate,
    subtotal,
    taxAmount: 0,
    shippingCost,
    discountAmount,
    total,
    paidAmount: Number(order.paidAmount ?? 0),
    currency: order.currency,
    paymentStatus: order.paymentStatus || "unpaid",
    paymentMethod: order.paymentMethod,
    paymentReference: order.paymentReference,
    shippingAddress: order.shippingAddress,
    notes: order.notes,
    internalNotes: order.internalNotes,
    createdBy: order.createdBy,
    approvedBy: order.approvedBy,
    approvedAt: order.approvedAt,
    createdAt: order.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    itemCount: normalizedItems.length,
    items: normalizedItems,
    receipts: order.receipts ?? [],
  };
}

function toCanonicalCountry(
  value: string | null | undefined,
  fallback?: string,
) {
  const normalized = normalizeCountryToAlpha3(value);
  if (normalized) {
    return normalized;
  }

  return fallback;
}

function toOptionalCanonicalCountry(value: string | null | undefined) {
  return toCanonicalCountry(value);
}

function toCanonicalPhone(
  value: string | null | undefined,
  context: {
    country?: string | null | undefined;
    countryCode?: string | null | undefined;
    defaultCountryAlpha2?: string | null | undefined;
  } = {},
  fallback?: string,
) {
  const normalized = normalizePhoneToE164(value, context);
  if (normalized) {
    return normalized;
  }

  return fallback;
}

function toOptionalCanonicalPhone(
  value: string | null | undefined,
  context: {
    country?: string | null | undefined;
    countryCode?: string | null | undefined;
    defaultCountryAlpha2?: string | null | undefined;
  } = {},
) {
  return toCanonicalPhone(value, context);
}

function toCompatiblePhone(
  value: string | null | undefined,
  context: {
    country?: string | null | undefined;
    countryCode?: string | null | undefined;
    defaultCountryAlpha2?: string | null | undefined;
  } = {},
) {
  const normalized = toOptionalCanonicalPhone(value, context);
  if (normalized) {
    return normalized;
  }

  const trimmed = value?.trim() ?? "";
  if (!trimmed || isPhonePrefixOnly(trimmed, context)) {
    return undefined;
  }

  return trimmed;
}

/**
 * Returns headers for authenticated API requests.
 * With Better Auth cookie sessions, auth is handled by cookies automatically.
 * All fetch calls using these headers should also include `credentials: "include"`.
 */
export const getAuthHeaders = () => {
  return {
    "Content-Type": "application/json",
  };
};

export interface Supplier {
  id: number | string;
  name: string;
  taxId: string;
  phone?: string;
  email?: string;
   createdAt?: string;
   updatedAt?: string;
   version?: number;
}

export interface Bill {
  id: number | string;
  supplierId: number | string;
  /** Expense title. Order-based expenses use the PO id; header-only expenses
   *  use their free-text title (stored in the PO notes), else the id. */
  name?: string;
  amount: number;
  status: "unpaid" | "partially_paid" | "paid";
  paidAmount: number;
  date: string;
  createdAt?: string;
   updatedAt?: string;
   version?: number;
   hasItemLines?: boolean;
   orderStatus?: string;
}

export interface DailySale {
  id: number | string;
  date: string;
  posAmount: number;
  totalAmount: number;
  registerAmount: number;
  openingCash?: number;
  createdAt?: string;
  updatedAt?: string;
  version?: number;
}

export interface CustomerSaleRecord {
  id: string;
  customerId: string | null;
  customerName: string;
  companyName?: string;
  date: string;
  /** The gross: what the customer pays. */
  amount: number;
  /** Sums of the lines' rounded net and tax. */
  netAmount?: number;
  taxAmount?: number;
  paymentMethod: string;
  paymentStatus?: "paid" | "partial" | "unpaid";
  paidAmount?: number;
  notes?: string;
  items: CustomerSaleItemRecord[];
}

export interface CustomerSaleItemRecord {
  id?: string;
  catalogItemId: string;
  templateId?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  /** Lines saved before tax groups; a line's taxes are in `taxes` now. */
  vatRate?: number;
  lineTotal: number;
  /** The tax group the line used, its net and tax, and the codes as they were when saved. */
  taxGroupId?: string | null;
  netAmount?: number;
  taxAmount?: number;
  taxes?: LineTax[];
  notes?: string | null;
  name?: string | null;
  unitLabel?: string | null;
  categoryCode?: string | null;
  categoryLabel?: string | null;
}

interface CustomerSaleItemStockImpact {
  id: string;
  customerSaleId: string;
  customerSaleItemId: string;
  inventoryItemId: string;
  quantityConsumed: number;
  impactSource: "linked_inventory" | "made_in_house_component" | "bundle_child";
  sourceProductServiceId?: string;
  sourceProductServicePublicId?: string;
  stockMovementId?: string;
  reversalMovementId?: string;
  notes?: string;
}

export type ProductServiceItemType = "product" | "service" | "bundle";

export interface ProductServiceTemplate {
  id: string;
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  itemType: ProductServiceItemType;
  vatRate: number;
  unitLabel: string;
  description?: string;
  sectorCode?: string | null;
  sectorLabel?: string | null;
}

export interface StoreCatalogItem {
  id: string;
  templateId: string;
  customName: string;
  defaultPrice: number;
  vatRate: number;
  /** The item's default tax group (an id from settings); none means the business default. */
  taxGroupId?: string | null;
  itemType: ProductServiceItemType;
  unitLabel: string;
  isActive: boolean;
  isPotentialSale?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  managedFromInventory?: boolean;
  linkedInventoryItemId?: string | null;
  linkedInventoryItemName?: string | null;
  isMadeInHouse?: boolean;
  supplierCount?: number;
  compositionType?: "inventory_components" | "bundle" | "none";
  componentCount?: number;
  locationId?: string | null;
}

export interface CatalogItemFormValues {
  customName: string;
  defaultPrice: number;
  vatRate: number;
  taxGroupId?: string | null;
  unitLabel: string;
  /** The owner's choice; a classification code never decides it. */
  itemType?: ProductServiceItemType;
  notes?: string | null;
  locationId?: string | null;
}

export interface ManualTemplatePayload {
  categoryCode?: string;
  categoryLabel?: string;
  templateName: string;
  itemType: ProductServiceItemType;
  vatRate?: number;
  unitLabel?: string;
  description?: string;
}

interface CatalogItemCreatePayload extends CatalogItemFormValues {
  id?: string;
  templateId?: string;
  template?: ProductServiceTemplate;
  manualTemplate?: ManualTemplatePayload;
  isPotentialSale?: boolean;
  isMadeInHouse?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
}

type CatalogItemUpdatePayload = Partial<CatalogItemFormValues> & {
  isActive?: boolean;
  isPotentialSale?: boolean;
  isMadeInHouse?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
};

export interface Settings {
  baseRegisterAmount: number;
  /** The business currency (ISO 4217); null until setup or the owner chooses one. */
  currency: string | null;
  /** The business country (a country preset's key) chosen at setup; null in a business file from before setup asked. */
  country?: string | null;
  version?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  baseRegisterAmount: DEFAULT_BASE_REGISTER_AMOUNT,
  currency: null,
};

function normalizeSettingsRecord(
  settings: Partial<Settings> | null | undefined,
): Settings {
  const baseRegisterAmount = Number(
    settings?.baseRegisterAmount ?? DEFAULT_BASE_REGISTER_AMOUNT,
  );

  return {
    baseRegisterAmount: Number.isFinite(baseRegisterAmount)
      ? baseRegisterAmount
      : DEFAULT_BASE_REGISTER_AMOUNT,
    currency: normalizeCurrencyCode(settings?.currency) ?? null,
    version:
      typeof settings?.version === "number" ? settings.version : undefined,
  };
}

// ============ INVENTORY TYPES ============

type InventorySupplierStatus = "active" | "inactive" | "pending";
export type InventorySupplierType =
  | "manufacturer"
  | "distributor"
  | "wholesaler"
  | "retailer"
  | "service_provider"
  | "other";
export type InventorySupplierPaymentMethod =
  | "bank_transfer"
  | "cash"
  | "check"
  | "credit_card"
  | "other";
export type InventorySupplierPaymentTerms =
  | "immediate"
  | "net_7"
  | "net_15"
  | "net_30"
  | "net_45"
  | "net_60"
  | "net_90"
  | "custom";

export interface InventorySupplierContact {
  id?: string;
  name: string;
  role?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  isPrimary?: boolean;
  notes?: string;
}

export interface InventorySupplier {
  id: string;
  name: string;
  legalName?: string;
  avatarUrl?: string | null;
  taxId?: string;
  taxOffice?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  website?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  status?: InventorySupplierStatus; // Optional - defaults to active
  supplierType: InventorySupplierType;
  paymentTerms: InventorySupplierPaymentTerms;
  paymentMethod: InventorySupplierPaymentMethod;
  creditLimit?: number;
  currency: string;
  bankName?: string;
  bankIban?: string;
  rating?: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  contacts?: InventorySupplierContact[];
  itemCount?: number;
  productCount?: number;
  openOrderCount?: number;
}

export interface InventoryCategory {
  id: string;
  name: string;
  description?: string;
  parentId?: string;
  sortOrder: number;
  itemCount?: number;
}

export type InventoryItemStatus = "active" | "inactive" | "discontinued";

export interface InventoryItemSupplier {
  id?: string;
  supplierId: string;
  supplierName?: string;
  supplierSku?: string;
  costPrice?: number;
  leadTimeDays?: number;
  minimumOrderQty?: number;
  isPreferred?: boolean;
}

export interface InventoryStockMovement {
  id: string;
  itemId?: string;
  movementType:
    | "in"
    | "out"
    | "adjustment"
    | "transfer"
    | "sale"
    | "return"
    | "damaged"
    | "expired"
    | "initial";
  quantity: number;
  stockBefore?: number;
  stockAfter?: number;
  unitCost?: number;
  referenceType?: string;
  referenceId?: string;
  batchNumber?: string;
  expiryDate?: string;
  notes?: string;
  createdAt?: string;
  createdBy?: number;
}

export interface InventoryStockCountItem {
  id: string;
  stockCountId: string;
  itemId: string;
  expectedQuantity?: number;
  countedQuantity?: number;
  varianceQuantity?: number;
  status?: "pending" | "counted" | "reconciled";
  notes?: string;
}

export interface InventoryStockCount {
  id: string;
  countNumber?: string;
  countType?: string;
  status?: "draft" | "in_progress" | "completed" | "reconciled";
  scheduledAt?: string;
  completedAt?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  items?: InventoryStockCountItem[];
}

export interface InventoryItem {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  description?: string;
  categoryId?: string;
  categoryName?: string;
  unit: string;
  costPrice: number;
  sellingPrice?: number;
  wholesalePrice?: number;
  currentStock: number;
  reservedStock?: number;
  minimumStock: number;
  reorderPoint: number;
  reorderQuantity: number;
  primarySupplierId?: string;
  primarySupplierName?: string;
  location?: string;
  locationId?: string | null;
  weightKg?: number;
  status: InventoryItemStatus;
  trackStock: boolean;
  allowNegativeStock: boolean;
  trackingMode?: "serial" | "lot" | null;
  warrantyMonths?: number | null;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  lowStock?: boolean;
  isSellable?: boolean;
  linkedCatalogItemId?: string;
  linkedCatalogItemName?: string;
  linkedCatalogSummary?: {
    id: string;
    customName: string;
    templateId?: string;
    itemType: ProductServiceItemType;
    isActive: boolean;
    isMadeInHouse?: boolean;
  };
  suppliers?: InventoryItemSupplier[];
  recentMovements?: InventoryStockMovement[];
}

interface InventoryItemSellableConfig {
  enabled: boolean;
  templateId?: string;
  isMadeInHouse?: boolean;
  manualTemplate?: ManualTemplatePayload;
}

type InventoryItemSavePayload = Partial<InventoryItem> & {
  sellableConfig?: InventoryItemSellableConfig;
};

export interface ProductSupplierLink {
  id: string;
  productId: string;
  productName: string;
  itemType: ProductServiceItemType;
  supplierId: string;
  supplierName: string;
  supplierSku?: string;
  costPrice?: number;
  leadTimeDays?: number;
  minimumOrderQty?: number;
  isPrimary?: boolean;
  notes?: string;
}

export interface ProductBundleComponent {
  id: string;
  childProductId: string;
  childProductName: string;
  childProductType: ProductServiceItemType;
  childManagedFromInventory?: boolean;
  childIsMadeInHouse?: boolean;
  quantityRequired: number;
  notes?: string;
}

export type PurchaseOrderStatus =
  | "draft"
  | "pending"
  | "approved"
  | "ordered"
  | "partial"
  | "received"
  | "cancelled"
  | "closed";
export type PurchaseOrderPaymentStatus = "unpaid" | "partial" | "paid";

export interface PurchaseOrderItem {
  id?: string;
  itemId: string;
  sku?: string;
  itemName?: string;
  description?: string;
  quantityOrdered: number;
  quantityReceived?: number;
  unitPrice: number;
  discountPercent?: number;
  taxRate?: number;
  lineTotal?: number;
  notes?: string;
}

interface PurchaseOrderReceipt {
  id: string;
  receivedDate: string;
  notes?: string;
  createdAt?: string;
  items?: {
    id?: string;
    itemId: string;
    orderItemId?: string;
    quantityReceived: number;
    notes?: string;
  }[];
}

export interface PurchaseOrder {
  id: string;
  supplierId: string;
  supplierName?: string;
  supplierEmail?: string;
  supplierPhone?: string;
  status: PurchaseOrderStatus;
  orderDate: string;
  expectedDate?: string;
  receivedDate?: string;
  subtotal: number;
  taxAmount: number;
  shippingCost?: number;
  discountAmount?: number;
  total: number;
   paidAmount?: number;
  currency: string;
  paymentStatus: PurchaseOrderPaymentStatus;
  paymentMethod?: string;
  paymentReference?: string;
  shippingAddress?: string;
  notes?: string;
  internalNotes?: string;
  createdBy?: number;
  approvedBy?: number;
  approvedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  itemCount?: number;
  locationId?: string | null;
  items?: PurchaseOrderItem[];
  receipts?: PurchaseOrderReceipt[];
}

type ReceivePurchaseOrderOptions = {
  receiptId?: string;
  receiptItemIds?: string[];
  clientMutationId?: string;
};

export interface ProductInventoryComponent {
  id?: string;
  inventoryItemId: string;
  sku?: string;
  itemName?: string;
  unit?: string;
  currentStock?: number;
  itemCostPrice?: number;
  quantityRequired: number;
  unitCost: number;
  wastePercent?: number;
  notes?: string;
  totalCost?: number;
}

interface ProductComponentCost {
  productId: string;
  productName?: string;
  totalComponentCost: number;
  componentCount: number;
}

type ApiRow = Record<string, unknown>;

const isNumericId = (value: string | number) => /^\d+$/.test(String(value));

const isTemporaryId = (value: string | number | undefined | null): value is string =>
  typeof value === "string" && value.startsWith("tmp-");

const hasPersistedId = (value: string | number | undefined | null) =>
  value !== undefined &&
  value !== null &&
  value !== "" &&
  // Numeric 0 is the long-standing sentinel for "no id yet" across dialogs
  // (BillDialog, CoreSupplierDialog, etc). Auto-increment SQL ids start at 1,
  // and Convex public ids are strings — there is no real record with id === 0.
  value !== 0 &&
  !isTemporaryId(value);

const isConvexRecordId = (value: string | number | undefined | null): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  !isNumericId(value) &&
  !isTemporaryId(value);

const ensureConvexCoreProcurementUnified = async (): Promise<void> => {
  return;
};

// ============ SUPPLIERS ============

const mapInventorySupplierToCoreSupplier = (
  supplier: Pick<
    InventorySupplier,
    "id" | "name" | "taxId" | "phone" | "email" | "createdAt" | "updatedAt"
  >,
): Supplier => ({
  id: supplier.id,
  name: supplier.name,
  taxId: supplier.taxId ?? "",
  phone: toCompatiblePhone(supplier.phone, { defaultCountryAlpha2: "GR" }),
  email: supplier.email || undefined,
  createdAt: supplier.createdAt,
  updatedAt: supplier.updatedAt,
  version: 1,
});

// Core page mutations are server-authoritative: direct RPC, then invalidate
// the TanStack queries that display the affected rows.
const CORE_SUPPLIER_RPC_QUERIES = [
  "pageData.getCorePageData",
  "pageData.getDashboardPageData",
  "pageData.getProcurementPageData",
  "inventory.listInventorySuppliers",
] as const;

const CORE_BILL_RPC_QUERIES = [
  "pageData.getCorePageData",
  "pageData.getDashboardPageData",
  "pageData.getProcurementPageData",
  "purchaseOrders.listPurchaseOrders",
] as const;

const CORE_SALE_RPC_QUERIES = [
  "pageData.getCorePageData",
  "pageData.getDashboardPageData",
  "pageData.getRegisterClosurePageData",
] as const;

export const saveSupplier = async (supplier: Supplier): Promise<Supplier> => {
  // A persisted supplier id is a public-id STRING ("SUP-…"); string ids count
  // as updates (hasPersistedId), matching the bill path.
  const isUpdate = hasPersistedId(supplier.id);
  const saved = await rpcMutation<
    Pick<
      InventorySupplier,
      "id" | "name" | "taxId" | "phone" | "email" | "createdAt" | "updatedAt"
    >
  >(rpcApi.inventory.upsertInventorySupplier, {
    ...(isUpdate ? { id: String(supplier.id) } : {}),
    name: supplier.name,
    taxId: supplier.taxId || undefined,
    phone:
      toOptionalCanonicalPhone(supplier.phone, {
        defaultCountryAlpha2: "GR",
      }) || undefined,
    email: supplier.email || undefined,
    clientMutationId: createClientMutationId(),
  });
  const mapped = mapInventorySupplierToCoreSupplier(saved);
  // Write-through: show the confirmed row immediately; the invalidation
  // refetch reconciles ordering/metrics in the background.
  upsertRpcPageRow("pageData.getCorePageData", "suppliers", mapped);
  upsertRpcPageRow("pageData.getDashboardPageData", "suppliers", mapped);
  invalidateRpc(CORE_SUPPLIER_RPC_QUERIES);
  return mapped;
};


// ============ BILLS ============

type SavedCorePurchaseOrder = {
  id: string;
  supplierId: string;
  status: string;
  orderDate: string;
  total: number;
  paidAmount?: number;
  paymentStatus?: "unpaid" | "partial" | "paid";
  createdAt?: string;
  updatedAt?: string;
  itemCount?: number;
};

export const saveBill = async (
  bill: Bill,
  opts?: { skipPayment?: boolean },
): Promise<Bill> => {
  const isUpdate = hasPersistedId(bill.id);
  const saved = await rpcMutation<SavedCorePurchaseOrder>(
    rpcApi.purchaseOrders.upsertPurchaseOrder,
    {
      ...(isUpdate ? { id: String(bill.id) } : {}),
      supplierId: String(bill.supplierId),
      orderDate: bill.date,
      status: (bill.orderStatus as PurchaseOrderStatus | undefined) ?? "draft",
      // Omitting payment fields leaves the server's payment status untouched
      // (sparse update) — used by the edit dialog, where payment is managed
      // separately via "Manage payment".
      ...(opts?.skipPayment
        ? {}
        : {
            paymentStatus:
              bill.status === "paid"
                ? "paid"
                : bill.status === "partially_paid"
                  ? "partial"
                  : "unpaid",
            paidAmount: bill.paidAmount,
          }),
      shippingCost: 0,
      discountAmount: 0,
      // Header-only Core bill: route the flat invoice total to the canonical
      // purchase order via subtotal. Item-bearing POs are created from the
      // Operations dialog and supply items[] instead.
      subtotal: Number(bill.amount) || 0,
      // The expense title is stored in the PO notes — but only for header-only
      // expenses, so we never overwrite an item-based order's notes.
      ...(bill.hasItemLines
        ? {}
        : { notes: bill.name?.trim() || undefined }),
      items: [],
      clientMutationId: createClientMutationId(),
    },
  );
  const mappedBill: Bill = {
    id: saved.id,
    supplierId: saved.supplierId,
    name:
      (saved.itemCount ?? 0) > 0
        ? String(saved.id)
        : bill.name?.trim() || String(saved.id),
    amount: saved.total,
    paidAmount: saved.paidAmount ?? 0,
    status:
      saved.paymentStatus === "paid"
        ? "paid"
        : saved.paymentStatus === "partial"
          ? "partially_paid"
          : "unpaid",
    date: saved.orderDate,
    createdAt: saved.createdAt,
    updatedAt: saved.updatedAt,
    hasItemLines: (saved.itemCount ?? 0) > 0,
    orderStatus: saved.status,
    version: 1,
  };
  upsertRpcPageRow("pageData.getCorePageData", "bills", mappedBill);
  upsertRpcPageRow("pageData.getDashboardPageData", "bills", mappedBill);
  invalidateRpc(CORE_BILL_RPC_QUERIES);
  return mappedBill;
};

export const deleteBill = async (id: string | number): Promise<void> => {
  await rpcMutation(rpcApi.purchaseOrders.deletePurchaseOrder, {
    id: String(id),
    clientMutationId: createClientMutationId(),
  });
  removeRpcPageRow("pageData.getCorePageData", "bills", id);
  removeRpcPageRow("pageData.getDashboardPageData", "bills", id);
  invalidateRpc(CORE_BILL_RPC_QUERIES);
};

// Payment-only update for a purchase order / bill. Sends ONLY the payment
// fields, so the order's status, line items, subtotal, shipping and discount are
// left untouched server-side (the sparse-update path). Safe for both header-only
// bills and item-based orders — used by "Manage payment" on both tabs. The
// server clamps a partial amount and derives paid/unpaid.
export const savePayment = async (
  id: string | number,
  status: Bill["status"],
  paidAmount: number,
): Promise<void> => {
  const paymentStatus =
    status === "paid" ? "paid" : status === "partially_paid" ? "partial" : "unpaid";
  await rpcMutation(rpcApi.purchaseOrders.upsertPurchaseOrder, {
    id: String(id),
    paymentStatus,
    paidAmount,
    clientMutationId: createClientMutationId(),
  });
  // Refresh both the Orders and Expenses views, the detail query, and the
  // activity log (the view dialog's payment timeline).
  invalidateRpc([...PURCHASE_ORDER_RPC_QUERIES, "activity.list"]);
};

// ============ SALES ============



type RegisterClosureMutationPayload = {
  id?: string;
  date: string;
  openingCash?: number;
  cashSales: number;
  cardSales: number;
  totalSales: number;
  closingCash: number;
  notes?: string;
  locationId?: string | null;
};

type RegisterClosureMutationOptions = {
  clientMutationId?: string;
};

const REGISTER_CLOSURE_RPC_QUERIES = [
  "registerClosures.listRegisterClosures",
  "pageData.getRegisterClosurePageData",
  "pageData.getCorePageData",
  "pageData.getDashboardPageData",
] as const;

export const saveRegisterClosure = async (
  payload: RegisterClosureMutationPayload,
  _options: RegisterClosureMutationOptions = {},
): Promise<void> => {
  const closureId = payload.id ?? createClientPublicId("RCL");
  await rpcMutation(rpcApi.registerClosures.upsertRegisterClosure, {
    id: closureId,
    syncId: closureId,
    date: payload.date,
    openingCash: payload.openingCash,
    cashSales: payload.cashSales,
    cardSales: payload.cardSales,
    totalSales: payload.totalSales,
    closingCash: payload.closingCash,
    notes: payload.notes,
    locationId: payload.locationId ?? undefined,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(REGISTER_CLOSURE_RPC_QUERIES);
};

export const deleteRegisterClosure = async (
  id: string,
  _options: RegisterClosureMutationOptions = {},
): Promise<void> => {
  await rpcMutation(rpcApi.registerClosures.deleteRegisterClosure, {
    id,
    syncId: id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(REGISTER_CLOSURE_RPC_QUERIES);
};

// ============ CUSTOMER SALES (SERVICES/REPORTS) ============

const CUSTOMER_SALE_RPC_QUERIES = [
  "customerSales.listCustomerSales",
  "pageData.getReportsPageData",
  "pageData.getCustomerServicePageData",
  "receivables.getAging",
  "receivables.getReminder",
  "customers.getCreditStatus",
  "customers.getCustomerStats",
  "customers.getCustomer",
  "inventory.listInventoryItems",
  "inventory.getInventoryItem",
  "inventory.listStockMovements",
  "inventory.listLowStockItems",
] as const;

export const getCustomerSales = async (): Promise<CustomerSaleRecord[]> =>
  rpcQuery<CustomerSaleRecord[]>(rpcApi.customerSales.listCustomerSales);

const toOptionalString = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  return String(value);
};

const toBoolean = (value: unknown, fallback = true): boolean => {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") {
      return true;
    }
    if (normalized === "false" || normalized === "0" || normalized === "no") {
      return false;
    }
  }
  return fallback;
};

export const mapSaleItemResponse = (row: ApiRow): CustomerSaleItemRecord => ({
  id: toOptionalString(row.id ?? row.itemId),
  catalogItemId: String(row.catalogItemId ?? row.store_product_service_id ?? ""),
  templateId: toOptionalString(row.templateId ?? row.template_id),
  quantity: Number(row.quantity ?? 0),
  unitPrice: Number(row.unitPrice ?? row.unit_price ?? 0),
  discountAmount: Number(row.discountAmount ?? row.discount_amount ?? 0),
  vatRate: Number(row.vatRate ?? row.vat_rate ?? 0),
  lineTotal: Number(row.lineTotal ?? row.line_total ?? 0),
  notes: (row.notes ?? null) as string | null,
  name: (row.name ?? row.customName ?? row.custom_name ?? null) as
    | string
    | null,
  unitLabel: (row.unitLabel ?? row.unit_label ?? null) as string | null,
  categoryCode: (row.categoryCode ?? row.category_code ?? null) as
    | string
    | null,
  categoryLabel: (row.categoryLabel ?? row.category_label ?? null) as
    | string
    | null,
});

export const mapTemplateResponse = (row: ApiRow): ProductServiceTemplate => {
  const template: ProductServiceTemplate = {
    id: String(row.id ?? ""),
    categoryCode: String(row.categoryCode ?? row.category_code ?? ""),
    categoryLabel: String(row.categoryLabel ?? row.category_label ?? ""),
    templateName: String(row.templateName ?? row.template_name ?? ""),
    itemType: (row.itemType ??
      row.item_type ??
      "product") as ProductServiceItemType,
    vatRate: Number(row.vatRate ?? row.vat_rate ?? 0),
    unitLabel: String(row.unitLabel ?? row.unit_label ?? "pcs"),
    description:
      row.description !== undefined && row.description !== null
        ? String(row.description)
        : undefined,
  };

  const sectorCode = row.sectorCode ?? row.sector_code;
  if (sectorCode !== undefined && sectorCode !== null) {
    template.sectorCode = String(sectorCode);
  }

  const sectorLabel = row.sectorLabel ?? row.sector_label;
  if (sectorLabel !== undefined && sectorLabel !== null) {
    template.sectorLabel = String(sectorLabel);
  }

  return template;
};

export const mapCatalogResponse = (row: ApiRow): StoreCatalogItem => ({
  id: String(row.id ?? ""),
  templateId: String(row.templateId ?? row.template_id ?? ""),
  customName: String(row.customName ?? row.custom_name ?? ""),
  defaultPrice: Number(row.defaultPrice ?? row.default_price ?? 0),
  vatRate: Number(row.vatRate ?? row.vat_rate ?? 0),
  taxGroupId: toOptionalString(row.taxGroupId) ?? null,
  itemType: (row.itemType ??
    row.item_type ??
    "product") as ProductServiceItemType,
  unitLabel: String(row.unitLabel ?? row.unit_label ?? "pcs"),
  isActive: toBoolean(row.isActive ?? row.is_active, true),
  isPotentialSale: toBoolean(
    row.isPotentialSale ?? row.is_potential_sale,
    true,
  ),
  appointmentDurationMinutes:
    row.appointmentDurationMinutes !== undefined &&
    row.appointmentDurationMinutes !== null
      ? Number(row.appointmentDurationMinutes)
      : row.appointment_duration_minutes !== undefined &&
          row.appointment_duration_minutes !== null
        ? Number(row.appointment_duration_minutes)
        : null,
  bookableOnline: toBoolean(
    row.bookableOnline ?? row.bookable_online,
    false,
  ),
  notes: (row.notes ?? null) as string | null,
  createdAt:
    row.createdAt !== undefined && row.createdAt !== null
      ? String(row.createdAt)
      : row.created_at !== undefined && row.created_at !== null
      ? String(row.created_at)
      : undefined,
  updatedAt:
    row.updatedAt !== undefined && row.updatedAt !== null
      ? String(row.updatedAt)
      : row.updated_at !== undefined && row.updated_at !== null
      ? String(row.updated_at)
      : undefined,
  categoryCode: String(row.categoryCode ?? row.category_code ?? ""),
  categoryLabel: String(row.categoryLabel ?? row.category_label ?? ""),
  templateName: String(row.templateName ?? row.template_name ?? ""),
  managedFromInventory: toBoolean(
    row.managedFromInventory ?? row.managed_from_inventory,
    false,
  ),
  linkedInventoryItemId: toOptionalString(
    row.linkedInventoryItemId ?? row.linked_inventory_item_id,
  ) ?? null,
  linkedInventoryItemName: toOptionalString(
    row.linkedInventoryItemName ?? row.linked_inventory_item_name,
  ) ?? null,
  isMadeInHouse: toBoolean(row.isMadeInHouse ?? row.is_made_in_house, false),
  supplierCount: Number(row.supplierCount ?? row.supplier_count ?? 0),
  compositionType:
    (row.compositionType ?? row.composition_type ?? "none") as
      | "inventory_components"
      | "bundle"
      | "none",
  componentCount: Number(row.componentCount ?? row.component_count ?? 0),
});

type CustomerSaleMutationPayload = {
  customerId: string | null;
  date: string;
  paymentMethod: string;
  paymentStatus?: "paid" | "partial" | "unpaid";
  paidAmount?: number;
  notes?: string;
  items: Array<{
    id?: string;
    catalogItemId: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    /** Only when the line overrides the customer's and the item's group. */
    taxGroupId?: string;
    notes?: string;
      }>;
};

type CustomerSaleMutationOptions = {
  saleId?: string;
  itemIds?: string[];
  stockMovementIds?: string[];
  reversalMovementIds?: string[];
  stockImpactIds?: string[];
  clientMutationId?: string;
};

export const saveCustomerSale = async (
  payload: CustomerSaleMutationPayload,
  options: CustomerSaleMutationOptions = {},
): Promise<void> => {
  // The Worker derives stock impacts from the sale items server-side
  // (resolveCustomerSaleStockImpacts). Client-supplied stock ids are optional
  // idempotency hints only, so no stock is computed here.
  const saleId = options.saleId ?? createClientPublicId("SAL");
  const itemIds = payload.items.map(
    (item, index) =>
      options.itemIds?.[index] ??
      (isTemporaryId(item.id) ? undefined : item.id) ??
      createClientPublicId("SLI"),
  );
  await rpcMutation(rpcApi.customerSales.upsertCustomerSale, {
    id: saleId,
    syncId: saleId,
    customerId: payload.customerId ?? undefined,
    date: payload.date,
    paymentMethod: payload.paymentMethod,
    paymentStatus: payload.paymentStatus,
    paidAmount: payload.paidAmount,
    notes: payload.notes || undefined,
    items: payload.items.map((item, index) => ({
      id: itemIds[index],
      catalogItemId: item.catalogItemId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      ...(item.taxGroupId ? { taxGroupId: item.taxGroupId } : {}),
      notes: item.notes || undefined,
      stockImpactId: options.stockImpactIds?.[index],
      stockMovementId: options.stockMovementIds?.[index],
      stockReversalMovementId: options.reversalMovementIds?.[index],
    })),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CUSTOMER_SALE_RPC_QUERIES);
};

export const updateCustomerSale = async (
  id: string,
  payload: CustomerSaleMutationPayload,
  options: CustomerSaleMutationOptions = {},
): Promise<void> => {
  // Stock impacts are re-derived server-side from the updated items; client
  // stock ids remain optional idempotency hints only.
  const itemIds = payload.items.map(
    (item, index) =>
      options.itemIds?.[index] ??
      (isTemporaryId(item.id) ? undefined : item.id) ??
      createClientPublicId("SLI"),
  );
  await rpcMutation(rpcApi.customerSales.upsertCustomerSale, {
    id,
    syncId: id,
    customerId: payload.customerId ?? undefined,
    date: payload.date,
    paymentMethod: payload.paymentMethod,
    paymentStatus: payload.paymentStatus,
    paidAmount: payload.paidAmount,
    notes: payload.notes || undefined,
    items: payload.items.map((item, index) => ({
      id: itemIds[index],
      catalogItemId: item.catalogItemId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      ...(item.taxGroupId ? { taxGroupId: item.taxGroupId } : {}),
      notes: item.notes || undefined,
      stockImpactId: options.stockImpactIds?.[index],
      stockMovementId: options.stockMovementIds?.[index],
      stockReversalMovementId: options.reversalMovementIds?.[index],
    })),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CUSTOMER_SALE_RPC_QUERIES);
};

export const deleteCustomerSale = async (id: string): Promise<void> => {
  await rpcMutation(rpcApi.customerSales.deleteCustomerSale, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CUSTOMER_SALE_RPC_QUERIES);
};

interface TemplateSearchParams {
  query?: string;
  type?: ProductServiceItemType;
  limit?: number;
  sector?: string;
}

type ConvexTemplateRow = ProductServiceTemplate;
type ConvexCatalogItemRow = StoreCatalogItem;
const CATALOG_ITEMS_COLLECTION = "catalogItems";

const CATALOG_TEMPLATE_BOOTSTRAP_LIMIT = 2000;

export const fetchProductServiceTemplates = async (
  params: TemplateSearchParams = {}
): Promise<ProductServiceTemplate[]> => {
  try {
    const data = await rpcQuery<ConvexTemplateRow[]>(rpcApi.catalog.listTemplates, {
      query: params.query || undefined,
      type: params.type || undefined,
      limit: params.limit ?? CATALOG_TEMPLATE_BOOTSTRAP_LIMIT,
      sector: params.sector || undefined,
    });
    return data;
  } catch (error) {
    console.error("Error fetching templates from Convex:", error);
    throw error;
  }
};

const CATALOG_RPC_QUERIES = [
  "catalog.listCatalogItems",
  "catalog.getCatalogItem",
  "pageData.getProductsServicesPageData",
] as const;

export const getCatalogItems = async (): Promise<StoreCatalogItem[]> =>
  rpcQuery<StoreCatalogItem[]>(rpcApi.catalog.listCatalogItems);

function buildLocalCatalogItem(
  payload: CatalogItemCreatePayload,
  id: string,
): StoreCatalogItem {
  const template = payload.template;
  const manualTemplate = payload.manualTemplate;
  const itemType = payload.itemType ?? manualTemplate?.itemType ?? template?.itemType ?? "product";
  const now = new Date().toISOString();

  return {
    id,
    templateId: payload.templateId ?? template?.id ?? id,
    customName: payload.customName,
    defaultPrice: payload.defaultPrice,
    vatRate: payload.vatRate,
    taxGroupId: payload.taxGroupId ?? null,
    itemType,
    unitLabel: payload.unitLabel,
    isActive: true,
    isPotentialSale: payload.isPotentialSale ?? true,
    appointmentDurationMinutes: payload.appointmentDurationMinutes ?? null,
    bookableOnline: payload.bookableOnline ?? false,
    notes: payload.notes ?? null,
    createdAt: now,
    updatedAt: now,
    categoryCode: manualTemplate?.categoryCode ?? template?.categoryCode ?? "",
    categoryLabel: manualTemplate?.categoryLabel ?? template?.categoryLabel ?? "",
    templateName:
      manualTemplate?.templateName ?? template?.templateName ?? payload.customName,
    managedFromInventory: false,
    linkedInventoryItemId: null,
    linkedInventoryItemName: null,
    isMadeInHouse: Boolean(payload.isMadeInHouse),
    supplierCount: 0,
    compositionType:
      itemType === "bundle"
        ? "bundle"
        : payload.isMadeInHouse
          ? "inventory_components"
          : "none",
    componentCount: 0,
  };
}

function buildCatalogMutationArgs(item: StoreCatalogItem) {
  return {
    id: item.id,
    syncId: item.id,
    templateId: item.templateId && !isTemporaryId(item.templateId)
      ? item.templateId
      : undefined,
    customName: item.customName,
    defaultPrice: item.defaultPrice,
    vatRate: item.vatRate,
    taxGroupId: item.taxGroupId ?? undefined,
    itemType: item.itemType,
    unitLabel: item.unitLabel,
    notes: item.notes || undefined,
    isActive: item.isActive,
    isPotentialSale: item.isPotentialSale ?? true,
    appointmentDurationMinutes: item.appointmentDurationMinutes ?? undefined,
    bookableOnline: item.bookableOnline ?? false,
    isMadeInHouse: item.isMadeInHouse,
  };
}

function buildCatalogCreateMutationArgs(
  item: StoreCatalogItem,
  payload: CatalogItemCreatePayload,
) {
  return {
    ...buildCatalogMutationArgs(item),
    manualTemplate: payload.manualTemplate
      ? {
          categoryCode: payload.manualTemplate.categoryCode,
          categoryLabel: payload.manualTemplate.categoryLabel,
          templateName: payload.manualTemplate.templateName,
          itemType: payload.manualTemplate.itemType,
          vatRate: payload.manualTemplate.vatRate,
          unitLabel: payload.manualTemplate.unitLabel,
          description: payload.manualTemplate.description || undefined,
        }
      : undefined,
  };
}

export const createCatalogItem = async (
  payload: CatalogItemCreatePayload,
): Promise<StoreCatalogItem> => {
  const item = buildLocalCatalogItem(
    payload,
    payload.id ?? createClientPublicId("PSV"),
  );
  const saved = await rpcMutation<StoreCatalogItem>(
    rpcApi.catalog.upsertCatalogItem,
    {
      ...buildCatalogCreateMutationArgs(item, payload),
      locationId: payload.locationId ?? undefined,
      clientMutationId: createClientMutationId(),
    },
  );
  upsertRpcListRow("catalog.listCatalogItems", saved);
  invalidateRpc(CATALOG_RPC_QUERIES);
  return saved;
};

export const updateCatalogItem = async (
  id: string,
  payload: CatalogItemUpdatePayload,
): Promise<StoreCatalogItem> => {
  // Merge over the current server row so a partial patch never clears
  // unspecified fields.
  const existing = (await getCatalogItems()).find((item) => item.id === id);
  if (!existing) {
    throw new Error("Catalog item not found");
  }

  const item: StoreCatalogItem = {
    ...existing,
    customName: payload.customName ?? existing.customName,
    defaultPrice: payload.defaultPrice ?? existing.defaultPrice,
    vatRate: payload.vatRate ?? existing.vatRate,
    taxGroupId: payload.taxGroupId !== undefined ? payload.taxGroupId : existing.taxGroupId,
    itemType: payload.itemType ?? existing.itemType,
    unitLabel: payload.unitLabel ?? existing.unitLabel,
    notes:
      payload.notes !== undefined ? payload.notes ?? null : existing.notes ?? null,
    isActive: payload.isActive ?? existing.isActive,
    isPotentialSale: payload.isPotentialSale ?? existing.isPotentialSale ?? true,
    appointmentDurationMinutes:
      payload.appointmentDurationMinutes !== undefined
        ? payload.appointmentDurationMinutes
        : existing.appointmentDurationMinutes,
    bookableOnline: payload.bookableOnline ?? existing.bookableOnline ?? false,
    isMadeInHouse:
      payload.isMadeInHouse !== undefined
        ? payload.isMadeInHouse
        : existing.isMadeInHouse,
    compositionType:
      (payload.itemType ?? existing.itemType) === "bundle"
        ? "bundle"
        : payload.isMadeInHouse !== undefined
          ? payload.isMadeInHouse
            ? "inventory_components"
            : "none"
          : existing.compositionType,
    updatedAt: new Date().toISOString(),
  };
  const saved = await rpcMutation<StoreCatalogItem>(
    rpcApi.catalog.upsertCatalogItem,
    {
      ...buildCatalogMutationArgs(item),
      locationId: payload.locationId ?? existing.locationId ?? undefined,
      clientMutationId: createClientMutationId(),
    },
  );
  upsertRpcListRow("catalog.listCatalogItems", saved);
  invalidateRpc(CATALOG_RPC_QUERIES);
  return saved;
};

export const deleteCatalogItem = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(rpcApi.catalog.deleteCatalogItem, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
  removeRpcListRow("catalog.listCatalogItems", id);
  invalidateRpc(CATALOG_RPC_QUERIES);
};

// ============ SETTINGS ============
// Read the settings with useRpcQuery(api.settings.getSettings): they live only in
// the query cache, which the desktop app keeps in memory.

const SETTINGS_RPC_QUERIES = [
  "settings.getSettings",
  "pageData.getCorePageData",
  "pageData.getDashboardPageData",
  "pageData.getRegisterClosurePageData",
] as const;

/** Saves the base register amount and the business currency (none chosen leaves it unchanged). */
export const saveSettings = async (settings: Settings): Promise<Settings> => {
  const normalizedSettings = normalizeSettingsRecord(settings);
  const result = await rpcMutation<Settings>(rpcApi.settings.updateSettings, {
    baseRegisterAmount: normalizedSettings.baseRegisterAmount,
    ...(normalizedSettings.currency ? { currency: normalizedSettings.currency } : {}),
    expectedVersion: normalizedSettings.version,
    syncId: ORGANIZATION_SETTINGS_RECORD_ID,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SETTINGS_RPC_QUERIES);
  return normalizeSettingsRecord(result ?? normalizedSettings);
};

/** The issuer details printed on business documents; every field is optional. */
export type BusinessProfile = {
  companyName: string;
  taxId: string;
  taxOffice: string;
  gemiNumber: string;
  gemiOffice: string;
  businessProfession: string;
  street: string;
  streetNumber: string;
  city: string;
  postalCode: string;
  region: string;
};

/** Saves the business profile. `version` is the one it was loaded at (0 = none yet). */
export const saveBusinessProfile = async (
  profile: Partial<BusinessProfile>,
  version: number,
): Promise<BusinessProfile & { version: number }> => {
  const result = await rpcMutation<BusinessProfile & { version: number }>(
    rpcApi.businessProfile.saveBusinessProfile,
    {
      ...profile,
      ...(version > 0 ? { expectedVersion: version } : {}),
      clientMutationId: createClientMutationId(),
    },
  );
  invalidateRpc([rpcApi.businessProfile.getBusinessProfile]);
  return result;
};

/** Org payment identifiers for the IRIS/SEPA document QR. */
export const savePaymentSettings = async (payment: {
  iban: string;
  beneficiary: string;
  bic?: string;
}): Promise<{ payment: { iban: string | null; beneficiary: string | null; bic: string | null } }> => {
  const result = await rpcMutation<{
    payment: { iban: string | null; beneficiary: string | null; bic: string | null };
  }>(rpcApi.settings.updatePaymentSettings, {
    iban: payment.iban,
    beneficiary: payment.beneficiary,
    bic: payment.bic,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SETTINGS_RPC_QUERIES);
  return result;
};

/** The business time zone (an IANA zone): what today, this month and a business date are for this business file. */
export const saveBusinessTimeZone = async (timeZone: string): Promise<{ timeZone: string }> => {
  const result = await rpcMutation<{ timeZone: string }>(rpcApi.settings.updateTimeZone, {
    timeZone,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SETTINGS_RPC_QUERIES);
  return result;
};

// ============ BOOKINGS ============

export interface Booking {
  id: string;
  store_id: number;
  platform: string;
  platform_booking_id: string;
  platform_confirmation_code?: string;
  property_name?: string;
  guest_name: string;
  guest_email: string;
  guest_phone?: string;
  guest_country?: string; // Optional - can be null in database
  guest_tax_id?: string;
  check_in_date: string;
  check_out_date: string;
  num_nights: number;
  num_guests: number;
  total_price: number;
  currency?: string;
  net_amount?: number;
  environment_tax: number;
  guest_service_fee?: number;
  host_service_fee?: number;
  gross_revenue?: number;
  booking_status?: string;
  booking_date: string;
  mydataIncomeSubmitted?: boolean;
  mydataTaxSubmitted?: boolean;
  created_at: string;
  updated_at?: string;
  synced_at?: string;
}


type ConvexBookingRow = {
  publicId: string;
  platform?: string;
  platformBookingId?: string;
  platformConfirmationCode?: string;
  propertyName?: string;
  guestName: string;
  guestEmail: string;
  guestPhone?: string;
  guestCountry?: string;
  guestTaxId?: string;
  checkInDate: string;
  checkOutDate: string;
  numNights: number;
  numGuests: number;
  totalPrice: number;
  currency?: string;
  netAmount?: number;
  environmentTax?: number;
  guestServiceFee?: number;
  hostServiceFee?: number;
  grossRevenue?: number;
  bookingStatus?: string;
  bookingDate?: string;
  createdAt: number;
  updatedAt?: number;
  syncedAt?: number;
};

const bookingBootstrapChecks = new Set<string>();
const bookingBootstrapPromises = new Map<string, Promise<void>>();

const mapConvexBooking = (row: ConvexBookingRow): Booking => ({
  id: row.publicId,
  store_id: 0,
  platform: row.platform ?? "airbnb",
  platform_booking_id: row.platformBookingId ?? "",
  platform_confirmation_code: row.platformConfirmationCode,
  property_name: row.propertyName,
  guest_name: row.guestName,
  guest_email: row.guestEmail,
  guest_phone:
    toCompatiblePhone(row.guestPhone, { country: row.guestCountry }) || "",
  guest_country: toCanonicalCountry(row.guestCountry, row.guestCountry || "") || "",
  guest_tax_id: row.guestTaxId,
  check_in_date: row.checkInDate,
  check_out_date: row.checkOutDate,
  num_nights: Number(row.numNights ?? 0),
  num_guests: Number(row.numGuests ?? 1),
  total_price: Number(row.totalPrice ?? 0),
  currency: normalizeCurrencyCode(row.currency),
  net_amount: Number(row.netAmount ?? row.totalPrice ?? 0),
  environment_tax: Number(row.environmentTax ?? 0),
  guest_service_fee: row.guestServiceFee,
  host_service_fee: row.hostServiceFee,
  gross_revenue: row.grossRevenue,
  booking_status: row.bookingStatus ?? "confirmed",
  booking_date:
    row.bookingDate ?? businessDate(row.createdAt),
  created_at: new Date(row.createdAt).toISOString(),
  updated_at: new Date(row.updatedAt ?? row.createdAt).toISOString(),
  synced_at: row.syncedAt ? new Date(row.syncedAt).toISOString() : undefined,
});

const decodeBase64Download = (
  base64Data: string,
  mimeType: string,
  fileName: string,
) => {
  const byteCharacters = atob(base64Data);
  const byteArrays: BlobPart[] = [];
  const chunkSize = 1024;

  for (let offset = 0; offset < byteCharacters.length; offset += chunkSize) {
    const slice = byteCharacters.slice(offset, offset + chunkSize);
    const byteNumbers = new Array(slice.length);

    for (let i = 0; i < slice.length; i += 1) {
      byteNumbers[i] = slice.charCodeAt(i);
    }

    byteArrays.push(new Uint8Array(byteNumbers));
  }

  const blob = new Blob(byteArrays, { type: mimeType });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();

  setTimeout(() => {
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  }, 2000);
};

const ensureConvexBookingsBootstrapped = async (): Promise<void> => {
  const key = "bookings";
  if (bookingBootstrapChecks.has(key)) {
    return;
  }

  const existing = bookingBootstrapPromises.get(key);
  if (existing) {
    await existing;
    return;
  }

  const promise = (async () => {
    bookingBootstrapChecks.add(key);
  })()
    .catch((error) => {
      bookingBootstrapChecks.delete(key);
      throw error;
    })
    .finally(() => {
      bookingBootstrapPromises.delete(key);
    });

  bookingBootstrapPromises.set(key, promise);
  await promise;
};

const getBookings = async (): Promise<Booking[]> => {
  try {
    await ensureConvexBookingsBootstrapped();
    const rows = await rpcQuery<ConvexBookingRow[]>(
      rpcApi.bookings.listBookings,
      {},
    );
    return rows.map(mapConvexBooking);
  } catch (error) {
    console.error("Error fetching bookings from Convex:", error);
    throw error;
  }
};

const BOOKING_RPC_QUERIES = [
  "bookings.listBookings",
  "pageData.getAccommodationPageData",
] as const;

export const saveBooking = async (
  bookingData: Partial<Booking>
): Promise<void> => {
  try {
      const bookingId = hasPersistedId(bookingData.id)
        ? String(bookingData.id)
        : createClientPublicId("BKG");
      const saved = await rpcMutation<ConvexBookingRow>(rpcApi.bookings.upsertBooking, {
        id: bookingId,
        syncId: createClientSyncId("booking"),
        clientMutationId: createClientMutationId(),
        platform: bookingData.platform || "airbnb",
        platformBookingId: bookingData.platform_booking_id,
        platformConfirmationCode: bookingData.platform_confirmation_code,
        propertyName: bookingData.property_name,
        guestName: bookingData.guest_name || "",
        guestEmail: bookingData.guest_email || "",
        guestPhone:
          toOptionalCanonicalPhone(bookingData.guest_phone, {
            country: bookingData.guest_country,
          }) || undefined,
        guestCountry: toOptionalCanonicalCountry(bookingData.guest_country),
        guestTaxId: bookingData.guest_tax_id,
        checkInDate: bookingData.check_in_date || "",
        checkOutDate: bookingData.check_out_date || "",
        numNights: Number(bookingData.num_nights || 0),
        numGuests: Number(bookingData.num_guests || 1),
        totalPrice: Number(bookingData.total_price || 0),
        currency: normalizeCurrencyCode(bookingData.currency),
        netAmount:
          bookingData.net_amount !== undefined
            ? Number(bookingData.net_amount)
            : Number(bookingData.total_price || 0),
        environmentTax: Number(bookingData.environment_tax || 0),
        guestServiceFee:
          bookingData.guest_service_fee !== undefined
            ? Number(bookingData.guest_service_fee)
            : undefined,
        hostServiceFee:
          bookingData.host_service_fee !== undefined
            ? Number(bookingData.host_service_fee)
            : undefined,
        grossRevenue:
          bookingData.gross_revenue !== undefined
            ? Number(bookingData.gross_revenue)
            : undefined,
        bookingStatus: bookingData.booking_status || "confirmed",
        bookingDate:
          bookingData.booking_date || businessToday(),
        syncedAt: bookingData.synced_at
          ? Date.parse(bookingData.synced_at)
          : undefined,
      });
      // Write-through: upsertBooking returns the same shape as listBookings
      // (both build via `{ ...row, id: publicId }`), so it matches the cached
      // accommodation `bookings` field row directly.
      upsertRpcPageRow("pageData.getAccommodationPageData", "bookings", saved);
      invalidateRpc(BOOKING_RPC_QUERIES);
      return;
    } catch (error) {
      console.error("Error saving booking:", error);
      throw error;
    }
};

export const updateBooking = async (
  id: number | string,
  bookingData: Partial<Booking>
): Promise<void> => {
  try {
      const saved = await rpcMutation<ConvexBookingRow>(rpcApi.bookings.upsertBooking, {
        id: String(id),
        clientMutationId: createClientMutationId(),
        platform: bookingData.platform || "airbnb",
        platformBookingId: bookingData.platform_booking_id,
        platformConfirmationCode: bookingData.platform_confirmation_code,
        propertyName: bookingData.property_name,
        guestName: bookingData.guest_name || "",
        guestEmail: bookingData.guest_email || "",
        guestPhone:
          toOptionalCanonicalPhone(bookingData.guest_phone, {
            country: bookingData.guest_country,
          }) || undefined,
        guestCountry: toOptionalCanonicalCountry(bookingData.guest_country),
        guestTaxId: bookingData.guest_tax_id,
        checkInDate: bookingData.check_in_date || "",
        checkOutDate: bookingData.check_out_date || "",
        numNights: Number(bookingData.num_nights || 0),
        numGuests: Number(bookingData.num_guests || 1),
        totalPrice: Number(bookingData.total_price || 0),
        currency: normalizeCurrencyCode(bookingData.currency),
        netAmount:
          bookingData.net_amount !== undefined
            ? Number(bookingData.net_amount)
            : Number(bookingData.total_price || 0),
        environmentTax: Number(bookingData.environment_tax || 0),
        guestServiceFee:
          bookingData.guest_service_fee !== undefined
            ? Number(bookingData.guest_service_fee)
            : undefined,
        hostServiceFee:
          bookingData.host_service_fee !== undefined
            ? Number(bookingData.host_service_fee)
            : undefined,
        grossRevenue:
          bookingData.gross_revenue !== undefined
            ? Number(bookingData.gross_revenue)
            : undefined,
        bookingStatus: bookingData.booking_status || "confirmed",
        bookingDate:
          bookingData.booking_date || businessToday(),
        syncedAt: bookingData.synced_at
          ? Date.parse(bookingData.synced_at)
          : undefined,
      });
      upsertRpcPageRow("pageData.getAccommodationPageData", "bookings", saved);
      invalidateRpc(BOOKING_RPC_QUERIES);
      return;
    } catch (error) {
      console.error("Error updating booking:", error);
      throw error;
    }
};

export const deleteBooking = async (id: number | string): Promise<void> => {
  try {
    await rpcMutation(rpcApi.bookings.deleteBooking, {
      id: String(id),
      clientMutationId: createClientMutationId(),
    });
    removeRpcPageRow("pageData.getAccommodationPageData", "bookings", id);
    invalidateRpc(BOOKING_RPC_QUERIES);
    return;
  } catch (error) {
    console.error("Error deleting booking:", error);
    throw error;
  }
};

// ============ CUSTOMERS ============

export interface Customer {
  id: string;
  store_id: number;
  customer_type: "individual" | "business";
  full_name: string;
  avatar_url?: string | null;
  company_name?: string | null;
  tax_id?: string | null;
  tax_office?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  postal_code?: string | null;
  country: string;
  customer_since: string;
  last_purchase_date?: string | null;
  total_purchases: number;
  total_visits: number;
  average_purchase_value: number;
  customer_segment: "new" | "regular" | "vip" | "inactive";
  preferred_contact_method: "email" | "phone" | "sms";
  marketing_consent: boolean;
  notes?: string | null;
  price_list_id?: string | null;
  credit_limit?: number | null;
  /** A tax group that overrides the items' groups on this customer's sales (an exempt one marks them exempt). */
  tax_group_id?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  created_by: number;
  /** The server row's version: an edit sends it back so a stale save is refused. */
  version?: number;
}

export interface CustomerStats {
  total_customers: number;
  new_customers: number;
  regular_customers: number;
  vip_customers: number;
  inactive_customers: number;
  avg_purchase_value: number;
  total_revenue: number;
  new_this_month: number;
}

export type ConvexCustomerRow = {
  publicId: string;
  customerType?: Customer["customer_type"];
  fullName: string;
  companyName?: string;
  avatarUrl?: string | null;
  taxId?: string;
  taxOffice?: string;
  email?: string;
  phone?: string;
  countryCode?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  customerSince?: string;
  lastPurchaseDate?: string;
  totalPurchases?: number;
  totalVisits?: number;
  averagePurchaseValue?: number;
  customerSegment?: Customer["customer_segment"];
  preferredContactMethod?: Customer["preferred_contact_method"];
  marketingConsent?: boolean;
  notes?: string;
  priceListId?: string | null;
  creditLimit?: number | null;
  taxGroupId?: string | null;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

export const mapConvexCustomer = (row: ConvexCustomerRow): Customer => ({
  id: row.publicId,
  store_id: 0,
  customer_type: row.customerType ?? "individual",
  // `full_name` is typed non-null, but the DB column can be null (e.g. a
  // business customer with only a company name) — coalesce so consumers that
  // call .split/.trim/.localeCompare never crash on undefined.
  full_name: row.fullName ?? row.companyName ?? "",
  avatar_url: row.avatarUrl ?? null,
  company_name: row.companyName ?? null,
  tax_id: row.taxId ?? null,
  tax_office: row.taxOffice ?? null,
  email: row.email ?? null,
  phone:
    toCompatiblePhone(row.phone, {
      country: row.country,
      countryCode: row.countryCode,
    }) ?? null,
  address: row.address ?? null,
  city: row.city ?? null,
  postal_code: row.postalCode ?? null,
  country: toCanonicalCountry(row.country, DEFAULT_COUNTRY_ALPHA3) || DEFAULT_COUNTRY_ALPHA3,
  customer_since: row.customerSince ?? new Date(row.createdAt).toISOString(),
  last_purchase_date: row.lastPurchaseDate ?? null,
  total_purchases: Number(row.totalPurchases ?? 0),
  total_visits: Number(row.totalVisits ?? 0),
  average_purchase_value: Number(row.averagePurchaseValue ?? 0),
  customer_segment: row.customerSegment ?? "new",
  preferred_contact_method: row.preferredContactMethod ?? "email",
  marketing_consent: Boolean(row.marketingConsent),
  notes: row.notes ?? null,
  price_list_id: row.priceListId ?? null,
  credit_limit: row.creditLimit == null ? null : Number(row.creditLimit),
  tax_group_id: row.taxGroupId ?? null,
  is_active: row.isActive !== false,
  created_at: new Date(row.createdAt).toISOString(),
  updated_at: new Date(row.updatedAt ?? row.createdAt).toISOString(),
  created_by: 0,
  version: row.version,
});

const CUSTOMERS_COLLECTION = "customers";

function buildLocalCustomer(
  customerData: Partial<Customer>,
  id: string,
  existing?: Customer | null,
): Customer {
  const now = new Date().toISOString();
  return {
    id,
    store_id: customerData.store_id ?? existing?.store_id ?? 0,
    customer_type:
      customerData.customer_type ?? existing?.customer_type ?? "individual",
    full_name: customerData.full_name ?? existing?.full_name ?? "",
    avatar_url: customerData.avatar_url ?? existing?.avatar_url ?? null,
    company_name: customerData.company_name ?? existing?.company_name ?? null,
    tax_id: customerData.tax_id ?? existing?.tax_id ?? null,
    tax_office: customerData.tax_office ?? existing?.tax_office ?? null,
    email: customerData.email ?? existing?.email ?? null,
    phone:
      toCompatiblePhone(customerData.phone ?? existing?.phone, {
        country: customerData.country ?? existing?.country,
      }) ?? null,
    address: customerData.address ?? existing?.address ?? null,
    city: customerData.city ?? existing?.city ?? null,
    postal_code: customerData.postal_code ?? existing?.postal_code ?? null,
    country:
      toCanonicalCountry(
        customerData.country ?? existing?.country,
        DEFAULT_COUNTRY_ALPHA3,
      ) || DEFAULT_COUNTRY_ALPHA3,
    customer_since:
      customerData.customer_since ?? existing?.customer_since ?? now,
    last_purchase_date:
      customerData.last_purchase_date ?? existing?.last_purchase_date ?? null,
    total_purchases: Number(
      customerData.total_purchases ?? existing?.total_purchases ?? 0,
    ),
    total_visits: Number(customerData.total_visits ?? existing?.total_visits ?? 0),
    average_purchase_value: Number(
      customerData.average_purchase_value ??
        existing?.average_purchase_value ??
        0,
    ),
    customer_segment:
      customerData.customer_segment ?? existing?.customer_segment ?? "new",
    preferred_contact_method:
      customerData.preferred_contact_method ??
      existing?.preferred_contact_method ??
      "email",
    marketing_consent: Boolean(
      customerData.marketing_consent ?? existing?.marketing_consent ?? false,
    ),
    notes: customerData.notes ?? existing?.notes ?? null,
    // null clears these: only a field the edit leaves out keeps its saved value.
    price_list_id: customerData.price_list_id !== undefined ? customerData.price_list_id : existing?.price_list_id ?? null,
    credit_limit: customerData.credit_limit !== undefined ? customerData.credit_limit : existing?.credit_limit ?? null,
    tax_group_id: customerData.tax_group_id !== undefined ? customerData.tax_group_id : existing?.tax_group_id ?? null,
    is_active: customerData.is_active ?? existing?.is_active ?? true,
    created_at: existing?.created_at ?? customerData.created_at ?? now,
    updated_at: now,
    created_by: Number(customerData.created_by ?? existing?.created_by ?? 0),
  };
}


function buildCustomerMutationArgs(customer: Customer) {
  return {
    id: customer.id,
    syncId: customer.id,
    customerType: customer.customer_type,
    fullName: customer.full_name,
    companyName: customer.company_name || undefined,
    taxId: customer.tax_id || undefined,
    taxOffice: customer.tax_office || undefined,
    email: customer.email || undefined,
    phone:
      toOptionalCanonicalPhone(customer.phone, {
        country: customer.country,
      }) || undefined,
    address: customer.address || undefined,
    city: customer.city || undefined,
    postalCode: customer.postal_code || undefined,
    country:
      toCanonicalCountry(customer.country, DEFAULT_COUNTRY_ALPHA3) ||
      DEFAULT_COUNTRY_ALPHA3,
    customerSegment: customer.customer_segment,
    preferredContactMethod: customer.preferred_contact_method,
    marketingConsent: customer.marketing_consent,
    notes: customer.notes || undefined,
    priceListId: customer.price_list_id || undefined,
    creditLimit: customer.credit_limit ?? undefined,
    taxGroupId: customer.tax_group_id || undefined,
  };
}

const CUSTOMER_RPC_QUERIES = [
  "customers.listCustomers",
  "customers.getCustomer",
  "customers.getCustomerStats",
  "pageData.getCustomerServicePageData",
  "pageData.getReportsPageData",
  "pageData.getVehiclesPageData",
] as const;

export const getCustomers = async (): Promise<Customer[]> => {
  const data = await rpcQuery<ConvexCustomerRow[]>(
    rpcApi.customers.listCustomers,
  );
  return data.map(mapConvexCustomer);
};

const getCustomerById = async (id: string): Promise<Customer | null> => {
  const customer = await rpcQuery<ConvexCustomerRow | null>(
    rpcApi.customers.getCustomer,
    { id },
  );
  return customer ? mapConvexCustomer(customer) : null;
};

const getCustomerStats = async (): Promise<CustomerStats | null> =>
  rpcQuery<CustomerStats>(rpcApi.customers.getCustomerStats);

export const saveCustomer = async (
  customerData: Partial<Customer>,
): Promise<Customer> => {
  const customer = buildLocalCustomer(
    customerData,
    customerData.id ?? createClientPublicId("CUS"),
  );
  const result = await rpcMutation<ConvexCustomerRow>(
    rpcApi.customers.upsertCustomer,
    {
      ...buildCustomerMutationArgs(customer),
      clientMutationId: createClientMutationId(),
    },
  );
  // Write-through: the list query caches RAW server rows (CustomerService maps
  // via mapConvexCustomer at read time), so prime with the raw `result`.
  upsertRpcListRow("customers.listCustomers", result);
  invalidateRpc(CUSTOMER_RPC_QUERIES);
  return mapConvexCustomer(result);
};

export const updateCustomer = async (
  id: string,
  customerData: Partial<Customer>,
): Promise<Customer> => {
  // Merge over the current server row so a partial patch never clears
  // unspecified fields.
  const existing = await getCustomerById(id);
  const customer = buildLocalCustomer(customerData, id, existing ?? undefined);
  const result = await rpcMutation<ConvexCustomerRow>(
    rpcApi.customers.upsertCustomer,
    {
      ...buildCustomerMutationArgs(customer),
      // The version the edit started from, not the server's current one:
      // a newer save from another window must refuse this one.
      ...(customerData.version != null ? { expectedVersion: customerData.version } : {}),
      clientMutationId: createClientMutationId(),
    },
  );
  upsertRpcListRow("customers.listCustomers", result);
  invalidateRpc(CUSTOMER_RPC_QUERIES);
  return mapConvexCustomer(result);
};

export const deleteCustomer = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(rpcApi.customers.deleteCustomer, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
  removeRpcListRow("customers.listCustomers", id);
  invalidateRpc(CUSTOMER_RPC_QUERIES);
};

/** The customer fields an import can fill, each from one column of the file. */
export const CUSTOMER_IMPORT_FIELDS = [
  { field: "fullName", label: "Full Name", required: true },
  { field: "companyName", label: "Company Name", required: false },
  { field: "taxId", label: "Tax ID", required: false },
  { field: "taxOffice", label: "Tax Office", required: false },
  { field: "email", label: "Email", required: false },
  { field: "phone", label: "Phone", required: false },
  { field: "address", label: "Address", required: false },
  { field: "city", label: "City", required: false },
  { field: "postalCode", label: "Postal Code", required: false },
  { field: "country", label: "Country", required: true },
  { field: "notes", label: "Notes", required: false },
] as const;

export type CustomerImportField = (typeof CUSTOMER_IMPORT_FIELDS)[number]["field"];

/** A file's rows below its header, and the column (by position) each mapped field takes. */
export type CustomerImportRequest = {
  rows: string[][];
  mapping: Partial<Record<CustomerImportField, number>>;
  fileName?: string;
};

/** A row the import can't take: its row number in the file (the header is row 1), the field and why. */
export interface CustomerImportRowError {
  row: number;
  field: string | null;
  message: string;
}

export interface CustomerImportPreview {
  customers: Array<{ row: number } & Partial<Record<CustomerImportField, string | null>>>;
  errors: CustomerImportRowError[];
}

/** The rows as they would be imported, and why any can't be. Writes nothing. */
export const previewCustomerImport = (request: CustomerImportRequest) =>
  rpcQuery<CustomerImportPreview>(rpcApi.customers.getImportPreview, request);

/** Imports every row or none; on refusal the RpcError's details carry the failing rows. */
export const importCustomers = async (
  request: CustomerImportRequest,
): Promise<{ imported: number; publicIds: string[] }> => {
  const result = await rpcMutation<{ imported: number; publicIds: string[] }>(
    rpcApi.customers.importCustomers,
    { ...request, clientMutationId: createClientMutationId() },
  );
  invalidateRpc([...CUSTOMER_RPC_QUERIES, "activity.list"]);
  return result;
};

/** A file's bytes as base64: uploads travel inside the RPC's JSON to the business file. */
const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      resolve(dataUrl.slice(dataUrl.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The image could not be read."));
    reader.readAsDataURL(blob);
  });

const avatarUpload = async (image: Blob | null) =>
  image ? { mimeType: image.type, data: await blobToBase64(image) } : null;

/** Sets (an image) or removes (null) a customer's avatar; the server stores the image in the business file. */
export const updateCustomerAvatar = async (id: string, image: Blob | null): Promise<void> => {
  await rpcMutation(rpcApi.customers.updateCustomerAvatar, {
    id,
    file: await avatarUpload(image),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CUSTOMER_RPC_QUERIES);
};

// ============ HISTORY ============

export interface ReverseActivityResult {
  reversed: boolean;
  alreadyReversed?: boolean;
  blockers?: Array<{ label: string; count: number }>;
  reason?: string;
}

/** Undoes one History entry. The caller refreshes every query on success:
 *  an undo can restore or remove records in any module. */
export const reverseActivity = (id: string) =>
  rpcMutation<ReverseActivityResult>(rpcApi.activity.reverse, {
    id,
    clientMutationId: createClientMutationId(),
  });

// ============ PERSONNEL ============

export type PersonnelEmploymentType =
  | "full_time"
  | "part_time"
  | "seasonal"
  | "contractor"
  | "temporary"
  | "intern";

export type PersonnelStatus = "active" | "on_leave" | "offboarded";
export type PersonnelPayType = "salary" | "hourly" | "contract";

export type PersonnelAppointmentTopicOverride = {
  durationMinutes?: number | null;
  price?: number | null;
};

export type PersonnelAppointmentTopicOverrides = Record<
  string,
  PersonnelAppointmentTopicOverride
>;

export interface Personnel {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  preferredName?: string | null;
  // The official job title (an ESCO occupation) is optional.
  officialTitleUri?: string | null;
  officialTitleCode?: string | null;
  officialTitleLabelEn?: string | null;
  officialTitleLabelEl?: string | null;
  iscoCode?: string | null;
  iscoGroup?: string | null;
  department?: string | null;
  workLocation?: string | null;
  employmentType: PersonnelEmploymentType;
  employmentStatus: PersonnelStatus;
  startDate?: string | null;
  endDate?: string | null;
  weeklyHours?: number | null;
  workingHours?: import("@/lib/appointment-scheduling").StaffWorkingHours;
  bookableServiceIds?: string[];
  bookableServiceOverrides?: PersonnelAppointmentTopicOverrides;
  calendarColor?: string | null;
  payType?: PersonnelPayType | null;
  salaryAmount?: number | null;
  hourlyRate?: number | null;
  email?: string | null;
  phone?: string | null;
  taxId?: string | null;
  socialInsuranceNumber?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  notes?: string | null;
  locationId?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  version?: number;
}

export type PersonnelMetrics = {
  totalPersonnel: number;
  activePersonnel: number;
  onLeavePersonnel: number;
  contractorPersonnel: number;
  departments: number;
  contractsEndingSoon: number;
};

export type ConvexPersonnelRow = {
  publicId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  preferredName?: string;
  officialTitleUri?: string | null;
  officialTitleCode?: string | null;
  officialTitleLabelEn?: string | null;
  officialTitleLabelEl?: string | null;
  iscoCode?: string | null;
  iscoGroup?: string | null;
  department?: string;
  workLocation?: string;
  employmentType: PersonnelEmploymentType;
  employmentStatus: PersonnelStatus;
  startDate?: string;
  endDate?: string;
  weeklyHours?: number;
  workingHours?: import("@/lib/appointment-scheduling").StaffWorkingHours;
  bookableServiceIds?: string[];
  bookableServiceOverrides?: PersonnelAppointmentTopicOverrides;
  calendarColor?: string;
  payType?: PersonnelPayType;
  salaryAmount?: number;
  hourlyRate?: number;
  email?: string;
  phone?: string;
  taxId?: string;
  socialInsuranceNumber?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  notes?: string;
  locationId?: string;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

function calculatePersonnelMetrics(personnel: Personnel[]): PersonnelMetrics {
  const today = new Date(businessToday());
  const inThirtyDays = new Date(today);
  inThirtyDays.setUTCDate(inThirtyDays.getUTCDate() + 30);

  return {
    totalPersonnel: personnel.length,
    activePersonnel: personnel.filter(
      (person) => person.employmentStatus === "active",
    ).length,
    onLeavePersonnel: personnel.filter(
      (person) => person.employmentStatus === "on_leave",
    ).length,
    contractorPersonnel: personnel.filter(
      (person) => person.employmentType === "contractor",
    ).length,
    departments: new Set(
      personnel
        .map((person) => person.department?.trim())
        .filter((department): department is string => Boolean(department)),
    ).size,
    contractsEndingSoon: personnel.filter((person) => {
      if (!person.endDate) return false;
      const endDate = new Date(person.endDate);
      return (
        !Number.isNaN(endDate.getTime()) &&
        endDate >= today &&
        endDate <= inThirtyDays
      );
    }).length,
  };
}

export function mapConvexPersonnel(row: ConvexPersonnelRow): Personnel {
  return {
    id: row.publicId,
    firstName: row.firstName,
    lastName: row.lastName,
    fullName: row.fullName,
    preferredName: row.preferredName ?? null,
    officialTitleUri: row.officialTitleUri ?? null,
    officialTitleCode: row.officialTitleCode ?? null,
    officialTitleLabelEn: row.officialTitleLabelEn ?? null,
    officialTitleLabelEl: row.officialTitleLabelEl ?? null,
    iscoCode: row.iscoCode ?? null,
    iscoGroup: row.iscoGroup ?? null,
    department: row.department ?? null,
    workLocation: row.workLocation ?? null,
    employmentType: row.employmentType,
    employmentStatus: row.employmentStatus,
    startDate: row.startDate ?? null,
    endDate: row.endDate ?? null,
    weeklyHours: row.weeklyHours ?? null,
    workingHours: row.workingHours,
    bookableServiceIds: row.bookableServiceIds ?? [],
    bookableServiceOverrides: row.bookableServiceOverrides ?? {},
    calendarColor: row.calendarColor ?? null,
    payType: row.payType ?? null,
    salaryAmount: row.salaryAmount ?? null,
    hourlyRate: row.hourlyRate ?? null,
    email: row.email ?? null,
    phone: toCompatiblePhone(row.phone, { defaultCountryAlpha2: "GR" }) ?? null,
    taxId: row.taxId ?? null,
    socialInsuranceNumber: row.socialInsuranceNumber ?? null,
    emergencyContactName: row.emergencyContactName ?? null,
    emergencyContactPhone:
      toCompatiblePhone(row.emergencyContactPhone, {
        defaultCountryAlpha2: "GR",
      }) ?? null,
    notes: row.notes ?? null,
    locationId: row.locationId ?? null,
    isActive: row.isActive !== false,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt ?? row.createdAt).toISOString(),
    version: row.version ?? 1,
  };
}

const PERSONNEL_COLLECTION = "personnel";

const JOB_TITLE_FIELDS = [
  "officialTitleUri",
  "officialTitleCode",
  "officialTitleLabelEn",
  "officialTitleLabelEl",
  "iscoCode",
  "iscoGroup",
] as const;

function buildLocalPersonnel(
  payload: Partial<Personnel>,
  id: string,
  existing?: Personnel | null,
): Personnel {
  const firstName = payload.firstName ?? existing?.firstName ?? "";
  const lastName = payload.lastName ?? existing?.lastName ?? "";
  const now = new Date().toISOString();
  // A job-title field set to null clears it; left out, the current one stays.
  const titleField = (key: (typeof JOB_TITLE_FIELDS)[number]) =>
    payload[key] !== undefined ? payload[key] : (existing?.[key] ?? null);
  return {
    id: payload.id ?? id,
    firstName,
    lastName,
    fullName:
      payload.fullName ||
      `${firstName} ${lastName}`.trim() ||
      existing?.fullName ||
      "",
    preferredName: payload.preferredName ?? existing?.preferredName ?? null,
    ...Object.fromEntries(JOB_TITLE_FIELDS.map((key) => [key, titleField(key)])),
    department: payload.department ?? existing?.department ?? null,
    workLocation: payload.workLocation ?? existing?.workLocation ?? null,
    employmentType: payload.employmentType ?? existing?.employmentType ?? "full_time",
    employmentStatus:
      payload.employmentStatus ?? existing?.employmentStatus ?? "active",
    startDate: payload.startDate ?? existing?.startDate ?? null,
    endDate: payload.endDate ?? existing?.endDate ?? null,
    weeklyHours: payload.weeklyHours ?? existing?.weeklyHours ?? null,
    workingHours: payload.workingHours ?? existing?.workingHours,
    bookableServiceIds:
      payload.bookableServiceIds ?? existing?.bookableServiceIds ?? [],
    bookableServiceOverrides:
      payload.bookableServiceOverrides ??
      existing?.bookableServiceOverrides ??
      {},
    calendarColor: payload.calendarColor ?? existing?.calendarColor ?? null,
    payType: payload.payType ?? existing?.payType ?? null,
    salaryAmount: payload.salaryAmount ?? existing?.salaryAmount ?? null,
    hourlyRate: payload.hourlyRate ?? existing?.hourlyRate ?? null,
    email: payload.email ?? existing?.email ?? null,
    phone:
      toCompatiblePhone(payload.phone ?? existing?.phone, {
        defaultCountryAlpha2: "GR",
      }) ?? null,
    taxId: payload.taxId ?? existing?.taxId ?? null,
    socialInsuranceNumber:
      payload.socialInsuranceNumber ?? existing?.socialInsuranceNumber ?? null,
    emergencyContactName:
      payload.emergencyContactName ?? existing?.emergencyContactName ?? null,
    emergencyContactPhone:
      toCompatiblePhone(
        payload.emergencyContactPhone ?? existing?.emergencyContactPhone,
        {
          defaultCountryAlpha2: "GR",
        },
      ) ?? null,
    notes: payload.notes ?? existing?.notes ?? null,
    locationId: payload.locationId ?? existing?.locationId ?? null,
    isActive: payload.isActive ?? existing?.isActive ?? true,
    createdAt: existing?.createdAt ?? payload.createdAt ?? now,
    updatedAt: now,
    version: payload.version ?? existing?.version ?? 1,
  };
}

function buildPersonnelMutationArgs(personnel: Personnel) {
  return {
    id: personnel.id,
    syncId: personnel.id,
    firstName: personnel.firstName,
    lastName: personnel.lastName,
    preferredName: personnel.preferredName || undefined,
    officialTitleUri: personnel.officialTitleUri || undefined,
    officialTitleCode: personnel.officialTitleCode || undefined,
    officialTitleLabelEn: personnel.officialTitleLabelEn || undefined,
    officialTitleLabelEl: personnel.officialTitleLabelEl || undefined,
    iscoCode: personnel.iscoCode || undefined,
    iscoGroup: personnel.iscoGroup || undefined,
    department: personnel.department || undefined,
    workLocation: personnel.workLocation || undefined,
    employmentType: personnel.employmentType,
    employmentStatus: personnel.employmentStatus,
    startDate: personnel.startDate || undefined,
    endDate: personnel.endDate || undefined,
    weeklyHours: personnel.weeklyHours ?? undefined,
    workingHours: personnel.workingHours,
    bookableServiceIds: personnel.bookableServiceIds,
    bookableServiceOverrides: personnel.bookableServiceOverrides,
    calendarColor: personnel.calendarColor || undefined,
    payType: personnel.payType || undefined,
    salaryAmount: personnel.salaryAmount ?? undefined,
    hourlyRate: personnel.hourlyRate ?? undefined,
    email: personnel.email || undefined,
    phone:
      toOptionalCanonicalPhone(personnel.phone, {
        defaultCountryAlpha2: "GR",
      }) || undefined,
    taxId: personnel.taxId || undefined,
    socialInsuranceNumber: personnel.socialInsuranceNumber || undefined,
    emergencyContactName: personnel.emergencyContactName || undefined,
    emergencyContactPhone:
      toOptionalCanonicalPhone(personnel.emergencyContactPhone, {
        defaultCountryAlpha2: "GR",
      }) || undefined,
    notes: personnel.notes || undefined,
    locationId: personnel.locationId ?? undefined,
  };
}

// Shifts carry their staff member's name, so a staff write refreshes them too.
const PERSONNEL_RPC_QUERIES = [
  "personnel.listPersonnel",
  "pageData.getPersonnelPageData",
  "shifts.listShifts",
] as const;

export const getPersonnel = async (): Promise<Personnel[]> => {
  const data = await rpcQuery<ConvexPersonnelRow[]>(
    rpcApi.personnel.listPersonnel,
    {},
  );
  return data.map(mapConvexPersonnel);
};

export const savePersonnel = async (
  payload: Partial<Personnel>,
): Promise<Personnel> => {
  const personnel = buildLocalPersonnel(
    payload,
    payload.id ?? createClientPublicId("PER"),
  );
  const result = await rpcMutation<ConvexPersonnelRow>(
    rpcApi.personnel.upsertPersonnel,
    {
      ...buildPersonnelMutationArgs(personnel),
      clientMutationId: createClientMutationId(),
    },
  );
  // Write-through: the list query caches RAW server rows (mapped via
  // mapConvexPersonnel at read time), so prime with the raw `result`.
  upsertRpcListRow("personnel.listPersonnel", result);
  invalidateRpc(PERSONNEL_RPC_QUERIES);
  return mapConvexPersonnel(result);
};

export const updatePersonnel = async (
  id: string,
  payload: Partial<Personnel>,
): Promise<Personnel> => {
  // Merge over the current server row so a partial patch never clears
  // unspecified fields (no single-get RPC exists for personnel).
  const existing = (await getPersonnel()).find((person) => person.id === id);
  const personnel = buildLocalPersonnel({ ...payload, id }, id, existing);
  const result = await rpcMutation<ConvexPersonnelRow>(
    rpcApi.personnel.upsertPersonnel,
    {
      ...buildPersonnelMutationArgs(personnel),
      clientMutationId: createClientMutationId(),
    },
  );
  upsertRpcListRow("personnel.listPersonnel", result);
  invalidateRpc(PERSONNEL_RPC_QUERIES);
  return mapConvexPersonnel(result);
};

export const deletePersonnel = async (id: string): Promise<void> => {
  await rpcMutation(rpcApi.personnel.deletePersonnel, {
    id,
    clientMutationId: createClientMutationId(),
  });
  removeRpcListRow("personnel.listPersonnel", id);
  invalidateRpc(PERSONNEL_RPC_QUERIES);
};

// ============ INVENTORY SUPPLIERS ============
const ensureConvexInventorySuppliersBootstrapped = async (): Promise<void> => {
  await ensureConvexCoreProcurementUnified();
};

const syncConvexInventorySupplierDetails = async (_id: string): Promise<void> => {
};

const ensureConvexInventoryCategoriesBootstrapped = async (): Promise<void> => {
};

const ensureConvexInventoryItemsBootstrapped = async (): Promise<void> => {
};

const syncConvexInventoryItemDetails = async (_id: string): Promise<void> => {
};

const ensureConvexPurchaseOrdersBootstrapped = async (): Promise<void> => {
  await ensureConvexCoreProcurementUnified();
};

const syncConvexPurchaseOrderDetails = async (_id: string): Promise<void> => {
};

const INVENTORY_SUPPLIER_RPC_QUERIES = [
  "inventory.listInventorySuppliers",
  "inventory.getInventorySupplier",
  "pageData.getProcurementPageData",
  "pageData.getCorePageData",
  "pageData.getDashboardPageData",
] as const;

const normalizeSupplierResponse = (
  supplier: InventorySupplier,
): InventorySupplier => ({
  ...supplier,
  phone:
    toCompatiblePhone(supplier.phone, { country: supplier.country }) ??
    undefined,
  mobile:
    toCompatiblePhone(supplier.mobile, { country: supplier.country }) ??
    undefined,
  contacts: supplier.contacts?.map((contact) => ({
    ...contact,
    phone:
      toCompatiblePhone(contact.phone, { country: supplier.country }) ??
      undefined,
    mobile:
      toCompatiblePhone(contact.mobile, { country: supplier.country }) ??
      undefined,
  })),
});

export const getInventorySuppliers = async (params?: {
  q?: string;
  status?: InventorySupplierStatus;
  limit?: number;
}): Promise<InventorySupplier[]> => {
  const suppliers = await rpcQuery<InventorySupplier[]>(
    rpcApi.inventory.listInventorySuppliers,
    { q: params?.q, status: params?.status, limit: params?.limit },
  );
  return suppliers.map(normalizeSupplierResponse);
};

export const getInventorySupplierById = async (
  id: string,
): Promise<InventorySupplier | null> => {
  const supplier = await rpcQuery<InventorySupplier | null>(
    rpcApi.inventory.getInventorySupplier,
    { id },
  );
  return supplier ? normalizeSupplierResponse(supplier) : null;
};

export const saveInventorySupplier = async (
  supplier: Partial<InventorySupplier>,
): Promise<InventorySupplier> => {
  const supplierId = supplier.id ?? createClientPublicId("SUP");
  const saved = await rpcMutation<InventorySupplier>(
    rpcApi.inventory.upsertInventorySupplier,
    {
      id: supplierId,
      name: supplier.name || "",
      legalName: supplier.legalName,
      taxId: supplier.taxId,
      taxOffice: supplier.taxOffice,
      email: supplier.email,
      phone:
        toOptionalCanonicalPhone(supplier.phone, {
          country: supplier.country,
        }) || undefined,
      mobile:
        toOptionalCanonicalPhone(supplier.mobile, {
          country: supplier.country,
        }) || undefined,
      website: supplier.website,
      address: supplier.address,
      city: supplier.city,
      postalCode: supplier.postalCode,
      country: toOptionalCanonicalCountry(supplier.country),
      status: supplier.status,
      supplierType: supplier.supplierType,
      paymentTerms: supplier.paymentTerms,
      paymentMethod: supplier.paymentMethod,
      creditLimit: supplier.creditLimit,
      currency: supplier.currency,
      bankName: supplier.bankName,
      bankIban: supplier.bankIban,
      rating: supplier.rating,
      notes: supplier.notes,
      contacts: supplier.contacts?.map((contact) => ({
        id: hasPersistedId(contact.id) ? String(contact.id) : undefined,
        name: contact.name,
        role: contact.role,
        email: contact.email,
        phone:
          toOptionalCanonicalPhone(contact.phone, {
            country: supplier.country,
          }) || undefined,
        mobile:
          toOptionalCanonicalPhone(contact.mobile, {
            country: supplier.country,
          }) || undefined,
        isPrimary: contact.isPrimary,
        notes: contact.notes,
      })),
      clientMutationId: createClientMutationId(),
    },
  );
  const normalized = normalizeSupplierResponse(saved);
  upsertRpcListRow("inventory.listInventorySuppliers", normalized);
  upsertRpcPageRow("pageData.getProcurementPageData", "suppliers", normalized);
  invalidateRpc(INVENTORY_SUPPLIER_RPC_QUERIES);
  return normalized;
};

export const deleteInventorySupplier = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(rpcApi.inventory.deleteInventorySupplier, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
  removeRpcListRow("inventory.listInventorySuppliers", id);
  removeRpcPageRow("pageData.getProcurementPageData", "suppliers", id);
  invalidateRpc(INVENTORY_SUPPLIER_RPC_QUERIES);
};

/** Sets (an image) or removes (null) a supplier's avatar; the server stores the image in the business file. */
export const updateInventorySupplierAvatar = async (id: string, image: Blob | null): Promise<void> => {
  await rpcMutation(rpcApi.inventory.updateInventorySupplierAvatar, {
    id,
    file: await avatarUpload(image),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(INVENTORY_SUPPLIER_RPC_QUERIES);
};

// ============ INVENTORY CATEGORIES ============

const getInventoryCategories = async (): Promise<
  InventoryCategory[]
> => {
  try {
    await ensureConvexInventoryCategoriesBootstrapped();
    return await rpcQuery<InventoryCategory[]>(
      rpcApi.inventory.listInventoryCategories,
      {},
    );
  } catch (error) {
    console.error("Error fetching inventory categories from Convex:", error);
    return [];
  }
};

const INVENTORY_CATEGORY_RPC_QUERIES = [
  "inventory.listInventoryCategories",
  "pageData.getInventoryPageData",
] as const;

export const saveInventoryCategory = async (
  category: Partial<InventoryCategory>,
): Promise<InventoryCategory> => {
  const categoryId = category.id ?? createClientPublicId("CTG");
  const saved = await rpcMutation<InventoryCategory>(
    rpcApi.inventory.upsertInventoryCategory,
    {
      id: categoryId,
      name: category.name || "",
      description: category.description,
      parentId: category.parentId,
      sortOrder: category.sortOrder,
      clientMutationId: createClientMutationId(),
    },
  );
  upsertRpcListRow("inventory.listInventoryCategories", saved);
  invalidateRpc(INVENTORY_CATEGORY_RPC_QUERIES);
  return saved;
};

export const deleteInventoryCategory = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(rpcApi.inventory.deleteInventoryCategory, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
  removeRpcListRow("inventory.listInventoryCategories", id);
  invalidateRpc(INVENTORY_CATEGORY_RPC_QUERIES);
};

// ============ INVENTORY ITEMS ============

const getInventoryItems = async (params?: {
  q?: string;
  categoryId?: string;
  supplierId?: string;
  lowStock?: boolean;
  sellable?: boolean;
  status?: InventoryItemStatus;
  limit?: number;
}): Promise<InventoryItem[]> =>
  rpcQuery<InventoryItem[]>(rpcApi.inventory.listInventoryItems, {
    q: params?.q,
    categoryId: params?.categoryId,
    supplierId: params?.supplierId,
    lowStock: params?.lowStock,
    sellable: params?.sellable,
    status: params?.status,
    limit: params?.limit,
  });

export const getInventoryItemsForProductComponents = async (): Promise<
  InventoryItem[]
> => getInventoryItems({ limit: 500, status: "active" });

export const getInventoryItemById = async (
  id: string,
): Promise<InventoryItem | null> =>
  rpcQuery<InventoryItem | null>(rpcApi.inventory.getInventoryItem, { id });

const INVENTORY_ITEM_RPC_QUERIES = [
  "inventory.listInventoryItems",
  "inventory.getInventoryItem",
  "inventory.listLowStockItems",
  "inventory.listStockMovements",
  "pageData.getInventoryPageData",
  "pageData.getProcurementPageData",
  "pageData.getVehiclesPageData",
] as const;

export const saveInventoryItem = async (
  item: InventoryItemSavePayload,
): Promise<InventoryItem> => {
  const itemId = item.id ?? createClientPublicId("ITM");
  const saved = await rpcMutation<InventoryItem>(
    rpcApi.inventory.upsertInventoryItem,
    {
      id: itemId,
      sku: item.sku || "",
      barcode: item.barcode,
      name: item.name || "",
      description: item.description,
      categoryId: item.categoryId,
      unit: item.unit,
      costPrice: item.costPrice,
      sellingPrice: item.sellingPrice,
      wholesalePrice: item.wholesalePrice,
      currentStock: item.currentStock,
      minimumStock: item.minimumStock,
      reorderPoint: item.reorderPoint,
      reorderQuantity: item.reorderQuantity,
      primarySupplierId: item.primarySupplierId,
      location: item.location,
      locationId: item.locationId ?? undefined,
      weightKg: item.weightKg,
      status: item.status,
      trackStock: item.trackStock,
      allowNegativeStock: item.allowNegativeStock,
      trackingMode: item.trackingMode ?? null,
      warrantyMonths: item.warrantyMonths ?? null,
      notes: item.notes,
      sellable: item.sellableConfig
        ? {
            enabled: item.sellableConfig.enabled,
            templateId: item.sellableConfig.templateId,
            isMadeInHouse: item.sellableConfig.isMadeInHouse,
            manualTemplate: item.sellableConfig.manualTemplate
              ? {
                  categoryCode: item.sellableConfig.manualTemplate.categoryCode,
                  categoryLabel: item.sellableConfig.manualTemplate.categoryLabel,
                  templateName: item.sellableConfig.manualTemplate.templateName,
                  itemType: item.sellableConfig.manualTemplate.itemType,
                  vatRate: item.sellableConfig.manualTemplate.vatRate,
                  unitLabel: item.sellableConfig.manualTemplate.unitLabel,
                  description:
                    item.sellableConfig.manualTemplate.description || undefined,
                }
              : undefined,
          }
        : undefined,
      suppliers: item.suppliers?.map((supplier) => ({
        supplierId: supplier.supplierId,
        supplierSku: supplier.supplierSku,
        costPrice: supplier.costPrice,
        leadTimeDays: supplier.leadTimeDays,
        minimumOrderQty: supplier.minimumOrderQty,
        isPreferred: supplier.isPreferred,
      })),
      clientMutationId: createClientMutationId(),
    },
  );
  upsertRpcListRow("inventory.listInventoryItems", saved);
  invalidateRpc(INVENTORY_ITEM_RPC_QUERIES);
  return saved;
};

export const deleteInventoryItem = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(rpcApi.inventory.deleteInventoryItem, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
  removeRpcListRow("inventory.listInventoryItems", id);
  invalidateRpc(INVENTORY_ITEM_RPC_QUERIES);
};

const getLowStockItems = async (): Promise<InventoryItem[]> =>
  rpcQuery<InventoryItem[]>(rpcApi.inventory.listLowStockItems, {});

// ============ STOCK MOVEMENTS ============

const INVENTORY_STOCK_RPC_QUERIES = [
  "inventory.listStockMovements",
  "inventory.listStockCounts",
  "inventory.listCountDueItems",
  "tracking.listSerials",
  "tracking.listLots",
  "inventory.listInventoryItems",
  "inventory.getInventoryItem",
  "inventory.listLowStockItems",
  "pageData.getInventoryPageData",
  "pageData.getProcurementPageData",
] as const;

export const getStockMovements = async (
  itemId?: string,
  limit?: number,
): Promise<InventoryStockMovement[]> =>
  rpcQuery<InventoryStockMovement[]>(rpcApi.inventory.listStockMovements, {
    itemId,
    limit,
  });

export const getStockCounts = async (
  limit = 100,
): Promise<InventoryStockCount[]> =>
  rpcQuery<InventoryStockCount[]>(rpcApi.inventory.listStockCounts, { limit });

export const reconcileInventoryStockCount = async (
  itemId: string,
  countedQuantity: number,
  options: {
    countId?: string;
    countItemId?: string;
    movementId?: string;
    clientMutationId?: string;
    notes?: string;
  } = {},
): Promise<InventoryStockCount> => {
  if (!Number.isFinite(countedQuantity) || countedQuantity < 0) {
    throw new Error("Counted quantity must be zero or greater");
  }
  const countId = options.countId ?? createClientPublicId("CNT");
  const countItemId = options.countItemId ?? createClientPublicId("CTI");
  const movementId = options.movementId ?? createClientPublicId("MOV");

  const result = await rpcMutation<{ stockCount?: InventoryStockCount }>(
    rpcApi.inventory.reconcileStockCount,
    {
      syncId: countId,
      countNumber: countId,
      countType: "single_item",
      status: "reconciled",
      notes: options.notes,
      items: [
        {
          itemId,
          countItemId,
          movementId,
          countedQuantity,
          notes: options.notes,
        },
      ],
      clientMutationId: options.clientMutationId ?? createClientMutationId(),
    },
  );
  invalidateRpc(INVENTORY_STOCK_RPC_QUERIES);
  if (!result?.stockCount) {
    throw new Error("Stock count could not be saved");
  }
  return result.stockCount;
};

export const createStockMovement = async (
  itemId: string,
  movement: {
    movementType: InventoryStockMovement["movementType"];
    quantity: number;
    unitCost?: number;
    referenceType?: string;
    referenceId?: string;
    batchNumber?: string;
    expiryDate?: string;
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
    notes?: string;
  },
  options: {
    movementId?: string;
    clientMutationId?: string;
  } = {},
): Promise<InventoryStockMovement> => {
  const saved = await rpcMutation<InventoryStockMovement>(
    rpcApi.inventory.createStockMovement,
    {
      itemId,
      movementType: movement.movementType,
      quantity: movement.quantity,
      unitCost: movement.unitCost,
      referenceType: movement.referenceType,
      referenceId: movement.referenceId,
      batchNumber: movement.batchNumber,
      expiryDate: movement.expiryDate,
      serials: movement.serials,
      lots: movement.lots,
      notes: movement.notes,
      clientMutationId: options.clientMutationId ?? createClientMutationId(),
    },
  );
  invalidateRpc(INVENTORY_STOCK_RPC_QUERIES);
  return { ...saved, itemId: saved.itemId ?? itemId };
};

export interface StockTransferResult {
  sourceItemId: string;
  sourceStock: number;
  destinationItemId: string;
  destinationStock: number;
  destinationCreated: boolean;
  transferReference: string;
}

/** Move stock from an item to the same SKU at another location. */
export const transferStock = async (
  itemId: string,
  toLocationId: string,
  quantity: number,
  notes?: string,
  tracking?: {
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number }>;
  },
): Promise<StockTransferResult> => {
  const saved = await rpcMutation<StockTransferResult>(
    rpcApi.inventory.transferStock,
    {
      itemId,
      toLocationId,
      quantity,
      notes,
      serials: tracking?.serials,
      lots: tracking?.lots,
      clientMutationId: createClientMutationId(),
    },
  );
  invalidateRpc(INVENTORY_STOCK_RPC_QUERIES);
  return saved;
};

export interface ReplenishmentResult {
  ordersCreated: number;
  createdOrders: Array<{ purchaseOrderId: string; supplierId: string; lineCount: number }>;
  skipped: Array<{ itemId: string; itemName: string }>;
}

// ============ PURCHASE ORDERS ============

const PURCHASE_ORDER_RPC_QUERIES = [
  "purchaseOrders.listPurchaseOrders",
  "purchaseOrders.getPurchaseOrder",
  "pageData.getProcurementPageData",
  "pageData.getCorePageData",
  "pageData.getDashboardPageData",
] as const;

const getPurchaseOrders = async (params?: {
  q?: string;
  supplierId?: string;
  status?: PurchaseOrderStatus;
  from?: string;
  to?: string;
  limit?: number;
}): Promise<PurchaseOrder[]> =>
  rpcQuery<PurchaseOrder[]>(rpcApi.purchaseOrders.listPurchaseOrders, {
    q: params?.q,
    supplierId: params?.supplierId,
    status: params?.status,
    from: params?.from,
    to: params?.to,
    limit: params?.limit,
  });

export const getPurchaseOrderById = async (
  id: string,
): Promise<PurchaseOrder | null> =>
  rpcQuery<PurchaseOrder | null>(rpcApi.purchaseOrders.getPurchaseOrder, { id });

/** Approves an over-threshold purchase order. */
export const approvePurchaseOrder = async (id: string): Promise<PurchaseOrder> => {
  const saved = await rpcMutation<PurchaseOrder>(
    rpcApi.purchaseOrders.approvePurchaseOrder,
    { id, clientMutationId: createClientMutationId() },
  );
  upsertRpcPageRow("pageData.getProcurementPageData", "orders", saved);
  invalidateRpc(PURCHASE_ORDER_RPC_QUERIES);
  return saved;
};

export const savePurchaseOrder = async (
  order: Partial<PurchaseOrder> & { items: PurchaseOrderItem[] },
): Promise<PurchaseOrder> => {
  const isUpdate = hasPersistedId(order.id);
  const orderId = isUpdate ? String(order.id) : createClientPublicId("POR");
  const hasItems = Boolean(order.items && order.items.length > 0);
  const clientMutationId = createClientMutationId();

  // Status-only patch keeps its dedicated server path (no item replacement).
  if (isUpdate && !hasItems && typeof order.status === "string") {
    const saved = await rpcMutation<PurchaseOrder>(
      rpcApi.purchaseOrders.updatePurchaseOrderStatus,
      { id: orderId, status: order.status, clientMutationId },
    );
    upsertRpcPageRow("pageData.getProcurementPageData", "orders", saved);
    invalidateRpc(PURCHASE_ORDER_RPC_QUERIES);
    return saved;
  }

  const normalizedItems = (order.items ?? []).map((item) => ({
    ...item,
    id: hasPersistedId(item.id) ? String(item.id) : createClientPublicId("POI"),
  }));
  const isHeaderOnlyBill =
    !isUpdate && normalizedItems.length === 0 && Number(order.subtotal ?? 0) > 0;

  const saved = await rpcMutation<PurchaseOrder>(
    rpcApi.purchaseOrders.upsertPurchaseOrder,
    {
      id: orderId,
      supplierId: order.supplierId,
      status: order.status,
      orderDate: order.orderDate,
      expectedDate: order.expectedDate,
      shippingCost: order.shippingCost,
      discountAmount: order.discountAmount,
      currency: order.currency,
      paymentStatus: order.paymentStatus,
      // Server clamps this to [0, total] for "partial"; ignored for paid/unpaid.
      paidAmount: order.paidAmount,
      paymentMethod: order.paymentMethod,
      paymentReference: order.paymentReference,
      shippingAddress: order.shippingAddress,
      notes: order.notes,
      internalNotes: order.internalNotes,
      locationId: order.locationId ?? undefined,
      // Sparse update (no items array) leaves existing line items untouched
      // server-side; sending items replaces them.
      items: hasItems
        ? normalizedItems.map((item) => ({
            id: item.id,
            itemId: item.itemId,
            description: item.description,
            quantityOrdered: item.quantityOrdered,
            unitPrice: item.unitPrice,
            discountPercent: item.discountPercent,
            taxRate: item.taxRate,
            notes: item.notes,
          }))
        : isUpdate
          ? undefined
          : [],
      // Header-only Core bills carry the flat invoice total here so the
      // server can store it directly on the canonical purchase order.
      subtotal: isHeaderOnlyBill ? Number(order.subtotal) : undefined,
      clientMutationId,
    },
  );
  upsertRpcPageRow("pageData.getProcurementPageData", "orders", saved);
  invalidateRpc(PURCHASE_ORDER_RPC_QUERIES);
  return saved;
};

/** Create draft POs from low-stock items, grouped by preferred supplier. */
export const createReplenishmentDraft = async (
  options: { itemIds?: string[] } = {},
): Promise<ReplenishmentResult> => {
  const result = await rpcMutation<ReplenishmentResult>(
    rpcApi.purchaseOrders.createReplenishmentDraft,
    { itemIds: options.itemIds, clientMutationId: createClientMutationId() },
  );
  invalidateRpc(PURCHASE_ORDER_RPC_QUERIES);
  return result;
};

export const receivePurchaseOrder = async (
  orderId: string,
  items: {
    orderItemId: string;
    quantityReceived: number;
    notes?: string;
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
  }[],
  notes?: string,
  options: ReceivePurchaseOrderOptions = {},
): Promise<{
  receiptId: string;
  orderStatus: PurchaseOrderStatus;
}> => {
  for (const item of items) {
    const quantityReceived = Number(item.quantityReceived ?? 0);
    if (!Number.isFinite(quantityReceived) || quantityReceived <= 0) {
      throw new Error("Receipt quantities must be greater than zero");
    }
  }
  const receiptId = options.receiptId ?? createClientPublicId("RCT");
  const receiptItemIds = items.map(
    (_item, index) =>
      options.receiptItemIds?.[index] ?? createClientPublicId("RCI"),
  );
  const result = await rpcMutation<{
    receiptId: string;
    orderStatus: PurchaseOrderStatus;
  }>(rpcApi.purchaseOrders.receivePurchaseOrder, {
    id: orderId,
    receiptId,
    items: items.map((item, index) => ({
      ...item,
      receiptItemId: receiptItemIds[index],
    })),
    notes,
    clientMutationId: options.clientMutationId ?? createClientMutationId(),
  });
  invalidateRpc([
    ...PURCHASE_ORDER_RPC_QUERIES,
    ...INVENTORY_STOCK_RPC_QUERIES,
  ]);
  return result ?? { receiptId, orderStatus: "partial" };
};

export const deletePurchaseOrder = async (id: string): Promise<void> => {
  await rpcMutation(rpcApi.purchaseOrders.deletePurchaseOrder, {
    id,
    clientMutationId: createClientMutationId(),
  });
  removeRpcPageRow("pageData.getProcurementPageData", "orders", id);
  invalidateRpc(PURCHASE_ORDER_RPC_QUERIES);
};

// ============ PRODUCT COMPONENTS (BOM) ============

const PRODUCT_LINK_RPC_QUERIES = [
  "productComponents.listProductComponents",
  "productSuppliers.listProductSuppliers",
  "productSuppliers.listSupplierProducts",
  "productBundles.listBundleComponents",
  "catalog.listCatalogItems",
  "pageData.getProductsServicesPageData",
] as const;

export const getProductComponents = async (
  productId: string,
): Promise<{
  productId: string;
  components: ProductInventoryComponent[];
  totalComponentCost: number;
}> =>
  rpcQuery(rpcApi.productComponents.listProductComponents, { productId });

const saveProductComponents = async (
  productId: string,
  components: ProductInventoryComponent[]
): Promise<{
  productId: string;
  components: ProductInventoryComponent[];
  totalComponentCost: number;
}> => {
  try {
    const existing = await getProductComponents(productId);
    const nextIds = new Set(
      components
        .map((component) => (hasPersistedId(component.id) ? String(component.id) : null))
        .filter((id): id is string => id !== null),
    );
    for (const existingComponent of existing.components) {
      if (
        hasPersistedId(existingComponent.id) &&
        !nextIds.has(existingComponent.id)
      ) {
        await removeProductComponent(productId, existingComponent.id);
      }
    }
    for (const component of components) {
      await addProductComponent(productId, component);
    }
    return getProductComponents(productId);
  } catch (error) {
    console.error("Error saving product components in Convex:", error);
    throw error;
  }
};

export const addProductComponent = async (
  productId: string,
  component: Partial<ProductInventoryComponent>,
): Promise<ProductInventoryComponent> => {
  const componentId = hasPersistedId(component.id)
    ? String(component.id)
    : createClientPublicId("CMP");
  const saved = await rpcMutation<ProductInventoryComponent>(
    rpcApi.productComponents.upsertProductComponent,
    {
      id: componentId,
      productId,
      inventoryItemId: String(component.inventoryItemId ?? ""),
      quantityRequired: Number(component.quantityRequired ?? 1),
      unitCost: component.unitCost,
      wastePercent: component.wastePercent,
      notes: component.notes || undefined,
      clientMutationId: createClientMutationId(),
    },
  );
  invalidateRpc(PRODUCT_LINK_RPC_QUERIES);
  return saved;
};

export const removeProductComponent = async (
  productId: string,
  componentId: string,
): Promise<void> => {
  try {
    await rpcMutation(rpcApi.productComponents.deleteProductComponent, {
      productId,
      componentId,
      clientMutationId: createClientMutationId(),
    });
    invalidateRpc(PRODUCT_LINK_RPC_QUERIES);
  } catch (error) {
    console.error("Error removing product component:", error);
    throw error;
  }
};

const getProductComponentCost = async (
  productId: string
): Promise<ProductComponentCost | null> => {
  try {
    const cachedComponents = await getProductComponents(productId);
    if (cachedComponents.components.length > 0) {
      return {
        productId,
        totalComponentCost: cachedComponents.totalComponentCost,
        componentCount: cachedComponents.components.length,
      };
    }
    return await rpcQuery<ProductComponentCost | null>(
      rpcApi.productComponents.getProductComponentCost,
      { productId },
    );
  } catch (error) {
    console.error("Error fetching product component cost from Convex:", error);
    return null;
  }
};

const getInventoryItemUsage = async (
  itemId: string
): Promise<{
  inventoryItemId: string;
  inventoryItemName: string;
  usedInProducts: unknown[];
}> => {
  try {
    return await rpcQuery<{
      inventoryItemId: string;
      inventoryItemName: string;
      usedInProducts: unknown[];
    }>(rpcApi.productComponents.getInventoryItemUsage, { itemId });
  } catch (error) {
    console.error("Error fetching inventory item usage from Convex:", error);
    return {
      inventoryItemId: itemId,
      inventoryItemName: "",
      usedInProducts: [],
    };
  }
};

export const getProductSuppliers = async (
  productId: string,
): Promise<ProductSupplierLink[]> =>
  rpcQuery<ProductSupplierLink[]>(rpcApi.productSuppliers.listProductSuppliers, {
    productId,
  });

export const saveProductSupplier = async (
  productId: string,
  payload: Omit<ProductSupplierLink, "id" | "productId" | "productName" | "itemType" | "supplierName"> & {
    id?: string;
  },
): Promise<ProductSupplierLink> => {
  const linkId = hasPersistedId(payload.id)
    ? String(payload.id)
    : createClientPublicId("PSS");
  const saved = await rpcMutation<ProductSupplierLink>(
    rpcApi.productSuppliers.upsertProductSupplier,
    {
      id: linkId,
      productId,
      supplierId: payload.supplierId,
      supplierSku: payload.supplierSku,
      costPrice: payload.costPrice,
      leadTimeDays: payload.leadTimeDays,
      minimumOrderQty: payload.minimumOrderQty,
      isPrimary: payload.isPrimary,
      notes: payload.notes || undefined,
      clientMutationId: createClientMutationId(),
    },
  );
  invalidateRpc(PRODUCT_LINK_RPC_QUERIES);
  return saved;
};

export const removeProductSupplier = async (
  productId: string,
  linkId: string,
): Promise<void> => {
  await rpcMutation(rpcApi.productSuppliers.deleteProductSupplier, {
    productId,
    linkId,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(PRODUCT_LINK_RPC_QUERIES);
};

export const getBundleComponents = async (
  productId: string,
): Promise<ProductBundleComponent[]> =>
  rpcQuery<ProductBundleComponent[]>(rpcApi.productBundles.listBundleComponents, {
    productId,
  });

export const saveBundleComponent = async (
  productId: string,
  payload: Omit<ProductBundleComponent, "id" | "childProductName" | "childProductType"> & {
    id?: string;
  },
): Promise<ProductBundleComponent> => {
  const componentId = hasPersistedId(payload.id)
    ? String(payload.id)
    : createClientPublicId("PBC");
  const saved = await rpcMutation<ProductBundleComponent>(
    rpcApi.productBundles.upsertBundleComponent,
    {
      id: componentId,
      productId,
      childProductId: payload.childProductId,
      quantityRequired: payload.quantityRequired,
      notes: payload.notes || undefined,
      clientMutationId: createClientMutationId(),
    },
  );
  invalidateRpc(PRODUCT_LINK_RPC_QUERIES);
  return saved;
};

export const removeBundleComponent = async (
  productId: string,
  componentId: string,
): Promise<void> => {
  await rpcMutation(rpcApi.productBundles.deleteBundleComponent, {
    productId,
    componentId,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(PRODUCT_LINK_RPC_QUERIES);
};

const getSupplierProducts = async (
  supplierId: string,
): Promise<ProductSupplierLink[]> =>
  rpcQuery<ProductSupplierLink[]>(rpcApi.productSuppliers.listSupplierProducts, {
    supplierId,
  });

// ── Recurring expenses (templates that generate bills on demand) ─────────────
const RECURRING_EXPENSE_RPC_QUERIES = [
  "recurringExpenses.listRecurringExpenses",
  "reminders.listReminders",
] as const;

export interface RecurringExpenseRecord {
  id: string;
  name: string;
  supplierId: string | null;
  amount: number;
  cadence: "weekly" | "monthly" | "quarterly" | "yearly";
  nextDueDate: string;
  isActive: boolean;
  notes?: string;
}

export const getRecurringExpenses = (): Promise<RecurringExpenseRecord[]> =>
  rpcQuery<RecurringExpenseRecord[]>(
    rpcApi.recurringExpenses.listRecurringExpenses,
    {},
  );

export const saveRecurringExpense = async (payload: {
  id?: string;
  name: string;
  supplierId?: string | null;
  amount: number;
  cadence: "weekly" | "monthly" | "quarterly" | "yearly";
  nextDueDate: string;
  isActive?: boolean;
  notes?: string;
}): Promise<RecurringExpenseRecord> => {
  const id = payload.id ?? createClientPublicId("REX");
  const saved = await rpcMutation<RecurringExpenseRecord>(
    rpcApi.recurringExpenses.upsertRecurringExpense,
    { ...payload, id, clientMutationId: createClientMutationId() },
  );
  invalidateRpc([...RECURRING_EXPENSE_RPC_QUERIES]);
  return saved;
};

export const deleteRecurringExpense = async (id: string): Promise<void> => {
  await rpcMutation(rpcApi.recurringExpenses.deleteRecurringExpense, {
    id,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc([...RECURRING_EXPENSE_RPC_QUERIES]);
};

export const generateRecurringExpenseBill = async (
  id: string,
): Promise<{ billId: string; generatedForDate: string }> => {
  const result = await rpcMutation<{ billId: string; generatedForDate: string }>(
    rpcApi.recurringExpenses.generateRecurringExpenseBill,
    { id, billId: createClientPublicId("POR"), clientMutationId: createClientMutationId() },
  );
  invalidateRpc([
    ...RECURRING_EXPENSE_RPC_QUERIES,
    ...PURCHASE_ORDER_RPC_QUERIES,
  ]);
  return result ?? { billId: "", generatedForDate: "" };
};

// ============ IMPORTS FROM A FILE ============

/** A file's rows below its header, the column (by position) each mapped field takes, and the file's name. */
export type ImportRequest = {
  rows: string[][];
  mapping: Partial<Record<string, number>>;
  fileName?: string;
  /** Catalog items: the type of every item, when no column says it. */
  itemType?: "product" | "service";
};

/** The rows as they would be imported, and why any can't be. */
export interface ImportPreview {
  records: Array<{ row: number } & Record<string, unknown>>;
  errors: CustomerImportRowError[];
}

export type ImportResult = { imported: number; publicIds: string[] };

/**
 * One import kind's preview (a read: writes nothing) and import (every row or
 * none; on refusal the RpcError's details carry the failing rows), which
 * refreshes the kind's queries and History.
 */
const importCalls = (preview: string, run: string, refreshed: readonly string[]) => ({
  preview: (request: ImportRequest) => rpcQuery<ImportPreview>(preview, request),
  run: async (request: ImportRequest) => {
    const result = await rpcMutation<ImportResult>(run, { ...request, clientMutationId: createClientMutationId() });
    invalidateRpc([...refreshed, "activity.list"]);
    return result;
  },
});

export const { preview: previewSupplierImport, run: importSuppliers } = importCalls(
  rpcApi.inventory.getSupplierImportPreview,
  rpcApi.inventory.importSuppliers,
  INVENTORY_SUPPLIER_RPC_QUERIES,
);
export const { preview: previewCatalogImport, run: importCatalogItems } = importCalls(
  rpcApi.catalog.getImportPreview,
  rpcApi.catalog.importCatalogItems,
  CATALOG_RPC_QUERIES,
);
export const { preview: previewOpeningStockImport, run: importOpeningStock } = importCalls(
  rpcApi.inventory.getOpeningStockImportPreview,
  rpcApi.inventory.importOpeningStock,
  [...INVENTORY_ITEM_RPC_QUERIES, ...INVENTORY_STOCK_RPC_QUERIES],
);
