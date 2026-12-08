// Domain data access. Business reads/writes go through the Worker RPC transport
// (`rpcQuery`/`rpcMutation`); TanStack Query caches and invalidates them.
import { businessDate, businessToday } from "@/lib/formats";
import { createClientMutationId, rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { saveSettingsChange } from "@/lib/settings-storage";
import { businessCountryAlpha2, businessCountryAlpha3 } from "@/lib/business-countries";
import { normalizeCountryToAlpha3 } from "@/shared/country";
import { normalizeCurrencyCode } from "@/shared/currency";
import { isPhonePrefixOnly, normalizePhoneToE164 } from "@/shared/phone";
import type { LineTax } from "@/shared/tax-engine";
import type { EnumValue } from "@/shared/vocabulary";
import type { INVENTORY_ITEM_STATUSES, StockMovementType, PAYMENT_STATUSES, PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES, PURCHASE_ORDER_STATUSES, SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES } from "@/shared/vocabularies";
import { DEFAULT_BASE_REGISTER_AMOUNT } from "@/shared/register-closure";
import { publicIdWith, type PublicIdPrefix } from "@/shared/public-ids";
import { api, type RpcName } from "@/lib/rpc-api";

/** A new id for a record the window is about to save; the service treats it as an idempotency hint. */
export const createClientPublicId = (prefix: PublicIdPrefix) => publicIdWith(prefix);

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

/** A supplier bill as the Expenses tab lists it: a purchase order seen as an expense (service listExpenses). */
export interface Bill {
  id: string;
  supplierId: string;
  /** A header-only expense's own title (the PO notes); none for an order with lines. */
  name?: string | null;
  amount: number;
  /** The bill's own currency (ISO 4217); null means the business currency. */
  currency?: string | null;
  status: PurchaseOrderPaymentStatus;
  paidAmount: number;
  date: string;
  createdAt?: number;
  updatedAt?: number;
  version?: number;
  hasItemLines?: boolean;
  orderStatus?: string;
}

/** A day's takings on the dashboard: one register closure (service dashboard.ts mapSale). */
export interface DailySale {
  id: string;
  date: string;
  posAmount: number;
  totalAmount: number;
  registerAmount: number;
  openingCash?: number;
  createdAt?: string;
  updatedAt?: string;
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
  paymentStatus?: PurchaseOrderPaymentStatus;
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
  /** The serials or lots the line took of a tracked item. */
  serials?: string[];
  lots?: Array<{ lotNumber: string; quantity: number; expiryDate?: string | null }>;
}

interface CustomerSaleItemStockImpact {
  id: string;
  customerSaleId: string;
  customerSaleItemId: string;
  inventoryItemId: string;
  quantityConsumed: number;
  impactSource: "made_in_house_component" | "bundle_child";
  sourceProductServiceId?: string;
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
  isAppointmentTopic?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  isMadeInHouse?: boolean;
  supplierCount?: number;
  compositionType?: "inventory_components" | "bundle" | "none";
  componentCount?: number;
  locationId?: string | null;
  /** Set when a sale line of it takes one serial- or lot-tracked item, whose units the line may name. */
  trackingMode?: "serial" | "lot" | null;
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
  isAppointmentTopic?: boolean;
  isMadeInHouse?: boolean;
  appointmentDurationMinutes?: number | null;
  bookableOnline?: boolean;
}

type CatalogItemUpdatePayload = Partial<CatalogItemFormValues> & {
  isActive?: boolean;
  isAppointmentTopic?: boolean;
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
export type InventorySupplierType = EnumValue<typeof SUPPLIER_TYPES>;
export type InventorySupplierPaymentMethod = EnumValue<typeof SUPPLIER_PAYMENT_METHODS>;
export type InventorySupplierPaymentTerms = EnumValue<typeof SUPPLIER_PAYMENT_TERMS>;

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
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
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

export type InventoryItemStatus = EnumValue<typeof INVENTORY_ITEM_STATUSES>;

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
  movementType: StockMovementType;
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
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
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
  /** The item's default tax group (settings); null follows the business default. */
  taxGroupId?: string | null;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  lowStock?: boolean;
  suppliers?: InventoryItemSupplier[];
  recentMovements?: InventoryStockMovement[];
}

type InventoryItemSavePayload = Partial<InventoryItem>;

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

export type PurchaseOrderStatus = EnumValue<typeof PURCHASE_ORDER_STATUSES>;
export type PurchaseOrderPaymentStatus = EnumValue<typeof PAYMENT_STATUSES>;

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
  /** The line's own tax group; none takes the business default. */
  taxGroupId?: string | null;
  /** The gross, through the tax engine. */
  lineTotal?: number;
  netAmount?: number;
  taxAmount?: number;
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

type ApiRow = Record<string, unknown>;

// ============ BILLS ============

/** What the bill form edits: the header. Payment is saved on its own (savePayment). */
export type BillHeader = Pick<Bill, "supplierId" | "amount" | "date"> &
  Partial<Pick<Bill, "id" | "name" | "hasItemLines" | "orderStatus">>;

/** A bill is a purchase order: a header-only one carries its amount as the subtotal. */
export const saveBill = async (bill: BillHeader): Promise<void> => {
  // No payment fields: the server keeps the payment it has (a new bill is unpaid).
  await rpcMutation(api.purchaseOrders.upsertPurchaseOrder, {
    ...(bill.id ? { id: bill.id } : {}),
    supplierId: bill.supplierId,
    orderDate: bill.date,
    status: (bill.orderStatus as PurchaseOrderStatus | undefined) ?? "draft",
    shippingCost: 0,
    discountAmount: 0,
    // The server ignores the subtotal of an order with lines (their sum is its amount).
    subtotal: Number(bill.amount) || 0,
    // The title lives in the notes of a header-only bill; an order with lines keeps its own notes.
    ...(bill.hasItemLines ? {} : { notes: bill.name?.trim() || undefined }),
    items: [],
    clientMutationId: createClientMutationId(),
  });
};

export const deleteBill = async (id: string): Promise<void> => {
  await rpcMutation(api.purchaseOrders.deletePurchaseOrder, {
    id,
    clientMutationId: createClientMutationId(),
  });
};

// Payment-only update for a purchase order / bill. Sends ONLY the payment
// fields, so the order's status, line items, subtotal, shipping and discount are
// left untouched server-side (the sparse-update path). Safe for both header-only
// bills and item-based orders — used by "Manage payment" on both tabs. The
// server clamps a partial amount and derives paid/unpaid.
export const savePayment = async (
  id: string,
  status: Bill["status"],
  paidAmount: number,
): Promise<void> => {
  await rpcMutation(api.purchaseOrders.upsertPurchaseOrder, {
    id,
    paymentStatus: status,
    paidAmount,
    clientMutationId: createClientMutationId(),
  });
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


export const saveRegisterClosure = async (
  payload: RegisterClosureMutationPayload,
  _options: RegisterClosureMutationOptions = {},
): Promise<void> => {
  const closureId = payload.id ?? createClientPublicId("RCL");
  await rpcMutation(api.registerClosures.upsertRegisterClosure, {
    id: closureId,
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
};

export const deleteRegisterClosure = async (
  id: string,
  _options: RegisterClosureMutationOptions = {},
): Promise<void> => {
  await rpcMutation(api.registerClosures.deleteRegisterClosure, {
    id,
    clientMutationId: createClientMutationId(),
  });
};


export const getCustomerSales = async (): Promise<CustomerSaleRecord[]> =>
  rpcQuery<CustomerSaleRecord[]>(api.customerSales.listCustomerSales);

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
  isAppointmentTopic: toBoolean(
    row.isAppointmentTopic,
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
    /** The serials or lots the line takes of the tracked item it sells (else the oldest go first). */
    serials?: string[];
    lots?: Array<{ lotNumber: string; quantity: number }>;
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
      item.id ??
      createClientPublicId("SLI"),
  );
  await rpcMutation(api.customerSales.upsertCustomerSale, {
    id: saleId,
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
      ...(item.serials?.length ? { serials: item.serials } : {}),
      ...(item.lots?.length ? { lots: item.lots } : {}),
      notes: item.notes || undefined,
      stockImpactId: options.stockImpactIds?.[index],
      stockMovementId: options.stockMovementIds?.[index],
      stockReversalMovementId: options.reversalMovementIds?.[index],
    })),
    clientMutationId: createClientMutationId(),
  });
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
      item.id ??
      createClientPublicId("SLI"),
  );
  await rpcMutation(api.customerSales.upsertCustomerSale, {
    id,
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
      ...(item.serials?.length ? { serials: item.serials } : {}),
      ...(item.lots?.length ? { lots: item.lots } : {}),
      notes: item.notes || undefined,
      stockImpactId: options.stockImpactIds?.[index],
      stockMovementId: options.stockMovementIds?.[index],
      stockReversalMovementId: options.reversalMovementIds?.[index],
    })),
    clientMutationId: createClientMutationId(),
  });
};

