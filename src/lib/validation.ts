import * as z from "zod";

import { t } from "./i18n";
import { normalizeCountryToAlpha3 } from "../shared/country";
import { MONEY_MAX, normalizeCurrencyCode } from "../shared/currency";
import { ACQUISITION_SOURCES, APPOINTMENT_STATUSES, APPOINTMENT_TYPES, BOOKING_PLATFORMS, INVENTORY_ITEM_STATUSES, LISTING_STATUSES, PAYMENT_STATUSES, PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES, PURCHASE_ORDER_STATUSES, RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES, REPAIR_ORDER_STATUSES, SALE_PAYMENT_METHODS, SUPPLIER_PAYMENT_METHODS, SUPPLIER_PAYMENT_TERMS, SUPPLIER_TYPES, VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "../shared/vocabularies";
import { APPOINTMENT_MINUTES } from "../shared/schedule";
import { MILEAGE_MAX, NOTES_MAX } from "../shared/field-limits";
import {
  isPhonePrefixOnly,
  resolvePhoneInput,
  type PhoneContext,
} from "../shared/phone";

const INVALID_COUNTRY_MESSAGE = "Please select a valid country";
const INVALID_CURRENCY_MESSAGE = "Please select a valid currency";
const INVALID_PHONE_MESSAGE = "Invalid phone number";

/** A typed number: blank is left out, a number string becomes its number, anything else is refused by `schema`. */
const numberString = <S extends z.ZodTypeAny>(schema: S) =>
  z.preprocess((value) => {
    if (typeof value !== "string") return value ?? undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : trimmed;
  }, schema);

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

  const resolution = resolvePhoneInput(rawValue, context);
  if (resolution.status === "resolved") return resolution.e164;
  // No country to read it in (an Other business, no record country): kept as typed, as the service does.
  if (!resolution.defaultCountryAlpha2 && !resolution.normalizedInput.startsWith("+")) return rawValue;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path,
    message: INVALID_PHONE_MESSAGE,
  });
  return z.NEVER;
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


const customerSalePaymentMethodSchema = z.enum(
  SALE_PAYMENT_METHODS.values,
  {
    errorMap: () => ({ message: "Invalid payment method" }),
  },
);
const bookingPlatformSchema = z.enum(BOOKING_PLATFORMS.values, {
  errorMap: () => ({ message: "Invalid booking platform" }),
});
const inventoryItemStatusSchema = z.enum(INVENTORY_ITEM_STATUSES.values, {
  errorMap: () => ({ message: "Invalid item status" }),
});
const inventorySupplierTypeSchema = z.enum(SUPPLIER_TYPES.values, {
  errorMap: () => ({ message: "Invalid supplier type" }),
});
const inventorySupplierPaymentMethodSchema = z.enum(
  SUPPLIER_PAYMENT_METHODS.values,
  {
    errorMap: () => ({ message: "Invalid supplier payment method" }),
  },
);
const inventorySupplierPaymentTermsSchema = z.enum(
  SUPPLIER_PAYMENT_TERMS.values,
  {
    errorMap: () => ({ message: "Invalid supplier payment terms" }),
  },
);
/**
 * Each string field's longest length in a form schema, for its input's
 * maxLength, so a form states a limit only in its schema.
 */
export function maxLengths<S extends z.ZodTypeAny>(schema: S): Partial<Record<keyof z.input<S>, number>> {
  const unwrap = (type: z.ZodTypeAny): z.ZodTypeAny =>
    type instanceof z.ZodEffects
      ? unwrap(type.innerType())
      : type instanceof z.ZodOptional || type instanceof z.ZodNullable
        ? unwrap(type.unwrap())
        : type instanceof z.ZodDefault
          ? unwrap(type.removeDefault())
          : type;
  const object = unwrap(schema);
  if (!(object instanceof z.ZodObject)) return {};
  const limits: Record<string, number> = {};
  for (const [key, field] of Object.entries(object.shape as z.ZodRawShape)) {
    const text = unwrap(field);
    if (text instanceof z.ZodString && text.maxLength != null) limits[key] = text.maxLength;
  }
  return limits as Partial<Record<keyof z.input<S>, number>>;
}

