import * as z from "zod";

import { t } from "./i18n";
import type { RpcName } from "../shared/rpc-catalogue";
import { rpcSchemas } from "../shared/rpc-schemas";
import { inOrder } from "../shared/rpc-schemas/common";
import { itemSupplierLink } from "../shared/rpc-schemas/inventory";
import { orderLineItem, receiveItem } from "../shared/rpc-schemas/purchaseOrders";
import { supplierContact } from "../shared/rpc-schemas/suppliers";
import { normalizeCountryToAlpha3 } from "../shared/country";
import { MONEY_MAX, normalizeCurrencyCode } from "../shared/currency";
import { ACQUISITION_SOURCES, APPOINTMENT_STATUSES, APPOINTMENT_TYPES, LISTING_STATUSES, RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES, REPAIR_ORDER_STATUSES, PAYMENT_METHODS, STOCK_ADJUSTMENT_REASONS, VEHICLE_BODY_TYPES, VEHICLE_DRIVE_TYPES, VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "../shared/vocabularies";
import { APPOINTMENT_MINUTES } from "../shared/schedule";
import {
  ADDRESS_MAX,
  APPOINTMENT_MAX,
  BATCH_NUMBER_MAX,
  BUSINESS_PROFILE_MAX,
  CALENDAR_MAX,
  CATALOG_ITEM_MAX,
  CONTACT_MAX,
  COUNTRY_MAX,
  CURRENCY_MAX,
  DELIVERY_ADDRESS_MAX,
  FISCAL_DOCUMENT_MAX,
  LEAD_MAX,
  LINE_MAX,
  LISTING_MAX,
  LOCATION_MAX,
  MILEAGE_MAX,
  MOVEMENT_PLATE_MAX,
  NOTES_MAX,
  RECURRING_EXPENSE_NAME_MAX,
  RENTAL_MAX,
  REPORT_NAME_MAX,
  REPAIR_ORDER_MAX,
  SUPPLIER_MAX,
  TAX_WORDING_MAX,
  VEHICLE_MAX,
} from "../shared/field-limits";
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
  .max(COUNTRY_MAX)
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
  .max(COUNTRY_MAX)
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
  .max(CURRENCY_MAX)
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


const paymentMethodSchema = z.enum(
  PAYMENT_METHODS.values,
  {
    errorMap: () => ({ message: "Invalid payment method" }),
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

type ArgsShape<S> = S extends z.ZodObject<infer Shape extends z.ZodRawShape> ? Shape : S extends z.ZodEffects<infer Inner> ? ArgsShape<Inner> : never;
type FormShape<Shape extends z.ZodRawShape> = { [K in keyof Shape]: Shape[K] extends z.ZodNullable<infer Inner extends z.ZodTypeAny> ? Inner : Shape[K] };
type FormObject<S> = ArgsShape<S> extends infer Shape extends z.ZodRawShape ? z.ZodObject<FormShape<Shape>> : never;

/**
 * An argument object (or one of its nested objects, a line or a contact) as a
 * form fills it in: a form leaves a blank field out rather than sending null,
 * so null is not one of its values. Object-wide refinements are left behind.
 */
function formObject<S>(schema: S): FormObject<S> {
  let object = schema as z.ZodTypeAny;
  while (object instanceof z.ZodEffects) object = object.innerType();
  const shape = (object as z.AnyZodObject).shape as z.ZodRawShape;
  return z.object(Object.fromEntries(Object.entries(shape).map(([key, field]) => [key, field instanceof z.ZodNullable ? field.unwrap() : field]))) as FormObject<S>;
}

/**
 * The arguments of the RPC `name` as a form fills them in. A form that saves
 * through it picks its fields from here, so a field's limit, enum, trimming
 * and "is required" are the service's own; the form adds only how the window
 * reads a typed value (a phone in the record's country, a country name, a
 * number typed as text, an email's shape, a date picker left blank).
 */
const argsOf = <N extends RpcName>(name: N): FormObject<(typeof rpcSchemas)[N]> => formObject<(typeof rpcSchemas)[N]>(rpcSchemas[name]);

/** `field`, refused with `message` when left out or blank. */
const required = <S extends z.ZodTypeAny>(field: S, message: string) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    field.refine((value: z.output<S>): value is NonNullable<z.output<S>> => value !== undefined && value !== null, message),
  );

/** A date picker's value checked by `field`: left blank, it says `message`. */
const requiredDate = <S extends z.ZodTypeAny>(field: S, message: string) => z.string().min(1, message).pipe(field);

/** A region the AddressFields group shows; customers and suppliers keep none, so it is never sent. */
const regionField = z.string().trim().max(ADDRESS_MAX.region).optional();

/** An email field with the shape the window checks (the service takes any text within the limit). */
const withEmailShape = <S extends z.ZodTypeAny>(field: S) =>
  field.refine((value: unknown) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value)), "Invalid email format");

