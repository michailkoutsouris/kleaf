import * as z from "zod";

import { t } from "./i18n";
import { normalizeCountryToAlpha3 } from "../shared/country";
import { normalizeCurrencyCode } from "../shared/currency";
import {
  isPhonePrefixOnly,
  normalizePhoneToE164,
  type PhoneContext,
} from "../shared/phone";
import { OPERATION_MODULE_IDS } from "./operation-modules";

/**
 * International Tax ID (VAT/TIN) validation patterns
 * Supports major international tax systems
 */
const INTERNATIONAL_TAX_ID_PATTERNS: Record<string, RegExp> = {
  // European VAT Numbers (with country prefix)
  EU: /^[A-Z]{2}\d{2}[A-Z0-9]{1,30}$/, // Format: CCNNXXXXXXXX (CC=country, NN=type/number)
  // Greece (Greek Tax Authority - ΑΦΜ) - 9 digits
  GR: /^(\d{9})$|^(EL\d{9})$/,
  // Germany (Umsatzsteuer-Identifikationsnummer) - DE + 9 digits
  DE: /^DE\d{9}$/,
  // France (Numéro de TVA) - FR + 11 characters
  FR: /^FR[0-9A-Z]{2}[0-9]{9}$/,
  // Italy (Partita IVA) - 11 digits
  IT: /^(\d{11})$|^(IT\d{11})$/,
  // Spain (NIF/CIF) - 9 characters
  ES: /^([A-Z]\d{7}[0-9A-Z]|\d{8}[A-Z])$|^(ES[A-Z0-9]{9})$/,
  // United Kingdom - 12 digits (format: GBNNNNNNNNNNNN)
  GB: /^GB\d{12}$|^\d{12}$/,
  // Poland - 10 digits
  PL: /^PL\d{10}$|\d{10}$/,
  // Netherlands - 12 digits (format: NLUUUUUUUUUUB01)
  NL: /^NL\d{12}B\d{2}$|\d{12}$/,
  // Belgium - 12 digits (format: BEUUUUUUUUUUU)
  BE: /^BE\d{12}$|\d{12}$/,
  // Austria - 9 digits (format: ATU + 8 digits)
  AT: /^ATU\d{8}$|\d{9}$/,
  // Portugal - 9 digits
  PT: /^PT\d{9}$|\d{9}$/,
  // Ireland - 8 digits + letters
  IE: /^IE\d{7}[A-Z]{1,2}$|\d{7}[A-Z]{1,2}$/,
  // Finland - 8 digits
  FI: /^FI\d{8}$|\d{8}$/,
  // Denmark - 8 digits
  DK: /^DK\d{8}$|\d{8}$/,
  // Sweden - 12 digits
  SE: /^SE\d{12}$|\d{12}$/,
  // USA - EIN (Employer Identification Number) - 9 digits (format: XX-XXXXXXX)
  US: /^\d{2}-\d{7}$|\d{9}$/,
  // Canada - Business Number - 9 digits + program ID
  CA: /^\d{2}[R]\d{6}$|\d{9}$/,
  // Australia - ABN - 11 digits
  AU: /^\d{11}$/,
  // New Zealand - GST Number - 9 digits with optional dashes
  NZ: /^\d{2}-\d{3}-\d{3}|\d{9}$/,
  // Switzerland - UID (Unternehmens-Identifikationsnummer) - 12 digits
  CH: /^CHE\d{9}$|\d{12}$/,
  // Norway - Organisasjonsnummer - 9 digits
  NO: /^\d{9}$/,
  // India - GSTIN - 15 alphanumeric
  IN: /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/,
  // Brazil - CNPJ - 14 digits
  BR: /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{14}$/,
  // Mexico - RFC - 13 alphanumeric
  MX: /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/,
  // Japan - Corporate Number - 13 digits
  JP: /^\d{13}$/,
  // Singapore - UEN - 9 or 10 characters
  SG: /^[0-9]{8}[A-Z]{1,2}$|^[0-9]{9}[A-Z]$|\d{8,10}$/,
  // Hong Kong - BRN - 8 digits
  HK: /^\d{8}$/,
  // South Korea - BRN - 12 digits
  KR: /^\d{12}$/,
};

/**
 * Validate international Tax ID / VAT Number
 * Accepts formats with or without country prefix
 */
const validateInternationalTaxId = (taxId: string): boolean => {
  if (!taxId || taxId.length < 6) return false;

  const normalized = taxId.replace(/[\s./-]/g, "").toUpperCase();

  // Check if it matches any known pattern
  for (const pattern of Object.values(INTERNATIONAL_TAX_ID_PATTERNS)) {
    if (pattern.test(normalized)) {
      return true;
    }
  }

  // Fallback: Accept any combination of 6-30 alphanumeric characters
  return /^[A-Z0-9]{6,30}$/.test(normalized);
};

const INVALID_COUNTRY_MESSAGE = "Please select a valid country";
const INVALID_CURRENCY_MESSAGE = "Please select a valid currency";
const INVALID_PHONE_MESSAGE = "Invalid phone number";

function normalizeOptionalPhoneField(
  value: string | undefined,
  context: PhoneContext,
  ctx: z.RefinementCtx,
  path: Array<string | number>,
) {
  const rawValue = value?.trim() ?? "";

  if (!rawValue || isPhonePrefixOnly(rawValue, context)) {
    return undefined;
  }

  const normalized = normalizePhoneToE164(rawValue, context);
  if (!normalized) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: INVALID_PHONE_MESSAGE,
    });
    return z.NEVER;
  }

  return normalized;
}

const requiredCountrySchema = z
  .string()
  .max(100, "Country must not exceed 100 characters")
  .trim()
  .min(2, "Country is required")
  .transform((value, ctx) => {
    const normalized = normalizeCountryToAlpha3(value);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_COUNTRY_MESSAGE,
      });
      return z.NEVER;
    }

    return normalized;
  });

const optionalCountrySchema = z
  .string()
  .max(100, "Country must not exceed 100 characters")
  .trim()
  .optional()
  .transform((value, ctx) => {
    const normalizedValue = value?.trim() ?? "";

    if (!normalizedValue) {
      return undefined;
    }

    const normalized = normalizeCountryToAlpha3(normalizedValue);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_COUNTRY_MESSAGE,
      });
      return z.NEVER;
    }

    return normalized;
  });

const currencyCodeSchema = z
  .string()
  .max(10, "Currency must not exceed 10 characters")
  .trim()
  .transform((value, ctx) => {
    const normalized = normalizeCurrencyCode(value);

    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_CURRENCY_MESSAGE,
      });
      return z.NEVER;
    }

    return normalized;
  });