/** A party's address, as customers, suppliers and the AddressFields group take it. */
const addressFields = {
  address: z.string().trim().max(255, "Address must not exceed 255 characters").optional(),
  city: z.string().trim().max(100, "City must not exceed 100 characters").optional(),
  postalCode: z.string().trim().max(20, "Postal code must not exceed 20 characters").optional(),
  region: z.string().trim().max(100).optional(),
};
export const ADDRESS_MAX = maxLengths(z.object(addressFields));

/** A party's tax identity, as customers, suppliers and the TaxIdFields group take it. */
const taxIdentityFields = {
  // Free text: the form warns about a mistyped tax ID (lib/tax-id-warning) and never refuses it.
  taxId: z.string().max(30, "Tax ID must not exceed 30 characters").optional(),
  taxOffice: z.string().trim().max(100, "Tax office must not exceed 100 characters").optional(),
};
export const TAX_IDENTITY_MAX = maxLengths(z.object(taxIdentityFields));

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(255, "Email must not exceed 255 characters")
  .optional()
  .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), "Invalid email format");

const phoneField = z.string().trim().max(30, "Phone number must not exceed 30 characters").optional();

/**
 * A date-time's milliseconds, NaN when blank or not a date. A NaN compares
 * false, so an order check written as "not before" passes while either time is
 * missing and only that field's own message shows.
 */
const timeOf = (value?: string) => (value ? new Date(value).getTime() : Number.NaN);

/** Every record's notes: as long as NotesSection lets them be (NOTES_MAX). */
const notesField = z.string().trim().max(NOTES_MAX, "Notes must not exceed 2000 characters").optional();

// Customer validation schema
export const customerSchema = z.object({
  /** The business country (alpha-2): a phone with no country of its own is read in it. */
  businessCountry: z.string().optional(),
  customerType: z.enum(["individual", "business"], {
    errorMap: () => ({ message: "Invalid customer type" }),
  }),
  fullName: z
    .string()
    .trim()
    .min(1, "Customer name is required")
    .min(2, "Customer name must be at least 2 characters")
    .max(200, "Customer name must not exceed 200 characters"),
  companyName: z
    .string()
    .trim()
    .max(200, "Company name must not exceed 200 characters")
    .optional(),
  ...taxIdentityFields,
  email: emailField,
  phone: phoneField,
  ...addressFields,
  country: requiredCountrySchema,
  preferredContactMethod: z.enum(["email", "phone", "sms"], {
    errorMap: () => ({ message: "Invalid contact method" }),
  }),
  marketingConsent: z.boolean(),
  notes: notesField,
}).transform((data, ctx) => {
  const phone = normalizeOptionalPhoneField(
    data.phone,
    { country: data.country, businessCountry: data.businessCountry },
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


const bookingObjectSchema = z.object({
  /** The business country (alpha-2): a phone with no country of its own is read in it. */
  businessCountry: z.string().optional(),
  propertyName: z.string().max(200).trim().optional(),
  platformBookingId: z.string().max(100).trim().optional(),
  platform: bookingPlatformSchema,
  guestName: z.string().min(1, "Guest name is required").max(200).trim(),
  guestEmail: z
    .string()
    .max(255)
    .trim()
    .optional()
    .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), "Invalid email format"),
  guestPhone: z.string().max(30).trim().optional(),
  guestCountry: optionalCountrySchema,
  guestTaxId: z.string().max(30).trim().optional(),
  checkInDate: z
    .string()
    .min(1, "Check-in date is required")
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  checkOutDate: z
    .string()
    .min(1, "Check-out date is required")
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  numNights: z.number().int().min(1).max(3650),
  numGuests: z.number().int().min(1).max(100),
  totalPrice: z.number().min(0).max(MONEY_MAX),
  currency: currencyCodeSchema,
  touristTax: z.number().min(0).max(MONEY_MAX),
  guestServiceFee: z.number().min(0).max(MONEY_MAX).optional(),
  hostServiceFee: z.number().min(0).max(MONEY_MAX).optional(),
  grossRevenue: z.number().min(0).max(MONEY_MAX).optional(),
  netAmount: z.number().min(0).max(MONEY_MAX).optional(),
});

function withBookingNormalization<T extends z.ZodTypeAny>(schema: T) {
  return schema
    .refine((data) => data.checkOutDate >= data.checkInDate, {
      message: "Check-out date must be after check-in date",
      path: ["checkOutDate"],
    })
    .transform((data, ctx) => {
      const guestPhone = normalizeOptionalPhoneField(
        data.guestPhone,
        { country: data.guestCountry, businessCountry: data.businessCountry },
        ctx,
        ["guestPhone"],
      );

      if (guestPhone === z.NEVER) {
        return z.NEVER;
      }

      return {
        ...data,
        guestPhone: guestPhone,
      };
    });
}

export const bookingSchema = withBookingNormalization(bookingObjectSchema);


export const inventoryCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Category name is required")
    .max(100, "Category name must not exceed 100 characters"),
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
  costPrice: z.number().min(0).max(MONEY_MAX).optional(),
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
  notes: notesField,
  costPrice: numberString(
    z.number({ required_error: "Cost price is required", invalid_type_error: "Cost price is required" }).min(0).max(MONEY_MAX),
  ),
  sellingPrice: z.number().min(0).max(MONEY_MAX).optional(),
  wholesalePrice: z.number().min(0).max(MONEY_MAX).optional(),
  currentStock: z.number().min(0).max(MONEY_MAX),
  minimumStock: z.number().min(0).max(MONEY_MAX),
  reorderPoint: z.number().min(0).max(MONEY_MAX),
  reorderQuantity: z.number().min(1).max(MONEY_MAX),
  trackStock: z.boolean(),
  allowNegativeStock: z.boolean(),
  primarySupplierId: z.string().min(1).optional(),
  suppliers: z.array(inventoryItemSupplierSchema).max(50).optional(),
});