/**
 * A date-time's milliseconds, NaN when blank or not a date. A NaN compares
 * false, so an order check written as "not before" passes while either time is
 * missing and only that field's own message shows.
 */
const timeOf = (value?: string) => (value ? new Date(value).getTime() : Number.NaN);

/** Every record's notes: as long as NotesSection lets them be (NOTES_MAX). */
const notesField = z.string().trim().max(NOTES_MAX).optional();

export const customerSchema = argsOf("customers.upsertCustomer")
  .pick({
    customerType: true,
    fullName: true,
    companyName: true,
    taxId: true,
    taxOffice: true,
    phone: true,
    address: true,
    city: true,
    postalCode: true,
    preferredContactMethod: true,
    marketingConsent: true,
    notes: true,
  })
  .extend({
    /** The business country (alpha-2): a phone with no country of its own is read in it. */
    businessCountry: z.string().optional(),
    email: withEmailShape(argsOf("customers.upsertCustomer").shape.email),
    region: regionField,
    country: requiredCountrySchema,
  })
  .transform((data, ctx) => {
    const phone = normalizeOptionalPhoneField(data.phone ?? undefined, { country: data.country, businessCountry: data.businessCountry }, ctx, ["phone"]);
    return phone === z.NEVER ? z.NEVER : { ...data, phone };
  });


const bookingArgs = argsOf("bookings.upsertBooking");
export const bookingSchema = bookingArgs
  .pick({
    propertyName: true,
    platformBookingId: true,
    platform: true,
    guestName: true,
    guestPhone: true,
    guestTaxId: true,
    numNights: true,
    numGuests: true,
    totalPrice: true,
    touristTax: true,
    guestServiceFee: true,
    hostServiceFee: true,
    grossRevenue: true,
    netAmount: true,
  })
  .extend({
    /** The business country (alpha-2): a phone with no country of its own is read in it. */
    businessCountry: z.string().optional(),
    guestEmail: withEmailShape(bookingArgs.shape.guestEmail),
    guestCountry: optionalCountrySchema,
    checkInDate: requiredDate(bookingArgs.shape.checkInDate, "Check-in date is required"),
    checkOutDate: requiredDate(bookingArgs.shape.checkOutDate, "Check-out date is required"),
    currency: currencyCodeSchema,
  })
  .refine(...inOrder("checkInDate", "checkOutDate", "Check-out date must be after check-in date"))
  .transform((data, ctx) => {
    const guestPhone = normalizeOptionalPhoneField(data.guestPhone, { country: data.guestCountry, businessCountry: data.businessCountry }, ctx, ["guestPhone"]);
    return guestPhone === z.NEVER ? z.NEVER : { ...data, guestPhone };
  });


export const inventoryCategorySchema = argsOf("inventory.upsertInventoryCategory").pick({ name: true, description: true, parentId: true, sortOrder: true });

const inventoryItemSupplierSchema = formObject(itemSupplierLink).pick({ supplierId: true, supplierSku: true, costPrice: true, leadTimeDays: true, minimumOrderQty: true, isPreferred: true });
export type InventoryItemSupplierInput = z.input<typeof inventoryItemSupplierSchema>;
export const SUPPLIER_LINK_MAX = maxLengths(inventoryItemSupplierSchema);