// Supplier validation schema
export const supplierSchema = z.object({
  name: z
    .string()
    .min(2, "Supplier name must be at least 2 characters")
    .max(100, "Supplier name must not exceed 100 characters")
    .trim()
    .refine(
      (val) => /^[α-ωΑ-Ωa-zA-Z0-9\s\-.,&'()]*$/.test(val),
      "Invalid characters in supplier name"
    ),
  taxId: z
    .string()
    .min(6, "Tax ID must be at least 6 characters")
    .max(30, "Tax ID must not exceed 30 characters")
    .transform((val) => val.replace(/[\s./-]/g, "").toUpperCase())
    .refine(
      validateInternationalTaxId,
      "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)"
    ),
  phone: z
    .string()
    .max(30)
    .trim()
    .optional(),
  email: z
    .string()
    .max(255, "Email must not exceed 255 characters")
    .trim()
    .toLowerCase()
    .optional()
    .refine(
      (val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
      "Invalid email format"
    ),
}).transform((data, ctx) => {
  const phone = normalizeOptionalPhoneField(
    data.phone,
    { defaultCountryAlpha2: "GR" },
    ctx,
    ["phone"],
  );

  if (phone === z.NEVER) {
    return z.NEVER;
  }

  return {
    ...data,
    phone,
  };
});

type SupplierInput = z.infer<typeof supplierSchema>;

const USER_THEME_VALUES = ["light", "dark", "system"] as const;
const USER_LANGUAGE_VALUES = ["el", "en"] as const;
const USER_BORDER_RADIUS_VALUES = ["rounded", "sharp"] as const;
const BILL_STATUS_VALUES = ["unpaid", "partially_paid", "paid"] as const;
const CUSTOMER_SALE_PAYMENT_METHOD_VALUES = [
  "cash",
  "card",
  "transfer",
  "other",
] as const;
const BOOKING_PLATFORM_VALUES = [
  "airbnb",
  "booking",
  "vrbo",
  "other",
] as const;
const BOOKING_STATUS_VALUES = [
  "confirmed",
  "pending",
  "completed",
  "cancelled",
] as const;
const INVENTORY_ITEM_STATUS_VALUES = [
  "active",
  "inactive",
  "discontinued",
] as const;
const INVENTORY_SUPPLIER_TYPE_VALUES = [
  "manufacturer",
  "distributor",
  "wholesaler",
  "retailer",
  "service_provider",
  "other",
] as const;
const INVENTORY_SUPPLIER_PAYMENT_METHOD_VALUES = [
  "bank_transfer",
  "cash",
  "check",
  "credit_card",
  "other",
] as const;
const INVENTORY_SUPPLIER_PAYMENT_TERMS_VALUES = [
  "immediate",
  "net_7",
  "net_15",
  "net_30",
  "net_45",
  "net_60",
  "net_90",
  "custom",
] as const;
const INVENTORY_STOCK_MOVEMENT_TYPE_VALUES = [
  "in",
  "out",
  "adjustment",
  "return",
  "damaged",
  "expired",
  "sale",
  "initial",
] as const;
const PLATFORM_CREDENTIAL_PLATFORM_VALUES = [
  "airbnb",
  "booking_com",
  "vrbo",
  "other",
] as const;
const PLATFORM_GMAIL_SYNC_INTERVAL_VALUES = [
  "5min",
  "1hour",
  "3hours",
  "12hours",
  "daily",
] as const;
type PlatformCredentialPlatform =
  | "airbnb"
  | "booking_com"
  | "vrbo"
  | "other";
type PlatformGmailSyncInterval =
  | "5min"
  | "1hour"
  | "3hours"
  | "12hours"
  | "daily";

const userThemeSchema = z.enum(USER_THEME_VALUES, {
  errorMap: () => ({ message: "Invalid theme" }),
});
const userLanguageSchema = z.enum(USER_LANGUAGE_VALUES, {
  errorMap: () => ({ message: "Invalid language" }),
});
const userBorderRadiusSchema = z.enum(USER_BORDER_RADIUS_VALUES, {
  errorMap: () => ({ message: "Invalid border radius" }),
});
const billStatusSchema = z.enum(BILL_STATUS_VALUES, {
  errorMap: () => ({ message: "Invalid status" }),
});
const customerSalePaymentMethodSchema = z.enum(
  CUSTOMER_SALE_PAYMENT_METHOD_VALUES,
  {
    errorMap: () => ({ message: "Invalid payment method" }),
  },
);
const bookingPlatformSchema = z.enum(BOOKING_PLATFORM_VALUES, {
  errorMap: () => ({ message: "Invalid booking platform" }),
});
const bookingStatusSchema = z.enum(BOOKING_STATUS_VALUES, {
  errorMap: () => ({ message: "Invalid booking status" }),
});
const inventoryItemStatusSchema = z.enum(INVENTORY_ITEM_STATUS_VALUES, {
  errorMap: () => ({ message: "Invalid item status" }),
});
const inventorySupplierTypeSchema = z.enum(INVENTORY_SUPPLIER_TYPE_VALUES, {
  errorMap: () => ({ message: "Invalid supplier type" }),
});
const inventorySupplierPaymentMethodSchema = z.enum(
  INVENTORY_SUPPLIER_PAYMENT_METHOD_VALUES,
  {
    errorMap: () => ({ message: "Invalid supplier payment method" }),
  },
);
const inventorySupplierPaymentTermsSchema = z.enum(
  INVENTORY_SUPPLIER_PAYMENT_TERMS_VALUES,
  {
    errorMap: () => ({ message: "Invalid supplier payment terms" }),
  },
);
const inventoryStockMovementTypeSchema = z.enum(
  INVENTORY_STOCK_MOVEMENT_TYPE_VALUES,
  {
    errorMap: () => ({ message: "Invalid stock movement type" }),
  },
);
function isPlatformCredentialPlatform(
  value: string,
): value is PlatformCredentialPlatform {
  return (PLATFORM_CREDENTIAL_PLATFORM_VALUES as readonly string[]).includes(value);
}

function isPlatformGmailSyncInterval(
  value: string,
): value is PlatformGmailSyncInterval {
  return (PLATFORM_GMAIL_SYNC_INTERVAL_VALUES as readonly string[]).includes(value);
}

const platformCredentialPlatformSchema = z
  .string()
  .refine(isPlatformCredentialPlatform, "Invalid platform");

const platformGmailSyncIntervalSchema = z
  .string()
  .refine(isPlatformGmailSyncInterval, "Invalid Gmail sync interval");

// Bill validation schema
export const billSchema = z
  .object({
    // supplierId accepts the canonical string publicId (e.g. "SUP-XXXX") or the
    // legacy numeric id for backwards compatibility with existing bill records.
    supplierId: z.union([z.string().min(1), z.number().min(1)], {
      errorMap: () => ({ message: "Supplier is required" }),
    }),
    date: z
      .string()
      .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
    amount: z
      .number()
      .min(0.01, "Amount must be greater than 0")
      .max(999999.99, "Amount too large"),
    paidAmount: z
      .number()
      .min(0, "Paid amount cannot be negative")
      .max(999999.99, "Paid amount too large"),
    status: billStatusSchema,
  })
  .refine(
    (data) => {
      if (data.status === "partially_paid") {
        return data.paidAmount > 0 && data.paidAmount < data.amount;
      }
      if (data.status === "paid") {
        return data.paidAmount === data.amount;
      }
      if (data.status === "unpaid") {
        return data.paidAmount === 0;
      }
      return true;
    },
    {
      message: "Invalid amount for selected status",
      path: ["paidAmount"],
    }
  );

type BillInput = z.infer<typeof billSchema>;

// Sale validation schema
export const saleSchema = z.object({
  date: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  posAmount: z
    .number()
    .min(0, "POS amount cannot be negative")
    .max(999999.99, "POS amount too large"),
  totalAmount: z
    .number()
    .min(0, "Total amount cannot be negative")
    .max(999999.99, "Total amount too large"),
  registerAmount: z
    .number()
    .min(0, "Register amount cannot be negative")
    .max(999999.99, "Register amount too large"),
});

type SaleInput = z.infer<typeof saleSchema>;

// Customer validation schema
export const customerSchema = z.object({
  customer_type: z.enum(["individual", "business"], {
    errorMap: () => ({ message: "Invalid customer type" }),
  }),
  full_name: z
    .string()
    .min(2, "Customer name must be at least 2 characters")
    .max(200, "Customer name must not exceed 200 characters")
    .trim(),
  company_name: z
    .string()
    .max(200, "Company name must not exceed 200 characters")
    .trim()
    .optional(),
  tax_id: z
    .string()
    .max(30, "Tax ID must not exceed 30 characters")
    .optional()
    .refine(
      (val) => !val || validateInternationalTaxId(val),
      "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)"
    ),
  tax_office: z
    .string()
    .max(100, "Tax office must not exceed 100 characters")
    .trim()
    .optional(),
  email: z
    .string()
    .max(255, "Email must not exceed 255 characters")
    .trim()
    .toLowerCase()
    .optional()
    .refine(
      (val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
      "Invalid email format"
    ),
  phone: z
    .string()
    .max(30, "Phone number must not exceed 30 characters")
    .trim()
    .optional(),
  address: z
    .string()
    .max(255, "Address must not exceed 255 characters")
    .trim()
    .optional(),
  city: z
    .string()
    .max(100, "City must not exceed 100 characters")
    .trim()
    .optional(),
  postal_code: z
    .string()
    .max(20, "Postal code must not exceed 20 characters")
    .trim()
    .optional(),
  country: requiredCountrySchema,
  preferred_contact_method: z.enum(["email", "phone", "sms"], {
    errorMap: () => ({ message: "Invalid contact method" }),
  }),
  marketing_consent: z.boolean(),
  notes: z
    .string()
    .max(2000, "Notes must not exceed 2000 characters")
    .trim()
    .optional(),
}).transform((data, ctx) => {
  const phone = normalizeOptionalPhoneField(
    data.phone,
    { country: data.country },
    ctx,
    ["phone"],
  );

  if (phone === z.NEVER) {
    return z.NEVER;
  }

  return {
    ...data,
    phone,
  };
});

type CustomerInput = z.infer<typeof customerSchema>;

const bookingObjectSchema = z.object({
  property_name: z.string().max(200).trim().optional(),
  platform_booking_id: z.string().max(100).trim().optional(),
  platform: bookingPlatformSchema,
  guest_name: z.string().min(1, "Guest name is required").max(200).trim(),
  guest_email: z
    .string()
    .max(255)
    .trim()
    .optional()
    .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), "Invalid email format"),
  guest_phone: z.string().max(30).trim().optional(),
  guest_country: optionalCountrySchema,
  guest_tax_id: z.string().max(30).trim().optional(),
  check_in_date: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  check_out_date: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  num_nights: z.number().int().min(1).max(3650),
  num_guests: z.number().int().min(1).max(100),
  total_price: z.number().min(0).max(99999999.99),
  currency: currencyCodeSchema,
  environment_tax: z.number().min(0).max(99999999.99),
  guest_service_fee: z.number().min(0).max(99999999.99).optional(),
  host_service_fee: z.number().min(0).max(99999999.99).optional(),
  gross_revenue: z.number().min(0).max(99999999.99).optional(),
  net_amount: z.number().min(0).max(99999999.99).optional(),
});

function withBookingNormalization<T extends z.ZodTypeAny>(schema: T) {
  return schema
    .refine((data) => data.check_out_date >= data.check_in_date, {
      message: "Check-out date must be after check-in date",
      path: ["check_out_date"],
    })
    .transform((data, ctx) => {
      const guestPhone = normalizeOptionalPhoneField(
        data.guest_phone,
        { country: data.guest_country },
        ctx,
        ["guest_phone"],
      );

      if (guestPhone === z.NEVER) {
        return z.NEVER;
      }

      return {
        ...data,
        guest_phone: guestPhone,
      };
    });
}

export const bookingSchema = withBookingNormalization(bookingObjectSchema);

type BookingInput = z.infer<typeof bookingSchema>;

export const bookingPersistenceSchema = withBookingNormalization(
  bookingObjectSchema.extend({
  platform_confirmation_code: z.string().max(100).trim().optional(),
  booking_status: bookingStatusSchema.optional(),
  booking_date: z
    .string()
    .optional()
    .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  synced_at: z
    .number()
    .int("Invalid sync timestamp")
    .min(0, "Invalid sync timestamp")
    .optional(),
  }),
);

type BookingPersistenceInput = z.infer<typeof bookingPersistenceSchema>;

export const inventoryCategorySchema = z.object({
  name: z
    .string()
    .min(1, "Category name is required")
    .max(100, "Category name must not exceed 100 characters")
    .trim(),
  description: z
    .string()
    .max(500, "Description must not exceed 500 characters")
    .trim()
    .optional(),
  parentId: z.string().min(1, "Parent category is invalid").optional(),
  sortOrder: z
    .number()
    .int("Sort order must be a whole number")
    .min(0, "Sort order cannot be negative")
    .max(999999, "Sort order is too large")
    .optional(),
});

type InventoryCategoryInput = z.infer<typeof inventoryCategorySchema>;

type InventoryItemSupplierInput = {
  supplierId: string;
  supplierSku?: string;
  costPrice?: number;
  leadTimeDays?: number;
  minimumOrderQty?: number;
  isPreferred?: boolean;
};

const inventoryItemSupplierSchema = z.object({
  supplierId: z.string().min(1),
  supplierSku: z.string().max(100).trim().optional(),
  costPrice: z.number().min(0).max(99999999.99).optional(),
  leadTimeDays: z.number().int().min(0).max(3650).optional(),
  minimumOrderQty: z.number().int().min(1).max(999999).optional(),
  isPreferred: z.boolean().optional(),
});

export const inventoryItemSchema = z.object({
  sku: z.string().min(1, "SKU is required").max(100).trim(),
  barcode: z.string().max(100).trim().optional(),
  name: z.string().min(1, "Item name is required").max(255).trim(),
  description: z.string().max(2000).trim().optional(),
  categoryId: z.string().min(1).optional(),
  unit: z.string().min(1).max(20).trim(),
  status: inventoryItemStatusSchema,
  location: z.string().max(255).trim().optional(),
  weightKg: z.number().min(0).max(100000).optional(),
  notes: z.string().max(2000).trim().optional(),
  costPrice: z.number().min(0).max(99999999.99),
  sellingPrice: z.number().min(0).max(99999999.99).optional(),
  wholesalePrice: z.number().min(0).max(99999999.99).optional(),
  currentStock: z.number().min(0).max(99999999.99),
  minimumStock: z.number().min(0).max(99999999.99),
  reorderPoint: z.number().min(0).max(99999999.99),
  reorderQuantity: z.number().min(1).max(99999999.99),
  trackStock: z.boolean(),
  allowNegativeStock: z.boolean(),
  primarySupplierId: z.string().min(1).optional(),
  suppliers: z.array(inventoryItemSupplierSchema).max(50).optional(),
});

export type InventoryItemInput = z.infer<typeof inventoryItemSchema>;
export type { InventoryItemSupplierInput };

const PURCHASE_ORDER_STATUS_VALUES = [
  "draft",
  "pending",
  "approved",
  "ordered",
  "partial",
  "received",
  "cancelled",
  "closed",
] as const;

const purchaseOrderStatusSchema = z.enum(PURCHASE_ORDER_STATUS_VALUES);

const PURCHASE_ORDER_PAYMENT_STATUS_VALUES = [
  "unpaid",
  "partial",
  "paid",
] as const;

const purchaseOrderPaymentStatusSchema = z.enum(
  PURCHASE_ORDER_PAYMENT_STATUS_VALUES,
);

export const purchaseOrderSchema = z.object({
  supplierId: z.string().min(1, "Supplier is required"),
  status: purchaseOrderStatusSchema.optional(),
  orderDate: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  expectedDate: z
    .string()
    .optional()
    .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  shippingCost: z.number().min(0).max(99999999.99),
  discountAmount: z.number().min(0).max(99999999.99),
  currency: currencyCodeSchema,
  paymentMethod: z.string().max(50).trim().optional(),
  paymentStatus: purchaseOrderPaymentStatusSchema,
  shippingAddress: z.string().max(1000).trim().optional(),
  notes: z.string().max(2000).trim().optional(),
  internalNotes: z.string().max(2000).trim().optional(),
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        description: z.string().max(500).trim().optional(),
        quantityOrdered: z.number().min(0.0001).max(99999999.99),
        unitPrice: z.number().min(0).max(99999999.99),
        discountPercent: z.number().min(0).max(100),
        taxRate: z.number().min(0).max(100),
        notes: z.string().max(500).trim().optional(),
      })
    )
    .min(1, "Please add at least one item"),
});