export const deleteCustomerSale = async (id: string): Promise<void> => {
  await rpcMutation(api.customerSales.deleteCustomerSale, {
    id,
    clientMutationId: createClientMutationId(),
  });
};

interface TemplateSearchParams {
  query?: string;
  type?: ProductServiceItemType;
  limit?: number;
  sector?: string;
}

const CATALOG_TEMPLATE_BOOTSTRAP_LIMIT = 2000;

export const fetchProductServiceTemplates = async (
  params: TemplateSearchParams = {}
): Promise<ProductServiceTemplate[]> => {
  try {
    const data = await rpcQuery<ProductServiceTemplate[]>(api.catalog.listTemplates, {
      query: params.query || undefined,
      type: params.type || undefined,
      limit: params.limit ?? CATALOG_TEMPLATE_BOOTSTRAP_LIMIT,
      sector: params.sector || undefined,
    });
    return data;
  } catch (error) {
    console.error("Error fetching templates:", error);
    throw error;
  }
};


export const getCatalogItems = async (): Promise<StoreCatalogItem[]> =>
  rpcQuery<StoreCatalogItem[]>(api.catalog.listCatalogItems);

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
    isAppointmentTopic: payload.isAppointmentTopic ?? true,
    appointmentDurationMinutes: payload.appointmentDurationMinutes ?? null,
    bookableOnline: payload.bookableOnline ?? false,
    notes: payload.notes ?? null,
    createdAt: now,
    updatedAt: now,
    categoryCode: manualTemplate?.categoryCode ?? template?.categoryCode ?? "",
    categoryLabel: manualTemplate?.categoryLabel ?? template?.categoryLabel ?? "",
    templateName:
      manualTemplate?.templateName ?? template?.templateName ?? payload.customName,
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
    templateId: item.templateId || undefined,
    customName: item.customName,
    defaultPrice: item.defaultPrice,
    vatRate: item.vatRate,
    taxGroupId: item.taxGroupId ?? undefined,
    itemType: item.itemType,
    unitLabel: item.unitLabel,
    notes: item.notes || undefined,
    isActive: item.isActive,
    isAppointmentTopic: item.isAppointmentTopic ?? true,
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
    api.catalog.upsertCatalogItem,
    {
      ...buildCatalogCreateMutationArgs(item, payload),
      locationId: payload.locationId ?? undefined,
      clientMutationId: createClientMutationId(),
    },
  );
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
    isAppointmentTopic: payload.isAppointmentTopic ?? existing.isAppointmentTopic ?? true,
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
    api.catalog.upsertCatalogItem,
    {
      ...buildCatalogMutationArgs(item),
      locationId: payload.locationId ?? existing.locationId ?? undefined,
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
};