const inventoryItemArgs = argsOf("inventory.upsertInventoryItem");
export const inventoryItemSchema = inventoryItemArgs
  .pick({
    sku: true,
    barcode: true,
    name: true,
    description: true,
    categoryId: true,
    status: true,
    warehouseLocation: true,
    weightKg: true,
    notes: true,
    sellingPrice: true,
    wholesalePrice: true,
    currentStock: true,
    minimumStock: true,
    reorderQuantity: true,
    trackStock: true,
    allowNegativeStock: true,
    primarySupplierId: true,
  })
  .extend({
    unit: inventoryItemArgs.shape.unit.unwrap(),
    costPrice: numberString(required(inventoryItemArgs.shape.costPrice, "Cost price is required")),
    suppliers: z.array(inventoryItemSupplierSchema).max(50).optional(),
  });


const purchaseOrderArgs = argsOf("purchaseOrders.upsertPurchaseOrder");
const orderLineForm = formObject(orderLineItem);
export const purchaseOrderSchema = purchaseOrderArgs
  .pick({ status: true, paymentMethod: true, shippingAddress: true, notes: true, internalNotes: true })
  .extend({
    supplierId: required(purchaseOrderArgs.shape.supplierId, "Please select a supplier"),
    orderDate: requiredDate(purchaseOrderArgs.shape.orderDate.unwrap(), "Invalid date format"),
    expectedDate: purchaseOrderArgs.shape.expectedDate,
    shippingCost: purchaseOrderArgs.shape.shippingCost.unwrap(),
    discountAmount: purchaseOrderArgs.shape.discountAmount.unwrap(),
    currency: currencyCodeSchema,
    paymentStatus: purchaseOrderArgs.shape.paymentStatus.unwrap(),
    items: z
      .array(
        orderLineForm
          .pick({ itemId: true, description: true, taxGroupId: true, notes: true })
          .extend({
            quantityOrdered: orderLineForm.shape.quantityOrdered.unwrap(),
            unitPrice: orderLineForm.shape.unitPrice.unwrap(),
            discountPercent: orderLineForm.shape.discountPercent.unwrap(),
          }),
      )
      .min(1, "Please add at least one item"),
  });


const receiveItemForm = formObject(receiveItem);
export const purchaseOrderReceiptSchema = z.object({
  receiptNotes: argsOf("purchaseOrders.receivePurchaseOrder").shape.notes,
  items: z
    .array(receiveItemForm.pick({ orderItemId: true, notes: true }).extend({ quantityReceived: receiveItemForm.shape.quantityReceived.unwrap() }))
    .min(1, "Please enter quantities to receive"),
});


const supplierArgs = argsOf("suppliers.upsertSupplier");
const supplierContactForm = formObject(supplierContact);
const inventorySupplierContactSchema = supplierContactForm.extend({
  // A contact row left without a name is not sent (SupplierDialog), so a sent one has one.
  name: z.string().trim().min(1).max(SUPPLIER_MAX.contactName),
  email: withEmailShape(supplierContactForm.shape.email),
});
export const SUPPLIER_CONTACT_MAX = maxLengths(inventorySupplierContactSchema);

export const inventorySupplierProfileSchema = supplierArgs
  .pick({
    name: true,
    legalName: true,
    taxId: true,
    taxOffice: true,
    supplierType: true,
    notes: true,
    rating: true,
    phone: true,
    mobile: true,
    website: true,
    address: true,
    city: true,
    postalCode: true,
    paymentTerms: true,
    paymentMethod: true,
    creditLimit: true,
    bankName: true,
    bankIban: true,
  })
  .extend({
    /** The business country (alpha-2): a phone with no country of its own is read in it. */
    businessCountry: z.string().optional(),
    email: withEmailShape(supplierArgs.shape.email),
    region: regionField,
    country: optionalCountrySchema,
    // None named: the supplier takes the business currency.
    currency: currencyCodeSchema.optional(),
    contacts: z.array(inventorySupplierContactSchema).max(50),
  })
  .transform((data, ctx) => {
    const phoneIn = { country: data.country, businessCountry: data.businessCountry };
    const phone = normalizeOptionalPhoneField(data.phone ?? undefined, phoneIn, ctx, ["phone"]);
    const mobile = normalizeOptionalPhoneField(data.mobile ?? undefined, phoneIn, ctx, ["mobile"]);
    const contacts = data.contacts.map((contact, index) => ({
      ...contact,
      phone: normalizeOptionalPhoneField(contact.phone ?? undefined, phoneIn, ctx, ["contacts", index, "phone"]),
      mobile: normalizeOptionalPhoneField(contact.mobile ?? undefined, phoneIn, ctx, ["contacts", index, "mobile"]),
    }));
    if (phone === z.NEVER || mobile === z.NEVER || contacts.some((contact) => contact.phone === z.NEVER || contact.mobile === z.NEVER)) return z.NEVER;
    return { ...data, phone, mobile, contacts };
  });