export type { InventoryItemSupplierInput };
export const SUPPLIER_LINK_MAX = maxLengths(inventoryItemSupplierSchema);


const purchaseOrderStatusSchema = z.enum(PURCHASE_ORDER_STATUSES.values);


const purchaseOrderPaymentStatusSchema = z.enum(
  PAYMENT_STATUSES.values,
);

export const purchaseOrderSchema = z.object({
  supplierId: z.string().min(1, "Please select a supplier"),
  status: purchaseOrderStatusSchema.optional(),
  orderDate: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  expectedDate: z
    .string()
    .optional()
    .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  shippingCost: z.number().min(0).max(MONEY_MAX),
  discountAmount: z.number().min(0).max(MONEY_MAX),
  currency: currencyCodeSchema,
  paymentMethod: z.string().max(50).trim().optional(),
  paymentStatus: purchaseOrderPaymentStatusSchema,
  shippingAddress: z.string().max(1000).trim().optional(),
  notes: notesField,
  internalNotes: notesField,
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        description: z.string().max(500).trim().optional(),
        quantityOrdered: z.number().min(0.0001).max(MONEY_MAX),
        unitPrice: z.number().min(0).max(MONEY_MAX),
        discountPercent: z.number().min(0).max(100),
        taxGroupId: z.string().max(64).optional(),
        notes: z.string().max(500).trim().optional(),
      })
    )
    .min(1, "Please add at least one item"),
});


export const purchaseOrderReceiptSchema = z.object({
  receiptNotes: notesField,
  items: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        quantityReceived: z.number().min(0.0001).max(MONEY_MAX),
        notes: z.string().max(500).trim().optional(),
      })
    )
    .min(1, "Please enter quantities to receive"),
});