// Header-only bill variant: the Core /core "Add Bill" dialog routes through
// `upsertPurchaseOrder` to land bills in the canonical purchase order model
// without inventory line items. The flat bill amount travels via the optional
// `subtotal` arg on the mutation and is validated separately so we don't have
// to weaken the strict purchaseOrderSchema used by PurchaseOrderDialog.
export const purchaseOrderHeaderOnlySchema = purchaseOrderSchema.omit({
  items: true,
});

type PurchaseOrderInput = z.infer<typeof purchaseOrderSchema>;

export const purchaseOrderStatusUpdateSchema = z.object({
  id: z.string().min(1, "Order is required"),
  status: purchaseOrderStatusSchema,
});

type PurchaseOrderStatusUpdateInput = z.infer<
  typeof purchaseOrderStatusUpdateSchema
>;

export const purchaseOrderReceiptSchema = z.object({
  receiptNotes: z.string().max(2000).trim().optional(),
  items: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        quantityReceived: z.number().min(0.0001).max(99999999.99),
        notes: z.string().max(500).trim().optional(),
      })
    )
    .min(1, "Please enter quantities to receive"),
});

type PurchaseOrderReceiptInput = z.infer<typeof purchaseOrderReceiptSchema>;

const inventorySupplierContactSchema = z.object({
  name: z.string().min(1).max(100).trim(),
  role: z.string().max(100).trim().optional(),
  email: z
    .string()
    .max(255)
    .trim()
    .toLowerCase()
    .optional()
    .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), "Invalid email format"),
  phone: z.string().max(30).trim().optional(),
  mobile: z.string().max(30).trim().optional(),
  isPrimary: z.boolean().optional(),
  notes: z.string().max(500).trim().optional(),
});

type InventorySupplierContactInput = {
  name: string;
  role?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  isPrimary?: boolean;
  notes?: string;
};

export const inventorySupplierProfileSchema = z.object({
  name: z
    .string()
    .min(2, "Supplier name must be at least 2 characters")
    .max(100, "Supplier name must not exceed 100 characters")
    .trim(),
  legalName: z.string().max(200).trim().optional(),
  taxId: z
    .string()
    .max(30)
    .optional()
    .refine((val) => !val || validateInternationalTaxId(val), "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)"),
  taxOffice: z.string().max(100).trim().optional(),
  supplierType: inventorySupplierTypeSchema,
  notes: z.string().max(2000).trim().optional(),
  rating: z.number().int().min(0).max(5).optional(),
  email: z
    .string()
    .max(255)
    .trim()
    .toLowerCase()
    .optional()
    .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), "Invalid email format"),
  phone: z.string().max(30).trim().optional(),
  mobile: z.string().max(30).trim().optional(),
  website: z.string().max(255).trim().optional(),
  address: z.string().max(255).trim().optional(),
  city: z.string().max(100).trim().optional(),
  postalCode: z.string().max(20).trim().optional(),
  country: optionalCountrySchema,
  paymentTerms: inventorySupplierPaymentTermsSchema,
  paymentMethod: inventorySupplierPaymentMethodSchema,
  creditLimit: z.number().min(0).max(99999999.99).optional(),
  currency: currencyCodeSchema,
  bankName: z.string().max(200).trim().optional(),
  bankIban: z.string().max(50).trim().optional(),
  contacts: z
    .array(inventorySupplierContactSchema)
    .max(50),
}).transform((data, ctx) => {
  const phone = normalizeOptionalPhoneField(
    data.phone,
    { country: data.country },
    ctx,
    ["phone"],
  );
  const mobile = normalizeOptionalPhoneField(
    data.mobile,
    { country: data.country },
    ctx,
    ["mobile"],
  );

  if (phone === z.NEVER || mobile === z.NEVER) {
    return z.NEVER;
  }

  const contacts = data.contacts.map((contact: InventorySupplierContactInput, index) => {
    const contactPhone = normalizeOptionalPhoneField(
      contact.phone,
      { country: data.country },
      ctx,
      ["contacts", index, "phone"],
    );
    const contactMobile = normalizeOptionalPhoneField(
      contact.mobile,
      { country: data.country },
      ctx,
      ["contacts", index, "mobile"],
    );

    if (contactPhone === z.NEVER || contactMobile === z.NEVER) {
      return z.NEVER;
    }

    return {
      ...contact,
      phone: contactPhone,
      mobile: contactMobile,
    };
  });

  if (contacts.some((contact) => contact === z.NEVER)) {
    return z.NEVER;
  }

  return {
    ...data,
    phone,
    mobile,
    contacts: contacts as typeof data.contacts,
  };
});