const SALE_QUANTITY_REFUSED = "Quantity must be greater than zero";
const SALE_PRICE_REFUSED = "Unit price must be valid";
const SALE_DISCOUNT_REFUSED = "Discount must be zero or positive";
export const customerSaleSchema = z.object({
  customerId: z.string().min(1).nullable(),
  date: z
    .string()
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), "Invalid date format"),
  paymentMethod: paymentMethodSchema,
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
          notes: z.string().max(LINE_MAX.notes).trim().optional(),
        })
        .refine((item) => item.discountAmount <= item.quantity * item.unitPrice, {
          message: "Discount cannot exceed line total",
          path: ["discountAmount"],
        })
    )
    .min(1, "Add at least one product or service"),
});


export const catalogItemSchema = z.object({
  customName: z
    .string()
    .trim()
    .min(1, "Display name is required")
    .max(CATALOG_ITEM_MAX.customName),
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
    .max(CATALOG_ITEM_MAX.unitLabel)
    .trim(),
  notes: notesField,
});


export const catalogManualTemplateSchema = z.object({
  // The classification code is optional and never decides the item type.
  categoryCode: z
    .string()
    .max(CATALOG_ITEM_MAX.categoryCode)
    .trim()
    .optional(),
  categoryLabel: z
    .string()
    .max(CATALOG_ITEM_MAX.categoryLabel)
    .trim()
    .optional(),
  templateName: z
    .string()
    .min(1, "Template name is required")
    .max(CATALOG_ITEM_MAX.templateName)
    .trim(),
  description: z
    .string()
    .max(CATALOG_ITEM_MAX.templateDescription)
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
        message: issueText(issue),
      }));
};

/**
 * A refusal in the interface language. A text over its limit names the limit,
 * read from the schema's own .max(), so no message restates a number.
 */
export function issueText(issue: z.ZodIssue): string {
  return issue.code === "too_big" && issue.type === "string"
    ? t("Use at most {{max}} characters.", { max: String(issue.maximum) })
    : t(issue.message);
}

// Dialogs keep string form state (inputs are strings) and these schemas
// preprocess strings to numbers, so what useFormErrors' check returns is typed.

const requiredMoneyString = () =>
  numberString(
    z
      .number({ required_error: "Amount is required", invalid_type_error: "Amount is required" })
      .min(0, "Amount cannot be negative")
      .max(MONEY_MAX, "Amount too large"),
  );

const optionalMoneyString = () =>
  numberString(z.number().min(0, "Amount cannot be negative").max(MONEY_MAX, "Amount too large").optional());

// Drawer variance at or above this forces an explanatory note (industry
// convention: a discrepancy over ~1 unit demands a re-count or a reason).
export const CASH_VARIANCE_NOTE_THRESHOLD = 1;