export const deleteCatalogItem = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.catalog.deleteCatalogItem, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
};

// ============ SETTINGS ============
// Read the settings with useRpcQuery(api.settings.getSettings): they live only in
// the query cache, which the desktop app keeps in memory.


/** Saves the base register amount and the business currency (none chosen leaves it unchanged). */
export const saveSettings = async (settings: Settings): Promise<Settings> => {
  const normalizedSettings = normalizeSettingsRecord(settings);
  const result = await saveSettingsChange<Settings>(api.settings.updateSettings, {
    baseRegisterAmount: normalizedSettings.baseRegisterAmount,
    ...(normalizedSettings.currency ? { currency: normalizedSettings.currency } : {}),
    expectedVersion: normalizedSettings.version,
  });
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
    api.businessProfile.saveBusinessProfile,
    {
      ...profile,
      ...(version > 0 ? { expectedVersion: version } : {}),
      clientMutationId: createClientMutationId(),
    },
  );
  return result;
};

/** Org payment identifiers for the IRIS/SEPA document QR. */
export const savePaymentSettings = async (payment: {
  iban: string;
  beneficiary: string;
  bic?: string;
}): Promise<{ payment: { iban: string | null; beneficiary: string | null; bic: string | null } }> => {
  return saveSettingsChange(api.settings.updatePaymentSettings, {
    iban: payment.iban,
    beneficiary: payment.beneficiary,
    bic: payment.bic,
  });
};

/** The business time zone (an IANA zone): what today, this month and a business date are for this business file. */
export const saveBusinessTimeZone = async (timeZone: string): Promise<{ timeZone: string }> => {
  return saveSettingsChange(api.settings.updateTimeZone, { timeZone });
};

// ============ BOOKINGS ============

/** A booking as the service returns it (bookings.ts bookingResponse). */
export interface Booking {
  id: string;
  platform: string;
  platformBookingId: string;
  platformConfirmationCode?: string | null;
  propertyName?: string | null;
  guestName: string;
  guestEmail: string;
  guestPhone?: string | null;
  guestCountry?: string | null;
  guestTaxId?: string | null;
  checkInDate: string;
  checkOutDate: string;
  numNights: number;
  numGuests: number;
  totalPrice: number;
  currency?: string | null;
  netAmount: number;
  /** The per-stay tourist or city tax: one amount per booking. */
  touristTax: number;
  guestServiceFee?: number | null;
  hostServiceFee?: number | null;
  grossRevenue?: number | null;
  bookingStatus: string;
  bookingDate: string;
  createdAt: number;
  updatedAt?: number | null;
  version?: number;
}