const inventorySupplierContactSchema = z.object({
  name: z.string().trim().min(1).max(100),
  role: z.string().trim().max(100).optional(),
  email: emailField,
  phone: phoneField,
  mobile: phoneField,
  isPrimary: z.boolean().optional(),
  notes: z.string().trim().max(500).optional(),
});
export const SUPPLIER_CONTACT_MAX = maxLengths(inventorySupplierContactSchema);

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
  /** The business country (alpha-2): a phone with no country of its own is read in it. */
  businessCountry: z.string().optional(),
  name: z
    .string()
    .trim()
    .min(1, "Supplier name is required")
    .min(2, "Supplier name must be at least 2 characters")
    .max(100, "Supplier name must not exceed 100 characters"),
  legalName: z.string().trim().max(200).optional(),
  ...taxIdentityFields,
  supplierType: inventorySupplierTypeSchema,
  notes: notesField,
  rating: z.number().int().min(0).max(5).optional(),
  email: emailField,
  phone: phoneField,
  mobile: phoneField,
  website: z.string().trim().max(255).optional(),
  ...addressFields,
  country: optionalCountrySchema,
  paymentTerms: inventorySupplierPaymentTermsSchema,
  paymentMethod: inventorySupplierPaymentMethodSchema,
  creditLimit: z.number().min(0).max(MONEY_MAX).optional(),
  // None named: the supplier takes the business currency.
  currency: currencyCodeSchema.optional(),
  bankName: z.string().trim().max(200).optional(),
  bankIban: z.string().trim().toUpperCase().max(50).optional(),
  contacts: z
    .array(inventorySupplierContactSchema)
    .max(50),
}).transform((data, ctx) => {
  const phone = normalizeOptionalPhoneField(
    data.phone,
    { country: data.country, businessCountry: data.businessCountry },
    ctx,
    ["phone"],
  );
  const mobile = normalizeOptionalPhoneField(
    data.mobile,
    { country: data.country, businessCountry: data.businessCountry },
    ctx,
    ["mobile"],
  );

  if (phone === z.NEVER || mobile === z.NEVER) {
    return z.NEVER;
  }

  const contacts = data.contacts.map((contact: InventorySupplierContactInput, index) => {
    const contactPhone = normalizeOptionalPhoneField(
      contact.phone,
      { country: data.country, businessCountry: data.businessCountry },
      ctx,
      ["contacts", index, "phone"],
    );
    const contactMobile = normalizeOptionalPhoneField(
      contact.mobile,
      { country: data.country, businessCountry: data.businessCountry },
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


const SALE_QUANTITY_REFUSED = "Quantity must be greater than zero";
const SALE_PRICE_REFUSED = "Unit price must be valid";
const SALE_DISCOUNT_REFUSED = "Discount must be zero or positive";
export const customerSaleSchema = z.object({
  customerId: z.string().min(1).nullable(),
  date: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  paymentMethod: customerSalePaymentMethodSchema,
  notes: notesField,
  items: z
    .array(
      z
        .object({
          catalogItemId: z.string().min(1, "Select a catalog item"),
          quantity: numberString(
            z
              .number({ required_error: SALE_QUANTITY_REFUSED, invalid_type_error: SALE_QUANTITY_REFUSED })
              .min(0.0001, SALE_QUANTITY_REFUSED)
              .max(MONEY_MAX),
          ),
          unitPrice: numberString(
            z
              .number({ required_error: SALE_PRICE_REFUSED, invalid_type_error: SALE_PRICE_REFUSED })
              .min(0.0001, SALE_PRICE_REFUSED)
              .max(MONEY_MAX),
          ),
          discountAmount: numberString(
            z.number({ invalid_type_error: SALE_DISCOUNT_REFUSED }).min(0, SALE_DISCOUNT_REFUSED).max(MONEY_MAX),
          ),
          taxGroupId: z.string().max(64).optional(),
          notes: z.string().max(500).trim().optional(),
        })
        .refine((item) => item.discountAmount <= item.quantity * item.unitPrice, {
          message: "Discount cannot exceed line total",
          path: ["discountAmount"],
        })
    )
    .min(1, "Add at least one product or service"),
});


// Catalog item validation schema
export const catalogItemSchema = z.object({
  customName: z
    .string()
    .trim()
    .min(1, "Display name is required")
    .max(255, "Display name must not exceed 255 characters"),
  defaultPrice: numberString(
    z
      .number({ invalid_type_error: "Please provide valid numeric values." })
      .min(0, "Default price cannot be negative")
      .max(MONEY_MAX, "Default price too large"),
  ),
  vatRate: z
    .number()
    .min(0, "VAT rate cannot be negative")
    .max(100, "VAT rate cannot exceed 100%"),
  unitLabel: z
    .string()
    .min(1, "Unit label is required")
    .max(50, "Unit label must not exceed 50 characters")
    .trim(),
  notes: notesField,
});


export const catalogManualTemplateSchema = z.object({
  // The classification code is optional and never decides the item type.
  categoryCode: z
    .string()
    .max(50, "Category code must not exceed 50 characters")
    .trim()
    .optional(),
  categoryLabel: z
    .string()
    .max(255, "Category label must not exceed 255 characters")
    .trim()
    .optional(),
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

/** Every issue a schema finds, by its top-level field, with translated messages. */
export const validationIssues = (schema: z.ZodTypeAny, data: unknown): Array<{ field: string; message: string }> => {
  const result = schema.safeParse(data);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({
        field: String(issue.path[0] ?? ""),
        message: t(issue.message),
      }));
};

// ────────────────────────────────────────────────────────────────────
// Dialogs keep string form state (inputs are strings) and these schemas
// preprocess strings to numbers, so what useFormErrors' check returns is typed.
// ────────────────────────────────────────────────────────────────────

const requiredMoneyString = () =>
  numberString(
    z
      .number({ required_error: "Amount is required", invalid_type_error: "Amount is required" })
      .min(0, "Amount cannot be negative")
      .max(MONEY_MAX, "Amount too large"),
  );

const optionalMoneyString = () =>
  numberString(z.number().min(0, "Amount cannot be negative").max(MONEY_MAX, "Amount too large").optional());

// Register Closure — opening/closing cash + per-method sales.
// Shape is form-layer: money fields accept string input and coerce.

// Drawer variance at or above this forces an explanatory note (industry
// convention: a discrepancy over ~1 unit demands a re-count or a reason).
export const CASH_VARIANCE_NOTE_THRESHOLD = 1;

/** A bill's header; its payment is saved from its own sidecar. */
export const billSchema = z.object({
  supplierId: z.string().min(1, "Supplier is required"),
  date: z
    .string()
    .min(1, "Bill date is required")
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  amount: numberString(
    z
      .number({ required_error: "Amount is required", invalid_type_error: "Amount is required" })
      .min(0.01, "Amount must be greater than 0")
      .max(MONEY_MAX, "Amount too large"),
  ),
});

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
    notes: notesField,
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
  quantity: numberString(
    z
      .number({ required_error: "Please enter a valid quantity", invalid_type_error: "Please enter a valid quantity" })
      .positive("Please enter a valid quantity")
      .max(MONEY_MAX, "Quantity too large"),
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
  notes: notesField,
});

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;

// Business profile (Settings): the issuer details, every one optional.
export const businessProfileSchema = z.object({
  companyName: z
    .string()
    .max(200, "Company name must not exceed 200 characters")
    .trim()
    .optional(),
  // Free text: the form warns about a mistyped tax ID (lib/tax-id-warning) and never refuses it.
  taxId: z.string().max(30, "Tax ID must not exceed 30 characters").trim().optional(),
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

// ────────────────────────────────────────────────────────────────────
// Vehicles operation — schemas for vehicles, repair orders,
// service appointments, sales listings, and rental agreements.
// ────────────────────────────────────────────────────────────────────

const REPAIR_ORDER_ITEM_LINE_TYPE_VALUES = [
  "labor",
  "part",
  "misc",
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
    ownership: z.enum(VEHICLE_OWNERSHIPS.values, {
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
      .enum(VEHICLE_FUEL_TYPES.values, {
        errorMap: () => ({ message: "Invalid fuel type" }),
      })
      .optional(),
    transmission: z
      .enum(VEHICLE_TRANSMISSIONS.values, {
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
      .max(MILEAGE_MAX, "Mileage is too large")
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
      .max(MILEAGE_MAX, "Mileage is too large")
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
    notes: notesField,
  })
  .refine(
    (data) => data.ownership !== "customer" || Boolean(data.customerId),
    {
      message: "Customer is required",
      path: ["customerId"],
    },
  );


const repairOrderItemSchema = z
  .object({
    lineType: z.enum(REPAIR_ORDER_ITEM_LINE_TYPE_VALUES),
    productServiceId: z.string().min(1).optional(),
    inventoryItemId: z.string().min(1).optional(),
    description: z.string().max(500).trim().optional(),
    quantity: z
      .number({ invalid_type_error: "Quantity is required" })
      .min(0.0001, "Quantity must be greater than 0")
      .max(MONEY_MAX, "Quantity is too large"),
    unitPrice: z
      .number({ invalid_type_error: "Unit price is required" })
      .min(0, "Unit price cannot be negative")
      .max(MONEY_MAX, "Unit price is too large"),
    discountAmount: z
      .number()
      .min(0, "Discount cannot be negative")
      .max(MONEY_MAX, "Discount is too large")
      .optional(),
    taxGroupId: z.string().max(64).optional(),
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


export const repairOrderSchema = z.object({
  vehicleId: z.string().min(1, "Vehicle is required"),
  customerId: z.string().min(1).optional().nullable(),
  status: z.enum(REPAIR_ORDER_STATUSES.values, {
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
    .max(MILEAGE_MAX, "Mileage is too large")
    .optional(),
  complaint: z.string().max(2000).trim().optional(),
  diagnosis: z.string().max(2000).trim().optional(),
  recommendation: z.string().max(2000).trim().optional(),
  discountAmount: z
    .number()
    .min(0, "Discount cannot be negative")
    .max(MONEY_MAX, "Discount is too large")
    .optional(),
  notes: notesField,
  items: z.array(repairOrderItemSchema).max(200).optional(),
});


export const serviceAppointmentSchema = z
  .object({
    vehicleId: z.string().min(1).optional().nullable(),
    customerId: z.string().min(1).optional().nullable(),
    customerName: z.string().max(200).trim().optional(),
    customerPhone: z.string().max(64).trim().optional(),
    customerEmail: z.string().email().max(320).trim().optional().or(z.literal("")),
    personnelId: z.string().min(1).optional().nullable(),
    serviceId: z.string().min(1).optional().nullable(),
    durationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional(),
    totalPrice: z.number().min(0).max(MONEY_MAX).optional(),
    scheduledStart: z
      .string()
      .min(1, "Pick a start time for the appointment.")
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
    status: z.enum(APPOINTMENT_STATUSES.values, {
      errorMap: () => ({ message: "Invalid status" }),
    }),
    appointmentType: z.enum(APPOINTMENT_TYPES.values, {
      errorMap: () => ({ message: "Invalid appointment type" }),
    }),
    notes: notesField,
  })
  .refine(
    (data) => !(timeOf(data.scheduledEnd) < timeOf(data.scheduledStart)),
    {
      message: "End time must be after start time",
      path: ["scheduledEnd"],
    },
  );


export const vehicleSalesListingSchema = z.object({
  vehicleId: z.string().min(1, "Vehicle is required"),
  acquisitionCost: z
    .number()
    .min(0, "Cost cannot be negative")
    .max(MONEY_MAX, "Cost is too large")
    .optional(),
  acquisitionDate: z
    .string()
    .optional()
    .refine(
      (val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val),
      "Invalid date format",
    ),
  acquisitionSource: z
    .enum(ACQUISITION_SOURCES.values, {
      errorMap: () => ({ message: "Invalid acquisition source" }),
    })
    .optional(),
  askingPrice: z
    .number()
    .min(0, "Price cannot be negative")
    .max(MONEY_MAX, "Price is too large")
    .optional(),
  minimumPrice: z
    .number()
    .min(0, "Price cannot be negative")
    .max(MONEY_MAX, "Price is too large")
    .optional(),
  listingStatus: z.enum(LISTING_STATUSES.values, {
    errorMap: () => ({ message: "Invalid listing status" }),
  }),
  description: z.string().max(4000).trim().optional(),
  featurePoints: z.array(z.string().min(1).max(200).trim()).max(50).optional(),
  taxGroupId: z.string().max(64).nullable().optional(),
});


export const vehicleSalesListingMarkSoldSchema = z.object({
  soldToCustomerId: z.string().min(1, "Customer is required"),
  soldPrice: z
    .number({ invalid_type_error: "Sold price is required" })
    .min(0, "Sold price cannot be negative")
    .max(MONEY_MAX, "Sold price is too large"),
  soldAt: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  taxGroupId: z.string().max(64).nullable().optional(),
});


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
      .max(MILEAGE_MAX, "Mileage is too large")
      .optional(),
    dailyRate: z
      .number({ invalid_type_error: "Daily rate is required" })
      .min(0, "Daily rate cannot be negative")
      .max(MONEY_MAX, "Daily rate is too large"),
    depositAmount: z
      .number()
      .min(0, "Deposit cannot be negative")
      .max(MONEY_MAX, "Deposit is too large")
      .optional(),
    paymentStatus: z.enum(RENTAL_PAYMENT_STATUSES.values, {
      errorMap: () => ({ message: "Invalid payment status" }),
    }),
    agreementStatus: z.enum(RENTAL_STATUSES.values, {
      errorMap: () => ({ message: "Invalid agreement status" }),
    }),
    pickupLocation: z.string().max(255).trim().optional(),
    returnLocation: z.string().max(255).trim().optional(),
    damageNotes: notesField,
    notes: notesField,
    taxGroupId: z.string().max(64).nullable().optional(),
  })
  .refine(
    (data) => !(timeOf(data.expectedReturnAt) <= timeOf(data.pickupAt)),
    {
      message: "Expected return must be after pickup",
      path: ["expectedReturnAt"],
    },
  );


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
      .max(MILEAGE_MAX, "Mileage is too large")
      .optional(),
    finalAmount: z
      .number()
      .min(0, "Amount cannot be negative")
      .max(MONEY_MAX, "Amount is too large")
      .optional(),
    damageNotes: notesField,
  });





export const personnelSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required").max(120),
    lastName: z.string().trim().min(1, "Last name is required").max(120),
    preferredName: z.string().max(120).trim().optional(),
    // The official job title is optional; one that is picked comes from ESCO.
    officialTitleUri: z
      .string()
      .startsWith(
        "http://data.europa.eu/esco/occupation/",
        "Official title must come from ESCO",
      )
      .optional(),
    officialTitleCode: z.string().max(32).trim().optional(),
    officialTitleLabelEn: z.string().max(240).trim().optional(),
    officialTitleLabelEl: z.string().max(260).trim().optional(),
    iscoCode: z.string().max(16).trim().optional(),
    iscoGroup: z.string().max(240).trim().optional(),
    department: z.string().max(120).trim().optional(),
    employmentType: z.enum(PERSONNEL_EMPLOYMENT_TYPES.values),
    employmentStatus: z.enum(PERSONNEL_STATUSES.values),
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
    payType: z.enum(PERSONNEL_PAY_TYPES.values).optional(),
    salaryAmount: z.number().min(0).max(MONEY_MAX).optional(),
    hourlyRate: z.number().min(0).max(999999.99).optional(),
    email: emailField,
    phone: z.string().max(40).trim().optional(),
    // Stored compact: separators dropped, letters upper case.
    taxId: z.string().max(32).transform((value) => value.replace(/[\s./-]/g, "").toUpperCase()).optional(),
    socialInsuranceNumber: z.string().max(64).trim().optional(),
    emergencyContactName: z.string().max(160).trim().optional(),
    emergencyContactPhone: z.string().max(40).trim().optional(),
    notes: notesField,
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



// Settings → Tax codes and tax groups: a name in the business language; the rest are picked.
const taxWordingName = z.string().trim().min(1, "Name is required").max(200);
const TAX_RATE_REFUSED = "Rate must be between 0 and 100";
export const taxCodeSchema = z.object({
  name: taxWordingName,
  rate: numberString(
    z
      .number({ required_error: TAX_RATE_REFUSED, invalid_type_error: TAX_RATE_REFUSED })
      .min(0, TAX_RATE_REFUSED)
      .max(100, TAX_RATE_REFUSED),
  ),
  note: z.string().trim().max(2000),
});
export const taxGroupSchema = z.object({ name: taxWordingName });

// A fiscal document the owner issued outside the app: its channel is picked, its number and mark typed.
export const fiscalDocumentSchema = z.object({
  channel: z.string(),
  documentNumber: z.string().trim().min(1, "Document number is required").max(200),
  authorityMark: z.string().trim().min(1, "Authority mark is required").max(200),
});

// CRM: a lead and an activity logged on it.
export const leadSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(300),
  contactName: z.string().trim().max(200),
  companyName: z.string().trim().max(200),
  email: z.string().trim().max(320),
  notes: z.string().trim().max(4000),
});
export const leadActivitySchema = z.object({
  body: z.string().trim().min(1, "Say what happened.").max(4000),
});

/** Operations → Locations: the address goes through AddressFields. */
export const locationSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  code: z.string().trim().max(40),
  phone: z.string().trim().max(40),
});

/** A vehicle's plate on a movement record (a check-in, a delivery note), as typed. */
const movementPlate = z.string().trim().max(20);
export const checkInEntrySchema = z.object({
  vehiclePlate: movementPlate.min(1, "Enter the vehicle's plate."),
  notes: notesField,
});
/** A delivery note: every field may be left empty, the service fills the addresses on file. */
export const deliveryNoteSchema = z.object({
  vehiclePlate: movementPlate,
  loadingAddress: z.string().trim().max(500),
  unloadingAddress: z.string().trim().max(500),
});

/** A local calendar's name. */
export const calendarSourceSchema = z.object({
  title: z.string().trim().min(1, "Calendar name is required.").max(80),
});

/** A saved report's name (SaveReportDialog). */
export const savedReportSchema = z.object({
  name: z.string().trim().min(1, "Report name is required").max(200),
});

/** A recurring expense; the amount stays as MoneyInput gives it. */
export const recurringExpenseSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(500),
  nextDueDate: z.string().min(1, "Next due date is required"),
});

/** One of the owner's own calendar events; the repeat is checked by RecurrenceFields. */
export const calendarEventSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(500),
  startAt: z.string().min(1, "Start date is required."),
});

/** A quote line that is complete: a quote needs one, and saves only those. */
export const quoteLineSchema = z.object({
  catalogItemId: z.string().min(1, "Select a catalog item"),
  quantity: z.number({ invalid_type_error: "Quantity must be greater than zero" }).gt(0, "Quantity must be greater than zero"),
  unitPrice: z.number({ invalid_type_error: "Unit price must be valid" }).gt(0, "Unit price must be valid"),
});

/**
 * A staff availability entry (ClosureDialog). The start and the end are each a
 * date and a time; `allDay` leaves the times out. Their refusals show under the
 * `start` and `end` pickers.
 */
export const closureSchema = z
  .object({
    personnelId: z.string().min(1, "Choose a staff member before saving the closure."),
    startDate: z.string(),
    endDate: z.string(),
    startTime: z.string(),
    endTime: z.string(),
    allDay: z.boolean(),
    notes: notesField,
  })
  .superRefine((data, ctx) => {
    const pickTimes = "Pick a start and end time for the closure.";
    if (!data.startDate || (!data.allDay && !data.startTime)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["start"], message: pickTimes });
    }
    const endsBeforeStart =
      data.endDate < data.startDate ||
      (!data.allDay && data.endDate === data.startDate && data.endTime <= data.startTime);
    if (!data.allDay && !data.endTime) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end"], message: pickTimes });
    } else if (endsBeforeStart) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end"], message: "End time must be after start time" });
    }
  });