type InventorySupplierProfileInput = z.infer<typeof inventorySupplierProfileSchema>;

export const customerSaleSchema = z.object({
  customerId: z.string().min(1).nullable(),
  date: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  paymentMethod: customerSalePaymentMethodSchema,
  notes: z.string().max(2000).trim().optional(),
  items: z
    .array(
      z
        .object({
          catalogItemId: z.string().min(1),
          quantity: z.number().min(0.0001).max(99999999.99),
          unitPrice: z.number().min(0.0001).max(99999999.99),
          discountAmount: z.number().min(0).max(99999999.99),
          notes: z.string().max(500).trim().optional(),
        })
        .refine((item) => item.discountAmount <= item.quantity * item.unitPrice, {
          message: "Discount cannot exceed line total",
          path: ["discountAmount"],
        })
    )
    .min(1, "Add at least one product or service"),
});

type CustomerSaleInput = z.infer<typeof customerSaleSchema>;

// Catalog item validation schema
export const catalogItemSchema = z.object({
  customName: z
    .string()
    .min(1, "Display name is required")
    .max(255, "Display name must not exceed 255 characters")
    .trim(),
  defaultPrice: z
    .number()
    .min(0, "Default price cannot be negative")
    .max(999999.99, "Default price too large"),
  vatRate: z
    .number()
    .min(0, "VAT rate cannot be negative")
    .max(100, "VAT rate cannot exceed 100%"),
  unitLabel: z
    .string()
    .min(1, "Unit label is required")
    .max(50, "Unit label must not exceed 50 characters")
    .trim(),
  notes: z
    .string()
    .max(2000, "Notes must not exceed 2000 characters")
    .trim()
    .optional(),
});

type CatalogItemInput = z.infer<typeof catalogItemSchema>;

export const catalogManualTemplateSchema = z.object({
  categoryCode: z
    .string()
    .min(1, "Category code is required")
    .max(50, "Category code must not exceed 50 characters")
    .trim(),
  categoryLabel: z
    .string()
    .min(1, "Category label is required")
    .max(255, "Category label must not exceed 255 characters")
    .trim(),
  templateName: z
    .string()
    .min(1, "Template name is required")
    .max(255, "Template name must not exceed 255 characters")
    .trim(),
  description: z
    .string()
    .max(1000, "Template description must not exceed 1000 characters")
    .trim()
    .optional(),
});

type CatalogManualTemplateInput = z.infer<typeof catalogManualTemplateSchema>;