export const saveBooking = async (booking: Partial<Booking>): Promise<void> => {
  const saved = await rpcMutation<Booking>(api.bookings.upsertBooking, {
    id: booking.id || createClientPublicId("BKG"),
    clientMutationId: createClientMutationId(),
    platform: booking.platform || undefined,
    platformBookingId: booking.platformBookingId,
    platformConfirmationCode: booking.platformConfirmationCode,
    propertyName: booking.propertyName,
    guestName: booking.guestName || "",
    guestEmail: booking.guestEmail || "",
    guestPhone: toOptionalCanonicalPhone(booking.guestPhone, { country: booking.guestCountry }) || undefined,
    guestCountry: toOptionalCanonicalCountry(booking.guestCountry),
    guestTaxId: booking.guestTaxId,
    checkInDate: booking.checkInDate || "",
    checkOutDate: booking.checkOutDate || "",
    numNights: Number(booking.numNights || 0),
    numGuests: Number(booking.numGuests || 1),
    totalPrice: Number(booking.totalPrice || 0),
    currency: normalizeCurrencyCode(booking.currency),
    netAmount: booking.netAmount != null ? Number(booking.netAmount) : Number(booking.totalPrice || 0),
    touristTax: Number(booking.touristTax || 0),
    guestServiceFee: booking.guestServiceFee ?? undefined,
    hostServiceFee: booking.hostServiceFee ?? undefined,
    grossRevenue: booking.grossRevenue ?? undefined,
    bookingStatus: booking.bookingStatus || "confirmed",
    bookingDate: booking.bookingDate || businessToday(),
  });
};

export const updateBooking = (id: string, booking: Partial<Booking>): Promise<void> =>
  saveBooking({ ...booking, id });

export const deleteBooking = async (id: string): Promise<void> => {
  await rpcMutation(api.bookings.deleteBooking, {
    id,
    clientMutationId: createClientMutationId(),
  });
};

// ============ CUSTOMERS ============

/** A customer as the service returns it (customers.ts customerResponse). */
export interface Customer {
  id: string;
  customerType: "individual" | "business";
  fullName: string;
  avatarUrl?: string | null;
  companyName?: string | null;
  taxId?: string | null;
  taxOffice?: string | null;
  email?: string | null;
  phone?: string | null;
  countryCode?: string | null;
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  /** ISO alpha-3; none on a customer made from a lead that named no country. */
  country?: string | null;
  customerSince: string;
  lastPurchaseDate?: string | null;
  totalPurchases: number;
  totalVisits: number;
  averagePurchaseValue: number;
  customerSegment: "new" | "regular" | "vip" | "inactive";
  preferredContactMethod: "email" | "phone" | "sms";
  marketingConsent: boolean;
  notes?: string | null;
  priceListId?: string | null;
  creditLimit?: number | null;
  /** A tax group that overrides the items' groups on this customer's sales (an exempt one marks them exempt). */
  taxGroupId?: string | null;
  isActive: boolean;
  createdAt: number;
  updatedAt?: number | null;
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

/**
 * The save arguments: the edit over the saved customer, so a partial edit
 * never clears a field it leaves out. Only the price list, credit limit and
 * tax group take null from the edit as "clear".
 */
function customerMutationArgs(edit: Partial<Customer>, id: string, saved?: Customer | null) {
  const pick = <K extends keyof Customer>(key: K) => edit[key] ?? saved?.[key];
  const clearable = <K extends "priceListId" | "creditLimit" | "taxGroupId">(key: K) =>
    edit[key] !== undefined ? edit[key] : saved?.[key];
  const country = toCanonicalCountry(pick("country")) || businessCountryAlpha3();
  return {
    id,
    customerType: pick("customerType") ?? "individual",
    fullName: pick("fullName") ?? "",
    companyName: pick("companyName") || undefined,
    taxId: pick("taxId") || undefined,
    taxOffice: pick("taxOffice") || undefined,
    email: pick("email") || undefined,
    phone: toOptionalCanonicalPhone(pick("phone"), { country }) || undefined,
    address: pick("address") || undefined,
    city: pick("city") || undefined,
    postalCode: pick("postalCode") || undefined,
    country,
    customerSegment: pick("customerSegment") ?? "new",
    preferredContactMethod: pick("preferredContactMethod") ?? "email",
    marketingConsent: Boolean(pick("marketingConsent")),
    notes: pick("notes") || undefined,
    priceListId: clearable("priceListId") || undefined,
    creditLimit: clearable("creditLimit") ?? undefined,
    taxGroupId: clearable("taxGroupId") || undefined,
  };
}


export const getCustomers = (): Promise<Customer[]> => rpcQuery<Customer[]>(api.customers.listCustomers);

const getCustomerById = (id: string): Promise<Customer | null> =>
  rpcQuery<Customer | null>(api.customers.getCustomer, { id });

export const saveCustomer = async (customerData: Partial<Customer>): Promise<Customer> => {
  const result = await rpcMutation<Customer>(api.customers.upsertCustomer, {
    ...customerMutationArgs(customerData, customerData.id ?? createClientPublicId("CUS")),
    clientMutationId: createClientMutationId(),
  });
  return result;
};

export const updateCustomer = async (
  id: string,
  customerData: Partial<Customer>,
): Promise<Customer> => {
  // Merge over the current server row so a partial patch never clears
  // unspecified fields.
  const existing = await getCustomerById(id);
  const result = await rpcMutation<Customer>(api.customers.upsertCustomer, {
    ...customerMutationArgs(customerData, id, existing),
    // The version the edit started from, not the server's current one:
    // a newer save from another window must refuse this one.
    ...(customerData.version != null ? { expectedVersion: customerData.version } : {}),
    clientMutationId: createClientMutationId(),
  });
  return result;
};

export const deleteCustomer = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.customers.deleteCustomer, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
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
  await rpcMutation(api.customers.updateCustomerAvatar, {
    id,
    file: await avatarUpload(image),
    clientMutationId: createClientMutationId(),
  });
};

