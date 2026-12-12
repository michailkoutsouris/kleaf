import * as z from "zod";

import { t } from "./i18n";
import type { RpcName } from "../shared/rpc-catalogue";
import { rpcSchemas } from "../shared/rpc-schemas";
import { manualTemplate } from "../shared/rpc-schemas/catalog";
import { discountWithinLine, inOrder } from "../shared/rpc-schemas/common";
import { SALE_LINE_REFUSED, saleItem } from "../shared/rpc-schemas/customerSales";
import { salesAddUp } from "../shared/rpc-schemas/registerClosures";
import { roundMoney } from "../shared/rounding";
import { itemSupplierLink } from "../shared/rpc-schemas/inventory";
import { orderLineItem, receiveItem } from "../shared/rpc-schemas/purchaseOrders";
import { supplierContact } from "../shared/rpc-schemas/suppliers";
import { REPAIR_ORDER_LINES_MAX, repairLineNamed, repairOrderLineItem } from "../shared/rpc-schemas/repairOrders";
import { customerOwned } from "../shared/rpc-schemas/vehicles";
import { normalizeCountryToAlpha3 } from "../shared/country";
import { MONEY_MAX, normalizeCurrencyCode } from "../shared/currency";
import { STOCK_ADJUSTMENT_REASONS } from "../shared/vocabularies";
import {
  ADDRESS_MAX,
  CALENDAR_MAX,
  CONTACT_MAX,
  COUNTRY_MAX,
  CURRENCY_MAX,
  DELIVERY_ADDRESS_MAX,
  FISCAL_DOCUMENT_MAX,
  LEAD_MAX,
  LOCATION_MAX,
  MOVEMENT_PLATE_MAX,
  NOTES_MAX,
  RECURRING_EXPENSE_NAME_MAX,
  REPORT_NAME_MAX,
  SUPPLIER_MAX,
  TAX_WORDING_MAX,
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


const customerSaleArgs = argsOf("customerSales.upsertCustomerSale");
const saleLineForm = formObject(saleItem);
export const customerSaleSchema = customerSaleArgs.pick({ date: true, paymentMethod: true, notes: true }).extend({
  // A walk-in sale names no customer.
  customerId: customerSaleArgs.shape.customerId.nullable(),
  items: z
    .array(
      saleLineForm
        .pick({ catalogItemId: true, taxGroupId: true, notes: true })
        .extend({
          quantity: numberString(required(saleLineForm.shape.quantity, SALE_LINE_REFUSED.quantity)),
          unitPrice: numberString(required(saleLineForm.shape.unitPrice, SALE_LINE_REFUSED.unitPrice)),
          discountAmount: numberString(saleLineForm.shape.discountAmount.unwrap()),
        })
        .refine(...discountWithinLine),
    )
    .min(1, "Add at least one product or service"),
});


const catalogItemArgs = argsOf("catalog.upsertCatalogItem");
export const catalogItemSchema = catalogItemArgs.pick({ customName: true, notes: true }).extend({
  defaultPrice: numberString(catalogItemArgs.shape.defaultPrice.unwrap()),
  vatRate: catalogItemArgs.shape.vatRate.unwrap(),
  unitLabel: catalogItemArgs.shape.unitLabel.unwrap(),
});

export const catalogManualTemplateSchema = formObject(manualTemplate).pick({ categoryCode: true, categoryLabel: true, templateName: true, description: true });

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

/** A bill's header (an expense: a purchase order whose subtotal is its amount); its payment is saved from its own sidecar. */
export const billSchema = z.object({
  supplierId: required(purchaseOrderArgs.shape.supplierId, "Supplier is required"),
  date: requiredDate(purchaseOrderArgs.shape.orderDate.unwrap(), "Bill date is required"),
  amount: numberString(
    required(purchaseOrderArgs.shape.subtotal, "Amount is required").refine((value) => value == null || value >= 0.01, "Amount must be greater than 0"),
  ),
});

// Dialogs keep string form state (inputs are strings) and these schemas
// preprocess strings to numbers, so what useFormErrors' check returns is typed.
const closureArgs = argsOf("registerClosures.upsertRegisterClosure");
// Drawer variance at or above this asks the owner for a note (industry
// convention: a discrepancy over ~1 unit demands a re-count or a reason).
// The window's rule only: an agent or an import may record a closure without one.
const CASH_VARIANCE_NOTE_THRESHOLD = 1;
const closureAmount = (field: typeof closureArgs.shape.cashSales) => numberString(required(field, "Amount is required"));
export const registerClosureSchema = closureArgs
  .pick({ date: true, notes: true })
  .extend({
    locationId: required(closureArgs.shape.locationId, "Location is required"),
    openingCash: numberString(closureArgs.shape.openingCash),
    cashSales: closureAmount(closureArgs.shape.cashSales),
    cardSales: closureAmount(closureArgs.shape.cardSales),
    totalSales: closureAmount(closureArgs.shape.totalSales),
    closingCash: closureAmount(closureArgs.shape.closingCash),
  })
  .refine(...salesAddUp)
  .refine(
    (c) => Math.abs(roundMoney(c.closingCash - ((c.openingCash ?? 0) + c.cashSales))) < CASH_VARIANCE_NOTE_THRESHOLD || Boolean(c.notes?.trim()),
    { message: "Add a note explaining the cash drawer difference", path: ["notes"] },
  );

export type RegisterClosureInput = z.infer<typeof registerClosureSchema>;

const stockMovementArgs = argsOf("inventory.createStockMovement");
/** A stock adjustment as the owner states it: an amount to add, remove or count to; the dialog turns it into a movement. */
export const stockAdjustmentSchema = stockMovementArgs.pick({ batchNumber: true, notes: true }).extend({
  adjustmentType: z.enum(["add", "remove", "set"]),
  quantity: numberString(
    z
      .number({ required_error: "Please enter a valid quantity", invalid_type_error: "Please enter a valid quantity" })
      .positive("Please enter a valid quantity")
      .max(MONEY_MAX, "Quantity too large"),
  ),
  movementType: z.enum(STOCK_ADJUSTMENT_REASONS),
});

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;

// Business profile (Settings): the issuer details, every one optional.
export const businessProfileSchema = argsOf("businessProfile.saveBusinessProfile").omit({ clientMutationId: true, expectedVersion: true });

const vehicleArgs = argsOf("vehicles.upsertVehicle");
// The window's check only: an older vehicle's chassis number can be shorter, and an agent may record it as written.
const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;
export const vehicleSchema = vehicleArgs
  .pick({
    licensePlate: true,
    make: true,
    model: true,
    year: true,
    trim: true,
    bodyType: true,
    fuelType: true,
    transmission: true,
    color: true,
    engineSizeCc: true,
    enginePowerKw: true,
    driveType: true,
    mileage: true,
    firstRegistrationDate: true,
    nextServiceDueDate: true,
    nextServiceDueMileage: true,
    motDueDate: true,
    insuranceExpiryDate: true,
    notes: true,
  })
  .extend({
    vin: vehicleArgs.shape.vin.refine((value) => !value || VIN_PATTERN.test(value), "VIN must be 17 characters (no I, O, or Q)"),
    ownership: vehicleArgs.shape.ownership.unwrap(),
    // A dealer or fleet vehicle names no customer.
    customerId: vehicleArgs.shape.customerId.nullable(),
  })
  .refine(...customerOwned);

const repairOrderArgs = argsOf("repairOrders.upsertRepairOrder");
const repairLineForm = formObject(repairOrderLineItem);
export const repairOrderSchema = repairOrderArgs
  .pick({ vehicleId: true, openedAt: true, mileageAtService: true, complaint: true, diagnosis: true, recommendation: true, discountAmount: true, notes: true })
  .extend({
    // A walk-in order names no customer.
    customerId: repairOrderArgs.shape.customerId.nullable(),
    status: repairOrderArgs.shape.status.unwrap(),
    items: z
      .array(
        repairLineForm
          .pick({ lineType: true, productServiceId: true, inventoryItemId: true, description: true, discountAmount: true, taxGroupId: true, notes: true })
          .extend({ quantity: repairLineForm.shape.quantity.unwrap(), unitPrice: repairLineForm.shape.unitPrice.unwrap() })
          .refine(...discountWithinLine)
          .refine(...repairLineNamed[0])
          .refine(...repairLineNamed[1]),
      )
      .max(REPAIR_ORDER_LINES_MAX)
      .optional(),
  });

const appointmentArgs = argsOf("serviceAppointments.upsertServiceAppointment");
export const serviceAppointmentSchema = appointmentArgs
  .pick({ customerName: true, customerPhone: true, durationMinutes: true, totalPrice: true, scheduledEnd: true, bayLabel: true, notes: true })
  .extend({
    // Each left out sends null, so the server clears it.
    vehicleId: appointmentArgs.shape.vehicleId.nullable(),
    customerId: appointmentArgs.shape.customerId.nullable(),
    personnelId: appointmentArgs.shape.personnelId.nullable(),
    serviceId: appointmentArgs.shape.serviceId.nullable(),
    customerEmail: withEmailShape(appointmentArgs.shape.customerEmail),
    scheduledStart: requiredDate(appointmentArgs.shape.scheduledStart, "Pick a start time for the appointment."),
    status: appointmentArgs.shape.status.unwrap(),
    appointmentType: appointmentArgs.shape.appointmentType.unwrap(),
  })
  .refine(...inOrder("scheduledStart", "scheduledEnd", "End time must be after start time"));

const listingArgs = argsOf("vehicleSalesListings.upsertVehicleSalesListing");
export const vehicleSalesListingSchema = listingArgs
  .pick({ vehicleId: true, acquisitionCost: true, acquisitionDate: true, acquisitionSource: true, askingPrice: true, minimumPrice: true, description: true, featurePoints: true })
  .extend({
    listingStatus: listingArgs.shape.listingStatus.unwrap(),
    // None follows the business's default tax group.
    taxGroupId: listingArgs.shape.taxGroupId.nullable(),
  });

const saleInvoiceArgs = argsOf("invoices.createVehicleSaleInvoice");
export const vehicleSalesListingMarkSoldSchema = z.object({
  soldToCustomerId: z.string().min(1, "Customer is required").pipe(saleInvoiceArgs.shape.soldToCustomerId.unwrap()),
  soldPrice: saleInvoiceArgs.shape.soldPrice.unwrap(),
  soldAt: saleInvoiceArgs.shape.soldAt.unwrap(),
  taxGroupId: saleInvoiceArgs.shape.taxGroupId.nullable(),
});

const rentalArgs = argsOf("rentalAgreements.upsertRentalAgreement");
export const rentalAgreementSchema = rentalArgs
  .pick({ vehicleId: true, customerId: true, pickupMileage: true, depositAmount: true, pickupLocation: true, returnLocation: true, damageNotes: true, notes: true })
  .extend({
    pickupAt: requiredDate(rentalArgs.shape.pickupAt.unwrap(), "Pickup time is required"),
    expectedReturnAt: requiredDate(rentalArgs.shape.expectedReturnAt.unwrap(), "Expected return time is required"),
    dailyRate: rentalArgs.shape.dailyRate.unwrap(),
    paymentStatus: rentalArgs.shape.paymentStatus.unwrap(),
    agreementStatus: rentalArgs.shape.agreementStatus.unwrap(),
    // None follows the business's default tax group.
    taxGroupId: rentalArgs.shape.taxGroupId.nullable(),
  })
  .refine(...inOrder("pickupAt", "expectedReturnAt", "Expected return must be after pickup", { strictly: true }));

const rentalInvoiceArgs = argsOf("invoices.createVehicleRentalInvoice");
export const rentalAgreementCloseSchema = rentalInvoiceArgs.pick({ returnMileage: true, finalAmount: true, damageNotes: true }).extend({
  actualReturnAt: requiredDate(rentalInvoiceArgs.shape.actualReturnAt.unwrap(), "Return time is required"),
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