// Supplier edit validation schema (partial)
export const supplierEditSchema = z.object({
  phone: z
    .string()
    .max(30)
    .trim()
    .optional(),
  email: z
    .string()
    .max(255, "Email must not exceed 255 characters")
    .trim()
    .toLowerCase()
    .optional()
    .refine(
      (val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
      "Invalid email format"
    ),
}).transform((data, ctx) => {
  const phone = normalizeOptionalPhoneField(
    data.phone,
    { defaultCountryAlpha2: "GR" },
    ctx,
    ["phone"],
  );

  if (phone === z.NEVER) {
    return z.NEVER;
  }

  return {
    ...data,
    phone,
  };
});

type SupplierEditInput = z.infer<typeof supplierEditSchema>;

// Core (legacy) supplier schema — relaxed taxId (optional) for core surface
export const coreSupplierSchema = z.object({
  name: z
    .string()
    .min(2, "Supplier name must be at least 2 characters")
    .max(100, "Supplier name must not exceed 100 characters")
    .trim()
    .refine(
      (val) => /^[α-ωΑ-Ωa-zA-Z0-9\s\-.,&'()]*$/.test(val),
      "Invalid characters in supplier name",
    ),
  taxId: z
    .string()
    .max(30, "Tax ID must not exceed 30 characters")
    .trim()
    .optional()
    .refine(
      (val) => !val || validateInternationalTaxId(val),
      "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)",
    ),
  phone: z.string().max(30).trim().optional(),
  email: z
    .string()
    .max(255, "Email must not exceed 255 characters")
    .trim()
    .toLowerCase()
    .optional()
    .refine(
      (val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
      "Invalid email format",
    ),
});

type CoreSupplierInput = z.infer<typeof coreSupplierSchema>;

// Core (legacy) bill schema — no supplierId (handled separately as Convex ID)
export const coreBillSchema = z
  .object({
    date: z
      .string()
      .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
    amount: z
      .number()
      .min(0.01, "Amount must be greater than 0")
      .max(999999.99, "Amount too large"),
    paidAmount: z
      .number()
      .min(0, "Paid amount cannot be negative")
      .max(999999.99, "Paid amount too large"),
    status: billStatusSchema,
  })
  .refine(
    (data) => {
      if (data.status === "partially_paid") {
        return data.paidAmount > 0 && data.paidAmount < data.amount;
      }
      if (data.status === "paid") {
        return data.paidAmount === data.amount;
      }
      if (data.status === "unpaid") {
        return data.paidAmount === 0;
      }
      return true;
    },
    {
      message: "Invalid amount for selected status",
      path: ["paidAmount"],
    },
  );

type CoreBillInput = z.infer<typeof coreBillSchema>;

// Error message translations to Greek
const ERROR_TRANSLATIONS: Record<string, string> = {
  "Supplier name must be at least 2 characters":
    "Το όνομα προμηθευτή πρέπει να είναι τουλάχιστον 2 χαρακτήρες",
  "Supplier name must not exceed 100 characters":
    "Το όνομα προμηθευτή δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Email must not exceed 255 characters":
    "Το email δεν πρέπει να υπερβαίνει τους 255 χαρακτήρες",
  "Invalid characters in supplier name":
    "Μη έγκυροι χαρακτήρες στο όνομα προμηθευτή",
  "Tax ID must be at least 6 characters":
    "Ο αριθμός ΑΦΜ πρέπει να είναι τουλάχιστον 6 χαρακτήρες",
  "Tax ID must not exceed 30 characters":
    "Ο αριθμός ΑΦΜ δεν πρέπει να υπερβαίνει τους 30 χαρακτήρες",
  "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)":
    "Μη έγκυρη μορφή ΑΦΜ. Υποστηρίζει διεθνή μορφές (Ελλάδα, ΕΕ, ΗΠΑ, Αυστραλία, κ.λπ.)",
  "Phone number must be exactly 10 digits":
    "Ο αριθμός τηλεφώνου πρέπει να είναι ακριβώς 10 ψηφία",
  "Invalid phone number": "Μη έγκυρος αριθμός τηλεφώνου",
  "Invalid email format": "Μη έγκυρη μορφή email",
  "Supplier is required": "Ο προμηθευτής είναι υποχρεωτικός",
  "Invalid date format": "Μη έγκυρη μορφή ημερομηνίας",
  "Amount must be greater than 0": "Το ποσό πρέπει να είναι μεγαλύτερο από 0",
  "Amount too large": "Το ποσό είναι πολύ μεγάλο",
  "Paid amount cannot be negative":
    "Το πληρωμένο ποσό δεν μπορεί να είναι αρνητικό",
  "Paid amount too large": "Το πληρωμένο ποσό είναι πολύ μεγάλο",
  "Invalid status": "Μη έγκυρη κατάσταση",
  "Invalid amount for selected status":
    "Μη έγκυρο ποσό για την επιλεγμένη κατάσταση",
  "Sale date is required": "Η ημερομηνία πώλησης είναι υποχρεωτική",
  "POS amount is required": "Το ποσό POS είναι υποχρεωτικό",
  "Total amount is required": "Το συνολικό ποσό είναι υποχρεωτικό",
  "Register amount is required": "Το ποσό ταμείου είναι υποχρεωτικό",
  "POS amount must be greater than or equal to 0":
    "Το ποσό POS πρέπει να είναι μεγαλύτερο ή ίσο με 0",
  "Total amount must be greater than or equal to 0":
    "Το συνολικό ποσό πρέπει να είναι μεγαλύτερο ή ίσο με 0",
  "Register amount must be greater than or equal to 0":
    "Το ποσό ταμείου πρέπει να είναι μεγαλύτερο ή ίσο με 0",
  "POS amount too large": "Το ποσό POS είναι πολύ μεγάλο",
  "Total amount too large": "Το συνολικό ποσό είναι πολύ μεγάλο",
  "Register amount too large": "Το ποσό ταμείου είναι πολύ μεγάλο",
  "Customer name must be at least 2 characters":
    "Το όνομα πελάτη πρέπει να είναι τουλάχιστον 2 χαρακτήρες",
  "Customer name must not exceed 200 characters":
    "Το όνομα πελάτη δεν πρέπει να υπερβαίνει τους 200 χαρακτήρες",
  "Phone number must not exceed 30 characters":
    "Ο αριθμός τηλεφώνου δεν πρέπει να υπερβαίνει τους 30 χαρακτήρες",
  "Country is required": "Η χώρα είναι υποχρεωτική",
  "Country must not exceed 100 characters":
    "Η χώρα δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Please select a valid country": "Παρακαλώ επιλέξτε έγκυρη χώρα",
  "Display name is required": "Το όνομα εμφάνισης είναι υποχρεωτικό",
  "Display name must not exceed 255 characters":
    "Το όνομα εμφάνισης δεν πρέπει να υπερβαίνει τους 255 χαρακτήρες",
  "Item code must not exceed 100 characters":
    "Ο κωδικός είδους δεν πρέπει να υπερβαίνει τους 100 χαρακτήρες",
  "Unit label is required": "Η μονάδα μέτρησης είναι υποχρεωτική",
  "Unit label must not exceed 50 characters":
    "Η μονάδα μέτρησης δεν πρέπει να υπερβαίνει τους 50 χαρακτήρες",
  "Notes must not exceed 2000 characters":
    "Οι σημειώσεις δεν πρέπει να υπερβαίνουν τους 2000 χαρακτήρες",
  "Default price cannot be negative":
    "Η προεπιλεγμένη τιμή δεν μπορεί να είναι αρνητική",
  "Default price too large": "Η προεπιλεγμένη τιμή είναι πολύ μεγάλη",
  "VAT rate cannot be negative": "Ο συντελεστής ΦΠΑ δεν μπορεί να είναι αρνητικός",
  "VAT rate cannot exceed 100%": "Ο συντελεστής ΦΠΑ δεν μπορεί να υπερβαίνει το 100%",
  "Validation failed": "Η επικύρωση απέτυχε",
};

/**
 * Resolve a zod message to the user's language. The local table above wins for
 * historical entries; anything it doesn't cover falls through to the shared
 * `t()` table (which returns the key unchanged when there is no entry).
 */
const translateValidationMessage = (message: string): string =>
  ERROR_TRANSLATIONS[message] ?? t(message);

// Validation helper function
// Infer from the concrete schema type (not through z.ZodType<T, …>, which
// degrades inference to a partial shape for schemas wrapped in .refine()).
export const validateInput = <S extends z.ZodTypeAny>(
  schema: S,
  data: unknown
): { success: boolean; data?: z.infer<S>; error?: string } => {
  try {
    const result = schema.parse(data);
    return { success: true, data: result };
  } catch (error) {
    if (error instanceof z.ZodError) {
      const firstError = error.errors[0];
      const errorMessage = firstError.message;
      // Translate error message to Greek if available
      const translatedError = translateValidationMessage(errorMessage);
      return { success: false, error: translatedError };
    }
    return {
      success: false,
      error: translateValidationMessage("Validation failed"),
    };
  }
};

export function validatePlatformCredentialInput(
  data: unknown,
): { success: boolean; data?: PlatformCredentialInput; error?: string } {
  try {
    const result = platformCredentialSchema.parse(data);
    return { success: true, data: result as PlatformCredentialInput };
  } catch (error) {
    if (error instanceof z.ZodError) {
      const firstError = error.errors[0];
      const errorMessage = firstError.message;
      return {
        success: false,
        error: translateValidationMessage(errorMessage),
      };
    }
    return {
      success: false,
      error: translateValidationMessage("Validation failed"),
    };
  }
}

export function validatePlatformGmailSyncInterval(
  data: unknown,
): {
  success: boolean;
  data?: PlatformGmailSyncInterval;
  error?: string;
} {
  try {
    const result = platformGmailSyncIntervalSchema.parse(data);
    return { success: true, data: result };
  } catch (error) {
    if (error instanceof z.ZodError) {
      const firstError = error.errors[0];
      const errorMessage = firstError.message;
      return {
        success: false,
        error: translateValidationMessage(errorMessage),
      };
    }
    return {
      success: false,
      error: translateValidationMessage("Validation failed"),
    };
  }
}

// Extract the first validation error message from a react-hook-form FieldErrors tree.
// Used by dialogs that bind useForm({ resolver: zodResolver }) to surface a single toast
// on submit. Works with arbitrarily nested arrays/objects.
type RhfErrorNode = { message?: string } | Record<string, unknown> | undefined;

export const getFirstErrorMessage = (errors: unknown): string | undefined => {
  if (!errors || typeof errors !== "object") return undefined;
  const node = errors as RhfErrorNode;
  if (node && typeof node === "object" && "message" in node) {
    const message = (node as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) {
      return translateValidationMessage(message);
    }
  }
  for (const value of Object.values(node as Record<string, unknown>)) {
    const nested = getFirstErrorMessage(value);
    if (nested) return nested;
  }
  return undefined;
};

// ────────────────────────────────────────────────────────────────────
// Additional schemas added for Phase 1 hardening — all new dialog /
// in-page-edit surfaces that previously had no Zod coverage.
// Schemas are shaped for `useForm` + `zodResolver`: dialogs keep string
// form state (because inputs are strings) and these schemas preprocess
// strings to numbers, so the validated onSubmit payload is typed.
// ────────────────────────────────────────────────────────────────────

const requiredMoneyString = (options?: { min?: number; max?: number }) =>
  z.preprocess(
    (value) => {
      if (typeof value === "number") return value;
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed) return undefined;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : trimmed;
      }
      return value;
    },
    z
      .number({ invalid_type_error: "Amount is required" })
      .min(options?.min ?? 0, "Amount cannot be negative")
      .max(options?.max ?? 99999999.99, "Amount too large"),
  );

const optionalMoneyString = (options?: { min?: number; max?: number }) =>
  z.preprocess(
    (value) => {
      if (value == null) return undefined;
      if (typeof value === "number") return value;
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed) return undefined;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : trimmed;
      }
      return value;
    },
    z
      .number()
      .min(options?.min ?? 0, "Amount cannot be negative")
      .max(options?.max ?? 99999999.99, "Amount too large")
      .optional(),
  );

// Register Closure — opening/closing cash + per-method sales.
// Shape is form-layer: money fields accept string input and coerce.

// Drawer variance at or above this forces an explanatory note (industry
// convention: a discrepancy over ~1 unit demands a re-count or a reason).
export const CASH_VARIANCE_NOTE_THRESHOLD = 1;

export const registerClosureSchema = z
  .object({
    date: z
      .string()
      .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
    locationId: z.string().min(1, "Location is required"),
    openingCash: optionalMoneyString(),
    cashSales: requiredMoneyString(),
    cardSales: requiredMoneyString(),
    totalSales: requiredMoneyString(),
    closingCash: requiredMoneyString(),
    notes: z.string().max(2000).trim().optional(),
  })
  .refine(
    (data) =>
      Math.abs(
        Math.round((data.cashSales + data.cardSales - data.totalSales) * 100) /
          100,
      ) < 0.01,
    {
      message: "Total sales must equal cash sales plus card sales",
      path: ["totalSales"],
    },
  )
  .refine(
    (data) => {
      const variance =
        Math.round(
          (data.closingCash - ((data.openingCash ?? 0) + data.cashSales)) * 100,
        ) / 100;
      if (Math.abs(variance) < CASH_VARIANCE_NOTE_THRESHOLD) return true;
      return Boolean(data.notes && data.notes.trim().length > 0);
    },
    {
      message: "Add a note explaining the cash drawer difference",
      path: ["notes"],
    },
  );

export type RegisterClosureInput = z.infer<typeof registerClosureSchema>;

// Stock Adjustment
export const stockAdjustmentSchema = z.object({
  adjustmentType: z.enum(["add", "remove", "set"]),
  quantity: z.preprocess(
    (value) => {
      if (typeof value === "number") return value;
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed) return undefined;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : trimmed;
      }
      return value;
    },
    z
      .number({ invalid_type_error: "Please enter a valid quantity" })
      .positive("Please enter a valid quantity")
      .max(99999999.99, "Quantity too large"),
  ),
  movementType: z.enum([
    "in",
    "out",
    "adjustment",
    "return",
    "damaged",
    "expired",
  ]),
  batchNumber: z.string().max(100).trim().optional(),
  notes: z.string().max(2000).trim().optional(),
});

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;