// ============ HISTORY ============

export interface ReverseActivityResult {
  reversed: boolean;
  alreadyReversed?: boolean;
  blockers?: Array<{ label: string; count: number }>;
  reason?: string;
}

/** Undoes one History entry. */
export const reverseActivity = (id: string) =>
  rpcMutation<ReverseActivityResult>(api.activity.reverse, {
    id,
    clientMutationId: createClientMutationId(),
  });

// ============ PERSONNEL ============

export type PersonnelEmploymentType = EnumValue<typeof PERSONNEL_EMPLOYMENT_TYPES>;

export type PersonnelStatus = EnumValue<typeof PERSONNEL_STATUSES>;
export type PersonnelPayType = EnumValue<typeof PERSONNEL_PAY_TYPES>;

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
  createdAt: number;
  updatedAt?: number | null;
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
  const now = Date.now();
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
        defaultCountryAlpha2: businessCountryAlpha2(),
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
          defaultCountryAlpha2: businessCountryAlpha2(),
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
        defaultCountryAlpha2: businessCountryAlpha2(),
      }) || undefined,
    taxId: personnel.taxId || undefined,
    socialInsuranceNumber: personnel.socialInsuranceNumber || undefined,
    emergencyContactName: personnel.emergencyContactName || undefined,
    emergencyContactPhone:
      toOptionalCanonicalPhone(personnel.emergencyContactPhone, {
        defaultCountryAlpha2: businessCountryAlpha2(),
      }) || undefined,
    notes: personnel.notes || undefined,
    locationId: personnel.locationId ?? undefined,
  };
}


export const getPersonnel = async (): Promise<Personnel[]> => {
  return rpcQuery<Personnel[]>(api.personnel.listPersonnel, {});
};

export const savePersonnel = async (
  payload: Partial<Personnel>,
): Promise<Personnel> => {
  const personnel = buildLocalPersonnel(
    payload,
    payload.id ?? createClientPublicId("PER"),
  );
  const result = await rpcMutation<Personnel>(
    api.personnel.upsertPersonnel,
    {
      ...buildPersonnelMutationArgs(personnel),
      clientMutationId: createClientMutationId(),
    },
  );
  return result;
};

export const updatePersonnel = async (
  id: string,
  payload: Partial<Personnel>,
): Promise<Personnel> => {
  // Merge over the current server row so a partial patch never clears
  // unspecified fields (no single-get RPC exists for personnel).
  const existing = (await getPersonnel()).find((person) => person.id === id);
  const personnel = buildLocalPersonnel({ ...payload, id }, id, existing);
  const result = await rpcMutation<Personnel>(
    api.personnel.upsertPersonnel,
    {
      ...buildPersonnelMutationArgs(personnel),
      clientMutationId: createClientMutationId(),
    },
  );
  return result;
};

export const deletePersonnel = async (id: string): Promise<void> => {
  await rpcMutation(api.personnel.deletePersonnel, {
    id,
    clientMutationId: createClientMutationId(),
  });
};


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
    api.inventory.listInventorySuppliers,
    { q: params?.q, status: params?.status, limit: params?.limit },
  );
  return suppliers.map(normalizeSupplierResponse);
};