/** A bill's header (an expense: a purchase order whose subtotal is its amount); its payment is saved from its own sidecar. */
export const billSchema = z.object({
  supplierId: required(purchaseOrderArgs.shape.supplierId, "Supplier is required"),
  date: requiredDate(purchaseOrderArgs.shape.orderDate.unwrap(), "Bill date is required"),
  amount: numberString(
    required(purchaseOrderArgs.shape.subtotal, "Amount is required").refine((value) => value == null || value >= 0.01, "Amount must be greater than 0"),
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

export const stockAdjustmentSchema = z.object({
  adjustmentType: z.enum(["add", "remove", "set"]),
  quantity: numberString(
    z
      .number({ required_error: "Please enter a valid quantity", invalid_type_error: "Please enter a valid quantity" })
      .positive("Please enter a valid quantity")
      .max(MONEY_MAX, "Quantity too large"),
  ),
  movementType: z.enum(STOCK_ADJUSTMENT_REASONS),
  batchNumber: z.string().max(BATCH_NUMBER_MAX).trim().optional(),
  notes: notesField,
});

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;

// Business profile (Settings): the issuer details, every one optional.
export const businessProfileSchema = z.object({
  companyName: z
    .string()
    .max(BUSINESS_PROFILE_MAX.companyName)
    .trim()
    .optional(),
  // Free text: the form warns about a mistyped tax ID (lib/tax-id-warning) and never refuses it.
  taxId: z.string().max(BUSINESS_PROFILE_MAX.taxId).trim().optional(),
  gemiNumber: z.string().max(BUSINESS_PROFILE_MAX.gemiNumber).trim().optional(),
  gemiOffice: z.string().max(BUSINESS_PROFILE_MAX.gemiOffice).trim().optional(),
  taxOffice: z.string().max(BUSINESS_PROFILE_MAX.taxOffice).trim().optional(),
  businessProfession: z.string().max(BUSINESS_PROFILE_MAX.businessProfession).trim().optional(),
  street: z.string().max(BUSINESS_PROFILE_MAX.street).trim().optional(),
  streetNumber: z.string().max(BUSINESS_PROFILE_MAX.streetNumber).trim().optional(),
  city: z.string().max(BUSINESS_PROFILE_MAX.city).trim().optional(),
  postalCode: z.string().max(BUSINESS_PROFILE_MAX.postalCode).trim().optional(),
  region: z.string().max(BUSINESS_PROFILE_MAX.region).trim().optional(),
});

const REPAIR_ORDER_ITEM_LINE_TYPE_VALUES = [
  "labor",
  "part",
  "misc",
] as const;

const CURRENT_YEAR = new Date().getUTCFullYear();
const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

const vehicleVinSchema = z
  .string()
  .max(VEHICLE_MAX.vin, "VIN must be 17 characters")
  .trim()
  .toUpperCase()
  .optional()
  .refine(
    (value) => !value || VIN_PATTERN.test(value),
    "VIN must be 17 characters (no I, O, or Q)",
  );

const vehicleLicensePlateSchema = z
  .string()
  .max(VEHICLE_MAX.licensePlate)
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
    make: z.string().min(1, "Make is required").max(VEHICLE_MAX.make).trim(),
    model: z.string().min(1, "Model is required").max(VEHICLE_MAX.model).trim(),
    year: z
      .number()
      .int("Year must be a whole number")
      .min(1900, "Year must be 1900 or later")
      .max(CURRENT_YEAR + 2, "Year is too far in the future")
      .optional(),
    trim: z.string().max(VEHICLE_MAX.trim).trim().optional(),
    bodyType: z.enum(VEHICLE_BODY_TYPES.values).optional(),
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
    color: z.string().max(VEHICLE_MAX.color).trim().optional(),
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
    driveType: z.enum(VEHICLE_DRIVE_TYPES.values).optional(),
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
    description: z.string().max(LINE_MAX.description).trim().optional(),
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
    notes: z.string().max(LINE_MAX.notes).trim().optional(),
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
  complaint: z.string().max(REPAIR_ORDER_MAX.complaint).trim().optional(),
  diagnosis: z.string().max(REPAIR_ORDER_MAX.diagnosis).trim().optional(),
  recommendation: z.string().max(REPAIR_ORDER_MAX.recommendation).trim().optional(),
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
    customerName: z.string().max(APPOINTMENT_MAX.customerName).trim().optional(),
    customerPhone: z.string().max(CONTACT_MAX.phone).trim().optional(),
    customerEmail: z.string().email().max(CONTACT_MAX.email).trim().optional().or(z.literal("")),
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
    bayLabel: z.string().max(APPOINTMENT_MAX.bayLabel).trim().optional(),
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
  description: z.string().max(LISTING_MAX.description).trim().optional(),
  featurePoints: z.array(z.string().min(1).max(LISTING_MAX.featurePoint).trim()).max(50).optional(),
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
    pickupLocation: z.string().max(RENTAL_MAX.location).trim().optional(),
    returnLocation: z.string().max(RENTAL_MAX.location).trim().optional(),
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





const personnelArgs = argsOf("personnel.upsertPersonnel");
export const personnelSchema = personnelArgs
  .pick({
    firstName: true,
    lastName: true,
    preferredName: true,
    officialTitleUri: true,
    officialTitleCode: true,
    officialTitleLabelEn: true,
    officialTitleLabelEl: true,
    iscoCode: true,
    iscoGroup: true,
    department: true,
    employmentType: true,
    employmentStatus: true,
    startDate: true,
    endDate: true,
    payType: true,
    salaryAmount: true,
    hourlyRate: true,
    phone: true,
    taxId: true,
    socialInsuranceNumber: true,
    emergencyContactName: true,
    emergencyContactPhone: true,
    notes: true,
  })
  .extend({ email: withEmailShape(personnelArgs.shape.email) })
  .refine(...inOrder("startDate", "endDate", "End date must be after start date"));



// Settings → Tax codes and tax groups: a name in the business language; the rest are picked.
const taxWordingName = z.string().trim().min(1, "Name is required").max(TAX_WORDING_MAX.name);
const TAX_RATE_REFUSED = "Rate must be between 0 and 100";
export const taxCodeSchema = z.object({
  name: taxWordingName,
  rate: numberString(
    z
      .number({ required_error: TAX_RATE_REFUSED, invalid_type_error: TAX_RATE_REFUSED })
      .min(0, TAX_RATE_REFUSED)
      .max(100, TAX_RATE_REFUSED),
  ),
  note: z.string().trim().max(TAX_WORDING_MAX.note),
});
export const taxGroupSchema = z.object({ name: taxWordingName });

// A fiscal document the owner issued outside the app: its channel is picked, its number and mark typed.
export const fiscalDocumentSchema = z.object({
  channel: z.string(),
  documentNumber: z.string().trim().min(1, "Document number is required").max(FISCAL_DOCUMENT_MAX.documentNumber),
  authorityMark: z.string().trim().min(1, "Authority mark is required").max(FISCAL_DOCUMENT_MAX.authorityMark),
});

// CRM: a lead and an activity logged on it.
export const leadSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(LEAD_MAX.title),
  contactName: z.string().trim().max(LEAD_MAX.contactName),
  companyName: z.string().trim().max(LEAD_MAX.companyName),
  email: z.string().trim().max(CONTACT_MAX.email),
  notes: z.string().trim().max(NOTES_MAX),
});
export const leadActivitySchema = z.object({
  body: z.string().trim().min(1, "Say what happened.").max(NOTES_MAX),
});

/** Operations → Locations: the address goes through AddressFields. */
export const locationSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(LOCATION_MAX.name),
  code: z.string().trim().max(LOCATION_MAX.code),
  phone: z.string().trim().max(CONTACT_MAX.phone),
});