// Stock Movement (backend mutation surface — broader movement types than dialog)
export const stockMovementSchema = z.object({
  itemId: z.string().min(1, "Item is required"),
  movementType: inventoryStockMovementTypeSchema,
  quantity: z
    .number({ invalid_type_error: "Please enter a valid quantity" })
    .finite("Please enter a valid quantity")
    .min(-99999999.99, "Quantity too small")
    .max(99999999.99, "Quantity too large"),
  unitCost: z.number().min(0, "Unit cost cannot be negative").max(99999999.99).optional(),
  referenceType: z.string().max(100).trim().optional(),
  referenceId: z.string().trim().min(1).optional(),
  batchNumber: z.string().max(100).trim().optional(),
  expiryDate: z
    .string()
    .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format")
    .optional(),
  notes: z.string().max(2000).trim().optional(),
});

type StockMovementInput = z.infer<typeof stockMovementSchema>;

// Product Component (recipe line: inventory item consumed by a product)
export const productComponentSchema = z.object({
  productId: z.string().min(1, "Product is required"),
  inventoryItemId: z.string().min(1, "Inventory item is required"),
  quantityRequired: z
    .number({ invalid_type_error: "Please enter a valid quantity" })
    .positive("Quantity must be greater than 0")
    .max(99999999.99, "Quantity too large"),
  unitCost: z
    .number()
    .min(0, "Unit cost cannot be negative")
    .max(99999999.99, "Unit cost too large")
    .optional(),
  wastePercent: z
    .number()
    .min(0, "Waste % cannot be negative")
    .max(100, "Waste % cannot exceed 100")
    .optional(),
  notes: z.string().max(2000).trim().optional(),
});

type ProductComponentInput = z.infer<typeof productComponentSchema>;

// Organization Create (GEMI-backed or manual)
export const organizationCreateSchema = z.object({
  companyName: z
    .string()
    .min(2, "Company name must be at least 2 characters")
    .max(200, "Company name must not exceed 200 characters")
    .trim(),
  taxId: z
    .string()
    .min(6, "Tax ID must be at least 6 characters")
    .max(30, "Tax ID must not exceed 30 characters")
    .transform((val) => val.replace(/[\s./-]/g, "").toUpperCase())
    .refine(
      validateInternationalTaxId,
      "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)",
    ),
  gemiNumber: z.string().max(50).trim().optional(),
  gemiOffice: z.string().max(200).trim().optional(),
  businessProfession: z.string().max(200).trim().optional(),
  street: z.string().max(200).trim().optional(),
  streetNumber: z.string().max(20).trim().optional(),
  city: z.string().max(100).trim().optional(),
  postalCode: z.string().max(20).trim().optional(),
  region: z.string().max(100).trim().optional(),
});

export type OrganizationCreateInput = z.infer<typeof organizationCreateSchema>;

// Organization metadata edit (in-page edit in Organization Settings)
export const organizationMetadataSchema = z.object({
  companyName: z
    .string()
    .min(2, "Company name must be at least 2 characters")
    .max(200, "Company name must not exceed 200 characters")
    .trim(),
  taxId: z
    .string()
    .max(30, "Tax ID must not exceed 30 characters")
    .trim()
    .optional()
    .refine(
      (val) => !val || validateInternationalTaxId(val),
      "Invalid Tax ID format. Supports international formats (Greece, EU, USA, Australia, etc.)",
    ),
  gemiNumber: z.string().max(50).trim().optional(),
  gemiOffice: z.string().max(200).trim().optional(),
  taxOffice: z.string().max(200).trim().optional(),
  businessProfession: z.string().max(200).trim().optional(),
  street: z.string().max(200).trim().optional(),
  streetNumber: z.string().max(20).trim().optional(),
  city: z.string().max(100).trim().optional(),
  postalCode: z.string().max(20).trim().optional(),
  region: z.string().max(100).trim().optional(),
});

type OrganizationMetadataInput = z.infer<
  typeof organizationMetadataSchema
>;

export const userPreferencesPatchSchema = z
  .object({
    theme: userThemeSchema.optional(),
    language: userLanguageSchema.optional(),
    borderRadius: userBorderRadiusSchema.optional(),
    pinnedOperations: z.array(z.enum(OPERATION_MODULE_IDS)).optional(),
  })
  .refine(
    (data) =>
      data.theme !== undefined ||
      data.language !== undefined ||
      data.borderRadius !== undefined ||
      data.pinnedOperations !== undefined,
    {
      message: "At least one preference must be provided",
    },
  );

export type UserPreferencesPatchInput = z.infer<typeof userPreferencesPatchSchema>;

// Organization base-register-amount quick save
export const organizationBaseAmountSchema = z.object({
  baseAmount: requiredMoneyString(),
  currency: currencyCodeSchema,
});

type OrganizationBaseAmountInput = z.infer<
  typeof organizationBaseAmountSchema
>;

// User profile edit (firstName + lastName)
export const userProfileSchema = z.object({
  firstName: z
    .string()
    .min(1, "First name is required")
    .max(100, "First name must not exceed 100 characters")
    .trim(),
  lastName: z
    .string()
    .min(1, "Last name is required")
    .max(100, "Last name must not exceed 100 characters")
    .trim(),
});

type UserProfileInput = z.infer<typeof userProfileSchema>;

// User password change (in-page edit on User Settings)
// Password strength is enforced by PasswordStrengthChecklist + allPasswordRequirementsMet
// helper; the schema mirrors those requirements so direct API callers are gated too.
const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{10,}$/;

export const userPasswordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, "All password fields are required"),
    newPassword: z
      .string()
      .min(10, "Password must be at least 10 characters")
      .max(256, "Password too long")
      .regex(
        STRONG_PASSWORD_REGEX,
        "Password must be at least 10 characters and contain uppercase, lowercase, number, and special character.",
      ),
    newPasswordConfirm: z.string(),
  })
  .refine((data) => data.newPassword === data.newPasswordConfirm, {
    message: "New passwords do not match.",
    path: ["newPasswordConfirm"],
  });

type UserPasswordChangeInput = z.infer<typeof userPasswordChangeSchema>;

// MFA — Better-Auth password gate (used by enable/disable/regenerate flows)
export const mfaPasswordSchema = z.object({
  password: z.string().min(1, "Password required").max(256, "Password too long"),
});

type MfaPasswordInput = z.infer<typeof mfaPasswordSchema>;

// MFA — TOTP 6-digit verification code
export const mfaVerifyCodeSchema = z.object({
  code: z
    .string()
    .regex(/^\d{6}$/, "Enter a 6-digit code from your authenticator app"),
});

type MfaVerifyCodeInput = z.infer<typeof mfaVerifyCodeSchema>;

export interface PlatformCredentialInput {
  platform: PlatformCredentialPlatform;
  credential_name: string;
  api_key?: string;
  api_secret?: string;
  api_endpoint?: string;
  property_id?: string;
  hotel_id?: string;
  ical_url?: string;
  sync_enabled?: boolean;
  sync_frequency_hours?: number;
  sync_lookback_days?: number;
  sync_lookahead_days?: number;
}

const platformCredentialBaseSchema = z.object({
  platform: platformCredentialPlatformSchema,
  credential_name: z
    .string()
    .min(1, "Integration name is required")
    .max(200, "Integration name must not exceed 200 characters")
    .trim(),
  api_key: z.string().max(500, "API key is too long").trim().optional(),
  api_secret: z.string().max(500, "API secret is too long").trim().optional(),
  api_endpoint: z
    .string()
    .max(2000, "API endpoint must not exceed 2000 characters")
    .trim()
    .url("Invalid API endpoint URL")
    .optional(),
  property_id: z
    .string()
    .max(100, "Property ID must not exceed 100 characters")
    .trim()
    .optional(),
  hotel_id: z
    .string()
    .max(100, "Hotel or property ID must not exceed 100 characters")
    .trim()
    .optional(),
  ical_url: z
    .string()
    .max(2000, "iCal URL must not exceed 2000 characters")
    .trim()
    .url("Invalid iCal feed URL")
    .optional(),
  sync_enabled: z.boolean().optional(),
  sync_frequency_hours: z
    .number()
    .int("Sync frequency must be a whole number")
    .min(1, "Sync frequency must be at least 1 hour")
    .max(168, "Sync frequency must not exceed 168 hours")
    .optional(),
  sync_lookback_days: z
    .number()
    .int("Sync lookback must be a whole number")
    .min(0, "Sync lookback cannot be negative")
    .max(3650, "Sync lookback is too large")
    .optional(),
  sync_lookahead_days: z
    .number()
    .int("Sync lookahead must be a whole number")
    .min(0, "Sync lookahead cannot be negative")
    .max(3650, "Sync lookahead is too large")
    .optional(),
});

export const platformCredentialSchema = platformCredentialBaseSchema.superRefine(
  (data, ctx) => {
    if (data.platform === "booking_com" && !data.ical_url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ical_url"],
        message: "iCal feed URL is required for Booking.com integrations",
      });
    }
  },
);