export const getInventorySupplierById = async (
  id: string,
): Promise<InventorySupplier | null> => {
  const supplier = await rpcQuery<InventorySupplier | null>(
    api.inventory.getInventorySupplier,
    { id },
  );
  return supplier ? normalizeSupplierResponse(supplier) : null;
};

export const saveInventorySupplier = async (
  supplier: Partial<InventorySupplier>,
): Promise<InventorySupplier> => {
  const supplierId = supplier.id ?? createClientPublicId("SUP");
  const saved = await rpcMutation<InventorySupplier>(
    api.inventory.upsertInventorySupplier,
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
        id: contact.id ? String(contact.id) : undefined,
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
      ...(supplier.version != null ? { expectedVersion: supplier.version } : {}),
      clientMutationId: createClientMutationId(),
    },
  );
  const normalized = normalizeSupplierResponse(saved);
  return normalized;
};

export const deleteInventorySupplier = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventorySupplier, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
};

/** Sets (an image) or removes (null) a supplier's avatar; the server stores the image in the business file. */
export const updateInventorySupplierAvatar = async (id: string, image: Blob | null): Promise<void> => {
  await rpcMutation(api.inventory.updateInventorySupplierAvatar, {
    id,
    file: await avatarUpload(image),
    clientMutationId: createClientMutationId(),
  });
};

// ============ INVENTORY CATEGORIES ============

const getInventoryCategories = async (): Promise<
  InventoryCategory[]
> => {
  try {
    return await rpcQuery<InventoryCategory[]>(
      api.inventory.listInventoryCategories,
      {},
    );
  } catch (error) {
    console.error("Error fetching inventory categories:", error);
    return [];
  }
};