/** A vehicle's plate on a movement record (a check-in, a delivery note), as typed. */
const movementPlate = z.string().trim().max(MOVEMENT_PLATE_MAX);
export const checkInEntrySchema = z.object({
  vehiclePlate: movementPlate.min(1, "Enter the vehicle's plate."),
  notes: notesField,
});
/** A delivery note: every field may be left empty, the service fills the addresses on file. */
export const deliveryNoteSchema = z.object({
  vehiclePlate: movementPlate,
  loadingAddress: z.string().trim().max(DELIVERY_ADDRESS_MAX),
  unloadingAddress: z.string().trim().max(DELIVERY_ADDRESS_MAX),
});

/** A local calendar's name. */
export const calendarSourceSchema = z.object({
  title: z.string().trim().min(1, "Calendar name is required.").max(CALENDAR_MAX.title),
});

/** A saved report's name (SaveReportDialog). */
export const savedReportSchema = z.object({
  name: z.string().trim().min(1, "Report name is required").max(REPORT_NAME_MAX),
});

/** A recurring expense; the amount stays as MoneyInput gives it. */
export const recurringExpenseSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(RECURRING_EXPENSE_NAME_MAX),
  nextDueDate: z.string().min(1, "Next due date is required"),
});

/** One of the owner's own calendar events; the repeat is checked by RecurrenceFields. */
export const calendarEventSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(CALENDAR_MAX.eventTitle),
  description: z.string().max(CALENDAR_MAX.eventDescription).optional(),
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
    // The staff it is for, or the "everyone" choice.
    personnelIds: z.array(z.string()).min(1, "Choose a staff member before saving the closure."),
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