// ────────────────────────────────────────────────────────────────────
// Vehicles operation — schemas for vehicles, repair orders,
// service appointments, sales listings, and rental agreements.
// ────────────────────────────────────────────────────────────────────

export const VEHICLE_OWNERSHIP_VALUES = [
  "customer",
  "dealer_stock",
  "rental_fleet",
] as const;
export const VEHICLE_FUEL_TYPE_VALUES = [
  "petrol",
  "diesel",
  "hybrid",
  "electric",
  "lpg",
  "cng",
  "other",
] as const;
export const VEHICLE_TRANSMISSION_VALUES = [
  "manual",
  "automatic",
  "cvt",
  "dct",
  "other",
] as const;
export const REPAIR_ORDER_STATUS_VALUES = [
  "draft",
  "estimate",
  "approved",
  "in_progress",
  "awaiting_parts",
  "completed",
  "invoiced",
  "cancelled",
] as const;
const REPAIR_ORDER_ITEM_LINE_TYPE_VALUES = [
  "labor",
  "part",
  "misc",
] as const;
export const SERVICE_APPOINTMENT_STATUS_VALUES = [
  "scheduled",
  "confirmed",
  "in_progress",
  "completed",
  "no_show",
  "cancelled",
] as const;
export const SERVICE_APPOINTMENT_TYPE_VALUES = [
  "service",
  "diagnosis",
  "mot",
  "tire_swap",
  "bodywork",
  "other",
] as const;
export const VEHICLE_SALES_LISTING_STATUS_VALUES = [
  "draft",
  "available",
  "reserved",
  "sold",
  "withdrawn",
] as const;
export const VEHICLE_ACQUISITION_SOURCE_VALUES = [
  "trade_in",
  "auction",
  "private",
  "dealer",
  "other",
] as const;
export const RENTAL_AGREEMENT_STATUS_VALUES = [
  "reserved",
  "active",
  "completed",
  "cancelled",
  "overdue",
] as const;
export const RENTAL_PAYMENT_STATUS_VALUES = [
  "unpaid",
  "deposit_paid",
  "paid",
  "refunded",
] as const;

const CURRENT_YEAR = new Date().getUTCFullYear();
const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

const vehicleVinSchema = z
  .string()
  .max(17, "VIN must be 17 characters")
  .trim()
  .toUpperCase()
  .optional()
  .refine(
    (value) => !value || VIN_PATTERN.test(value),
    "VIN must be 17 characters (no I, O, or Q)",
  );

const vehicleLicensePlateSchema = z
  .string()
  .max(15, "License plate must not exceed 15 characters")
  .trim()
  .toUpperCase()
  .optional();