export const saveInventoryCategory = async (
  category: Partial<InventoryCategory>,
): Promise<InventoryCategory> => {
  const categoryId = category.id ?? createClientPublicId("CTG");
  const saved = await rpcMutation<InventoryCategory>(
    api.inventory.upsertInventoryCategory,
    {
      id: categoryId,
      name: category.name || "",
      description: category.description,
      parentId: category.parentId,
      sortOrder: category.sortOrder,
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
};

export const deleteInventoryCategory = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventoryCategory, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
};

// ============ INVENTORY ITEMS ============

const getInventoryItems = async (params?: {
  q?: string;
  categoryId?: string;
  supplierId?: string;
  lowStock?: boolean;
  status?: InventoryItemStatus;
  limit?: number;
}): Promise<InventoryItem[]> =>
  rpcQuery<InventoryItem[]>(api.inventory.listInventoryItems, {
    q: params?.q,
    categoryId: params?.categoryId,
    supplierId: params?.supplierId,
    lowStock: params?.lowStock,
    status: params?.status,
    limit: params?.limit,
  });

export const getInventoryItemsForProductComponents = async (): Promise<
  InventoryItem[]
> => getInventoryItems({ limit: 500, status: "active" });

export const getInventoryItemById = async (
  id: string,
): Promise<InventoryItem | null> =>
  rpcQuery<InventoryItem | null>(api.inventory.getInventoryItem, { id });


export const saveInventoryItem = async (
  item: InventoryItemSavePayload,
): Promise<InventoryItem> => {
  const itemId = item.id ?? createClientPublicId("ITM");
  const saved = await rpcMutation<InventoryItem>(
    api.inventory.upsertInventoryItem,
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
      taxGroupId: item.taxGroupId,
      notes: item.notes,
      suppliers: item.suppliers?.map((supplier) => ({
        supplierId: supplier.supplierId,
        supplierSku: supplier.supplierSku,
        costPrice: supplier.costPrice,
        leadTimeDays: supplier.leadTimeDays,
        minimumOrderQty: supplier.minimumOrderQty,
        isPreferred: supplier.isPreferred,
      })),
      ...(item.version != null ? { expectedVersion: item.version } : {}),
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
};

export const deleteInventoryItem = async (
  id: string,
  cascade = false,
): Promise<void> => {
  await rpcMutation(api.inventory.deleteInventoryItem, {
    id,
    ...(cascade ? { cascade: true } : {}),
    clientMutationId: createClientMutationId(),
  });
};

const getLowStockItems = async (): Promise<InventoryItem[]> =>
  rpcQuery<InventoryItem[]>(api.inventory.listLowStockItems, {});


export const getStockMovements = async (
  itemId?: string,
  limit?: number,
): Promise<InventoryStockMovement[]> =>
  rpcQuery<InventoryStockMovement[]>(api.inventory.listStockMovements, {
    itemId,
    limit,
  });

export const getStockCounts = async (
  limit = 100,
): Promise<InventoryStockCount[]> =>
  rpcQuery<InventoryStockCount[]>(api.inventory.listStockCounts, { limit });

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
    api.inventory.reconcileStockCount,
    {
      id: countId,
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
    api.inventory.createStockMovement,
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
    api.inventory.transferStock,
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
  return saved;
};

export interface ReplenishmentResult {
  ordersCreated: number;
  createdOrders: Array<{ purchaseOrderId: string; supplierId: string; lineCount: number }>;
  skipped: Array<{ itemId: string; itemName: string }>;
}


const getPurchaseOrders = async (params?: {
  q?: string;
  supplierId?: string;
  status?: PurchaseOrderStatus;
  from?: string;
  to?: string;
  limit?: number;
}): Promise<PurchaseOrder[]> =>
  rpcQuery<PurchaseOrder[]>(api.purchaseOrders.listPurchaseOrders, {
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
  rpcQuery<PurchaseOrder | null>(api.purchaseOrders.getPurchaseOrder, { id });

/** Approves an over-threshold purchase order. */
export const approvePurchaseOrder = async (id: string): Promise<PurchaseOrder> => {
  const saved = await rpcMutation<PurchaseOrder>(
    api.purchaseOrders.approvePurchaseOrder,
    { id, clientMutationId: createClientMutationId() },
  );
  return saved;
};

export const savePurchaseOrder = async (
  order: Partial<PurchaseOrder> & { items: PurchaseOrderItem[] },
): Promise<PurchaseOrder> => {
  const isUpdate = Boolean(order.id);
  const orderId = isUpdate ? String(order.id) : createClientPublicId("POR");
  const hasItems = Boolean(order.items && order.items.length > 0);
  const clientMutationId = createClientMutationId();

  // Status-only patch keeps its dedicated server path (no item replacement).
  if (isUpdate && !hasItems && typeof order.status === "string") {
    const saved = await rpcMutation<PurchaseOrder>(
      api.purchaseOrders.updatePurchaseOrderStatus,
      { id: orderId, status: order.status, clientMutationId },
    );
    return saved;
  }

  const normalizedItems = (order.items ?? []).map((item) => ({
    ...item,
    id: item.id ? String(item.id) : createClientPublicId("POI"),
  }));
  const isHeaderOnlyBill =
    !isUpdate && normalizedItems.length === 0 && Number(order.subtotal ?? 0) > 0;

  const saved = await rpcMutation<PurchaseOrder>(
    api.purchaseOrders.upsertPurchaseOrder,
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
            taxGroupId: item.taxGroupId ?? undefined,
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
  return saved;
};

/** Create draft POs from low-stock items, grouped by preferred supplier. */
export const createReplenishmentDraft = async (
  options: { itemIds?: string[] } = {},
): Promise<ReplenishmentResult> => {
  const result = await rpcMutation<ReplenishmentResult>(
    api.purchaseOrders.createReplenishmentDraft,
    { itemIds: options.itemIds, clientMutationId: createClientMutationId() },
  );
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
  }>(api.purchaseOrders.receivePurchaseOrder, {
    id: orderId,
    receiptId,
    items: items.map((item, index) => ({
      ...item,
      receiptItemId: receiptItemIds[index],
    })),
    notes,
    clientMutationId: options.clientMutationId ?? createClientMutationId(),
  });
  return result ?? { receiptId, orderStatus: "partial" };
};

export const deletePurchaseOrder = async (id: string): Promise<void> => {
  await rpcMutation(api.purchaseOrders.deletePurchaseOrder, {
    id,
    clientMutationId: createClientMutationId(),
  });
};


export const getProductComponents = async (
  productId: string,
): Promise<{
  productId: string;
  components: ProductInventoryComponent[];
  totalComponentCost: number;
}> =>
  rpcQuery(api.productComponents.listProductComponents, { productId });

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
        .map((component) => (component.id ? String(component.id) : null))
        .filter((id): id is string => id !== null),
    );
    for (const existingComponent of existing.components) {
      if (
        Boolean(existingComponent.id) &&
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
    console.error("Error saving product components:", error);
    throw error;
  }
};

export const addProductComponent = async (
  productId: string,
  component: Partial<ProductInventoryComponent>,
): Promise<ProductInventoryComponent> => {
  const componentId = component.id
    ? String(component.id)
    : createClientPublicId("CMP");
  const saved = await rpcMutation<ProductInventoryComponent>(
    api.productComponents.upsertProductComponent,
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
  return saved;
};

export const removeProductComponent = async (
  productId: string,
  componentId: string,
): Promise<void> => {
  try {
    await rpcMutation(api.productComponents.deleteProductComponent, {
      productId,
      componentId,
      clientMutationId: createClientMutationId(),
    });
  } catch (error) {
    console.error("Error removing product component:", error);
    throw error;
  }
};

export const getProductSuppliers = async (
  productId: string,
): Promise<ProductSupplierLink[]> =>
  rpcQuery<ProductSupplierLink[]>(api.productSuppliers.listProductSuppliers, {
    productId,
  });

export const saveProductSupplier = async (
  productId: string,
  payload: Omit<ProductSupplierLink, "id" | "productId" | "productName" | "itemType" | "supplierName"> & {
    id?: string;
  },
): Promise<ProductSupplierLink> => {
  const linkId = payload.id
    ? String(payload.id)
    : createClientPublicId("PSS");
  const saved = await rpcMutation<ProductSupplierLink>(
    api.productSuppliers.upsertProductSupplier,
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
  return saved;
};

export const removeProductSupplier = async (
  productId: string,
  linkId: string,
): Promise<void> => {
  await rpcMutation(api.productSuppliers.deleteProductSupplier, {
    productId,
    linkId,
    clientMutationId: createClientMutationId(),
  });
};

export const getBundleComponents = async (
  productId: string,
): Promise<ProductBundleComponent[]> =>
  rpcQuery<ProductBundleComponent[]>(api.productBundles.listBundleComponents, {
    productId,
  });

export const saveBundleComponent = async (
  productId: string,
  payload: Omit<ProductBundleComponent, "id" | "childProductName" | "childProductType"> & {
    id?: string;
  },
): Promise<ProductBundleComponent> => {
  const componentId = payload.id
    ? String(payload.id)
    : createClientPublicId("PBC");
  const saved = await rpcMutation<ProductBundleComponent>(
    api.productBundles.upsertBundleComponent,
    {
      id: componentId,
      productId,
      childProductId: payload.childProductId,
      quantityRequired: payload.quantityRequired,
      notes: payload.notes || undefined,
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
};

export const removeBundleComponent = async (
  productId: string,
  componentId: string,
): Promise<void> => {
  await rpcMutation(api.productBundles.deleteBundleComponent, {
    productId,
    componentId,
    clientMutationId: createClientMutationId(),
  });
};

const getSupplierProducts = async (
  supplierId: string,
): Promise<ProductSupplierLink[]> =>
  rpcQuery<ProductSupplierLink[]>(api.productSuppliers.listSupplierProducts, {
    supplierId,
  });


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
    api.recurringExpenses.upsertRecurringExpense,
    { ...payload, id, clientMutationId: createClientMutationId() },
  );
  return saved;
};

export const deleteRecurringExpense = async (id: string): Promise<void> => {
  await rpcMutation(api.recurringExpenses.deleteRecurringExpense, {
    id,
    clientMutationId: createClientMutationId(),
  });
};

export const generateRecurringExpenseBill = async (
  id: string,
): Promise<{ billId: string; generatedForDate: string }> => {
  const result = await rpcMutation<{ billId: string; generatedForDate: string }>(
    api.recurringExpenses.generateRecurringExpenseBill,
    { id, billId: createClientPublicId("POR"), clientMutationId: createClientMutationId() },
  );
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

/** A row the import can't take: its row number in the file (the header is row 1), the field and why. */
export interface ImportRowError {
  row: number;
  field: string | null;
  message: string;
}

/** The rows as they would be imported, and why any can't be. */
export interface ImportPreview {
  records: Array<{ row: number } & Record<string, unknown>>;
  errors: ImportRowError[];
}

export type ImportResult = { imported: number; publicIds: string[] };

/**
 * One import kind's preview (a read: writes nothing) and import (every row or
 * none; on refusal the RpcError's details carry the failing rows).
 */
const importCalls = (preview: RpcName, run: RpcName) => ({
  preview: (request: ImportRequest) => rpcQuery<ImportPreview>(preview, request),
  run: (request: ImportRequest) =>
    rpcMutation<ImportResult>(run, { ...request, clientMutationId: createClientMutationId() }),
});

export const { preview: previewCustomerImport, run: importCustomers } = importCalls(
  api.customers.getImportPreview,
  api.customers.importCustomers,
);
export const { preview: previewSupplierImport, run: importSuppliers } = importCalls(
  api.inventory.getSupplierImportPreview,
  api.inventory.importSuppliers,
);
export const { preview: previewCatalogImport, run: importCatalogItems } = importCalls(
  api.catalog.getImportPreview,
  api.catalog.importCatalogItems,
);
export const { preview: previewOpeningStockImport, run: importOpeningStock } = importCalls(
  api.inventory.getOpeningStockImportPreview,
  api.inventory.importOpeningStock,
);