export const vehicleSchema = z
  .object({
    ownership: z.enum(VEHICLE_OWNERSHIP_VALUES, {
      errorMap: () => ({ message: "Invalid ownership type" }),
    }),
    customerId: z.string().min(1).optional().nullable(),
    vin: vehicleVinSchema,
    licensePlate: vehicleLicensePlateSchema,
    make: z.string().min(1, "Make is required").max(100).trim(),
    model: z.string().min(1, "Model is required").max(100).trim(),
    year: z
      .number()
      .int("Year must be a whole number")
      .min(1900, "Year must be 1900 or later")
      .max(CURRENT_YEAR + 2, "Year is too far in the future")
      .optional(),
    trim: z.string().max(100).trim().optional(),
    bodyType: z.string().max(60).trim().optional(),
    fuelType: z
      .enum(VEHICLE_FUEL_TYPE_VALUES, {
        errorMap: () => ({ message: "Invalid fuel type" }),
      })
      .optional(),
    transmission: z
      .enum(VEHICLE_TRANSMISSION_VALUES, {
        errorMap: () => ({ message: "Invalid transmission" }),
      })
      .optional(),
    color: z.string().max(60).trim().optional(),
    engineSizeCc: z
      .number()
      .min(0, "Engine size cannot be negative")
      .max(20000, "Engine size is too large")
      .optional(),
    enginePowerKw: z
      .number()
      .min(0, "Engine power cannot be negative")
      .max(2000, "Engine power is too large")
      .optional(),
    driveType: z.string().max(40).trim().optional(),
    mileage: z
      .number()
      .min(0, "Mileage cannot be negative")
      .max(99999999, "Mileage is too large")
      .optional(),
    firstRegistrationDate: z
      .string()
      .optional()
      .refine(
        (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
        "Invalid date format",
      ),
    nextServiceDueDate: z
      .string()
      .optional()
      .refine(
        (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
        "Invalid date format",
      ),
    nextServiceDueMileage: z
      .number()
      .min(0, "Mileage cannot be negative")
      .max(99999999, "Mileage is too large")
      .optional(),
    motDueDate: z
      .string()
      .optional()
      .refine(
        (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
        "Invalid date format",
      ),
    insuranceExpiryDate: z
      .string()
      .optional()
      .refine(
        (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
        "Invalid date format",
      ),
    notes: z.string().max(2000).trim().optional(),
  })
  .refine(
    (data) => data.ownership !== "customer" || Boolean(data.customerId),
    {
      message: "Customer is required for customer-owned vehicles",
      path: ["customerId"],
    },
  );

type VehicleInput = z.infer<typeof vehicleSchema>;

const repairOrderItemSchema = z
  .object({
    lineType: z.enum(REPAIR_ORDER_ITEM_LINE_TYPE_VALUES),
    productServiceId: z.string().min(1).optional(),
    inventoryItemId: z.string().min(1).optional(),
    description: z.string().max(500).trim().optional(),
    quantity: z
      .number({ invalid_type_error: "Quantity is required" })
      .min(0.0001, "Quantity must be greater than 0")
      .max(99999999.99, "Quantity is too large"),
    unitPrice: z
      .number({ invalid_type_error: "Unit price is required" })
      .min(0, "Unit price cannot be negative")
      .max(99999999.99, "Unit price is too large"),
    discountAmount: z
      .number()
      .min(0, "Discount cannot be negative")
      .max(99999999.99, "Discount is too large")
      .optional(),
    vatRate: z
      .number()
      .min(0, "VAT rate cannot be negative")
      .max(100, "VAT rate cannot exceed 100%")
      .optional(),
    notes: z.string().max(500).trim().optional(),
  })
  .refine(
    (item) =>
      (item.discountAmount ?? 0) <= item.quantity * item.unitPrice + 0.005,
    { message: "Discount cannot exceed line total", path: ["discountAmount"] },
  )
  .refine(
    (item) =>
      item.lineType !== "labor" ||
      Boolean(item.productServiceId) ||
      Boolean(item.description?.trim()),
    {
      message: "Labor lines need a service or description",
      path: ["productServiceId"],
    },
  )
  .refine(
    (item) =>
      item.lineType !== "part" ||
      Boolean(item.inventoryItemId) ||
      Boolean(item.description?.trim()),
    {
      message: "Part lines need an inventory item or description",
      path: ["inventoryItemId"],
    },
  );

type RepairOrderItemInput = z.infer<typeof repairOrderItemSchema>;

export const repairOrderSchema = z.object({
  vehicleId: z.string().min(1, "Vehicle is required"),
  customerId: z.string().min(1).optional().nullable(),
  status: z.enum(REPAIR_ORDER_STATUS_VALUES, {
    errorMap: () => ({ message: "Invalid status" }),
  }),
  openedAt: z
    .string()
    .optional()
    .refine(
      (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
      "Invalid date format",
    ),
  mileageAtService: z
    .number()
    .min(0, "Mileage cannot be negative")
    .max(99999999, "Mileage is too large")
    .optional(),
  complaint: z.string().max(2000).trim().optional(),
  diagnosis: z.string().max(2000).trim().optional(),
  recommendation: z.string().max(2000).trim().optional(),
  technicianName: z.string().max(200).trim().optional(),
  discountAmount: z
    .number()
    .min(0, "Discount cannot be negative")
    .max(99999999.99, "Discount is too large")
    .optional(),
  notes: z.string().max(2000).trim().optional(),
  items: z.array(repairOrderItemSchema).max(200).optional(),
});

type RepairOrderInput = z.infer<typeof repairOrderSchema>;

export const serviceAppointmentSchema = z
  .object({
    vehicleId: z.string().min(1).optional().nullable(),
    customerId: z.string().min(1).optional().nullable(),
    customerName: z.string().max(200).trim().optional(),
    customerPhone: z.string().max(64).trim().optional(),
    customerEmail: z.string().email().max(320).trim().optional().or(z.literal("")),
    personnelId: z.string().min(1).optional().nullable(),
    serviceId: z.string().min(1).optional().nullable(),
    durationMinutes: z.number().int().min(5).max(1440).optional(),
    totalPrice: z.number().min(0).max(99999999.99).optional(),
    scheduledStart: z
      .string()
      .min(1, "Start time is required")
      .refine(
        (val) => !Number.isNaN(new Date(val).getTime()),
        "Invalid date/time",
      ),
    scheduledEnd: z
      .string()
      .optional()
      .refine(
        (val) => !val || !Number.isNaN(new Date(val).getTime()),
        "Invalid date/time",
      ),
    bayLabel: z.string().max(60).trim().optional(),
    assignedTechnicianName: z.string().max(200).trim().optional(),
    status: z.enum(SERVICE_APPOINTMENT_STATUS_VALUES, {
      errorMap: () => ({ message: "Invalid status" }),
    }),
    appointmentType: z.enum(SERVICE_APPOINTMENT_TYPE_VALUES, {
      errorMap: () => ({ message: "Invalid appointment type" }),
    }),
    notes: z.string().max(2000).trim().optional(),
  })
  .refine(
    (data) =>
      !data.scheduledEnd ||
      new Date(data.scheduledEnd).getTime() >=
        new Date(data.scheduledStart).getTime(),
    {
      message: "End time must be after start time",
      path: ["scheduledEnd"],
    },
  );

type ServiceAppointmentInput = z.infer<typeof serviceAppointmentSchema>;

export const vehicleSalesListingSchema = z.object({
  vehicleId: z.string().min(1, "Vehicle is required"),
  acquisitionCost: z
    .number()
    .min(0, "Cost cannot be negative")
    .max(99999999.99, "Cost is too large")
    .optional(),
  acquisitionDate: z
    .string()
    .optional()
    .refine(
      (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
      "Invalid date format",
    ),
  acquisitionSource: z
    .enum(VEHICLE_ACQUISITION_SOURCE_VALUES, {
      errorMap: () => ({ message: "Invalid acquisition source" }),
    })
    .optional(),
  askingPrice: z
    .number()
    .min(0, "Price cannot be negative")
    .max(99999999.99, "Price is too large")
    .optional(),
  minimumPrice: z
    .number()
    .min(0, "Price cannot be negative")
    .max(99999999.99, "Price is too large")
    .optional(),
  listingStatus: z.enum(VEHICLE_SALES_LISTING_STATUS_VALUES, {
    errorMap: () => ({ message: "Invalid listing status" }),
  }),
  description: z.string().max(4000).trim().optional(),
  featurePoints: z.array(z.string().min(1).max(200).trim()).max(50).optional(),
});

type VehicleSalesListingInput = z.infer<typeof vehicleSalesListingSchema>;

export const vehicleSalesListingMarkSoldSchema = z.object({
  soldToCustomerId: z.string().min(1, "Customer is required"),
  soldPrice: z
    .number({ invalid_type_error: "Sold price is required" })
    .min(0, "Sold price cannot be negative")
    .max(99999999.99, "Sold price is too large"),
  soldAt: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
});

type VehicleSalesListingMarkSoldInput = z.infer<
  typeof vehicleSalesListingMarkSoldSchema
>;

export const rentalAgreementSchema = z
  .object({
    vehicleId: z.string().min(1, "Vehicle is required"),
    customerId: z.string().min(1, "Customer is required"),
    pickupAt: z
      .string()
      .min(1, "Pickup time is required")
      .refine(
        (val) => !Number.isNaN(new Date(val).getTime()),
        "Invalid date/time",
      ),
    expectedReturnAt: z
      .string()
      .min(1, "Expected return time is required")
      .refine(
        (val) => !Number.isNaN(new Date(val).getTime()),
        "Invalid date/time",
      ),
    pickupMileage: z
      .number()
      .min(0, "Mileage cannot be negative")
      .max(99999999, "Mileage is too large")
      .optional(),
    dailyRate: z
      .number({ invalid_type_error: "Daily rate is required" })
      .min(0, "Daily rate cannot be negative")
      .max(99999999.99, "Daily rate is too large"),
    depositAmount: z
      .number()
      .min(0, "Deposit cannot be negative")
      .max(99999999.99, "Deposit is too large")
      .optional(),
    paymentStatus: z.enum(RENTAL_PAYMENT_STATUS_VALUES, {
      errorMap: () => ({ message: "Invalid payment status" }),
    }),
    agreementStatus: z.enum(RENTAL_AGREEMENT_STATUS_VALUES, {
      errorMap: () => ({ message: "Invalid agreement status" }),
    }),
    pickupLocation: z.string().max(255).trim().optional(),
    returnLocation: z.string().max(255).trim().optional(),
    damageNotes: z.string().max(2000).trim().optional(),
    notes: z.string().max(2000).trim().optional(),
  })
  .refine(
    (data) =>
      new Date(data.expectedReturnAt).getTime() >=
      new Date(data.pickupAt).getTime(),
    {
      message: "Expected return must be after pickup",
      path: ["expectedReturnAt"],
    },
  );

type RentalAgreementInput = z.infer<typeof rentalAgreementSchema>;

export const rentalAgreementCloseSchema = z
  .object({
    actualReturnAt: z
      .string()
      .min(1, "Return time is required")
      .refine(
        (val) => !Number.isNaN(new Date(val).getTime()),
        "Invalid date/time",
      ),
    returnMileage: z
      .number()
      .min(0, "Mileage cannot be negative")
      .max(99999999, "Mileage is too large")
      .optional(),
    finalAmount: z
      .number()
      .min(0, "Amount cannot be negative")
      .max(99999999.99, "Amount is too large")
      .optional(),
    damageNotes: z.string().max(2000).trim().optional(),
  });

type RentalAgreementCloseInput = z.infer<
  typeof rentalAgreementCloseSchema
>;

const PERSONNEL_EMPLOYMENT_TYPE_VALUES = [
  "full_time",
  "part_time",
  "seasonal",
  "contractor",
  "temporary",
  "intern",
] as const;

const PERSONNEL_STATUS_VALUES = [
  "active",
  "on_leave",
  "offboarded",
] as const;

const PERSONNEL_PAY_TYPE_VALUES = [
  "salary",
  "hourly",
  "contract",
] as const;

export const personnelSchema = z
  .object({
    firstName: z.string().min(1, "First name is required").max(120).trim(),
    lastName: z.string().min(1, "Last name is required").max(120).trim(),
    preferredName: z.string().max(120).trim().optional(),
    officialTitleUri: z
      .string()
      .min(1, "Official title is required")
      .startsWith(
        "http://data.europa.eu/esco/occupation/",
        "Official title must come from ESCO",
      ),
    officialTitleCode: z.string().min(1, "ESCO code is required").max(32).trim(),
    officialTitleLabelEn: z.string().min(1).max(240).trim(),
    officialTitleLabelEl: z.string().min(1).max(260).trim(),
    iscoCode: z.string().min(1, "ISCO-08 code is required").max(16).trim(),
    iscoGroup: z.string().max(240).trim().optional(),
    department: z.string().max(120).trim().optional(),
    workLocation: z.string().max(160).trim().optional(),
    employmentType: z.enum(PERSONNEL_EMPLOYMENT_TYPE_VALUES),
    employmentStatus: z.enum(PERSONNEL_STATUS_VALUES),
    startDate: z
      .string()
      .optional()
      .refine(
        (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
        "Invalid start date",
      ),
    endDate: z
      .string()
      .optional()
      .refine(
        (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
        "Invalid end date",
      ),
    weeklyHours: z.number().min(0).max(168).optional(),
    payType: z.enum(PERSONNEL_PAY_TYPE_VALUES).optional(),
    salaryAmount: z.number().min(0).max(99999999.99).optional(),
    hourlyRate: z.number().min(0).max(999999.99).optional(),
    email: z.string().email("Invalid email").max(255).trim().optional(),
    phone: z.string().max(40).trim().optional(),
    taxId: z.string().max(32).trim().optional(),
    socialInsuranceNumber: z.string().max(64).trim().optional(),
    emergencyContactName: z.string().max(160).trim().optional(),
    emergencyContactPhone: z.string().max(40).trim().optional(),
    notes: z.string().max(2000).trim().optional(),
  })
  .refine(
    (data) =>
      !data.endDate ||
      !data.startDate ||
      new Date(data.endDate).getTime() >= new Date(data.startDate).getTime(),
    {
      message: "End date must be after start date",
      path: ["endDate"],
    },
  );

type PersonnelInput = z.infer<typeof personnelSchema>;

// Feedback — feature request dialog
export const featureRequestSchema = z.object({
  title: z
    .string()
    .min(1, "Please add a title before submitting.")
    .max(200, "Title must not exceed 200 characters")
    .trim(),
  description: z
    .string()
    .max(2000, "Description must not exceed 2000 characters")
    .trim()
    .optional(),
  priority: z.enum(["low", "medium", "high"]),
});

export type FeatureRequestInput = z.infer<typeof featureRequestSchema>;

// Feedback — bug report dialog
export const bugReportSchema = z.object({
  title: z
    .string()
    .min(1, "Please add a title before submitting.")
    .max(200, "Title must not exceed 200 characters")
    .trim(),
  description: z
    .string()
    .max(2000, "Description must not exceed 2000 characters")
    .trim()
    .optional(),
  severity: z.enum(["low", "medium", "high", "critical"]),
});

export type BugReportInput = z.infer<typeof bugReportSchema>;
