// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, formObject, required, requiredDate, numberString, withEmailShape, regionField, optionalCountrySchema, currencyCodeSchema, normalizeOptionalPhoneField, maxLengths } from "@/lib/validation";
import { itemSupplierLink } from "@/shared/rpc-schemas/inventory";
import { orderLineItem, receiveItem } from "@/shared/rpc-schemas/purchaseOrders";
import { supplierContact } from "@/shared/rpc-schemas/suppliers";
import { SUPPLIER_MAX } from "@/shared/field-limits";

export const inventoryItemSupplierSchema = formObject(itemSupplierLink).pick({ supplierId: true, supplierSku: true, costPrice: true, leadTimeDays: true, minimumOrderQty: true, isPreferred: true });
export const SUPPLIER_LINK_MAX = maxLengths(inventoryItemSupplierSchema);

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

/** A bill's header (an expense: a purchase order whose subtotal is its amount); its payment is saved from its own sidecar. */
export const billSchema = z.object({
  supplierId: required(purchaseOrderArgs.shape.supplierId, "Supplier is required"),
  date: requiredDate(purchaseOrderArgs.shape.orderDate.unwrap(), "Bill date is required"),
  amount: numberString(
    required(purchaseOrderArgs.shape.subtotal, "Amount is required").refine((value) => value == null || value >= 0.01, "Amount must be greater than 0"),
  ),
});

/** A recurring expense; the amount stays as MoneyInput gives it. */
const recurringExpenseArgs = argsOf("recurringExpenses.upsertRecurringExpense");
export const recurringExpenseSchema = recurringExpenseArgs.pick({ name: true }).extend({
  nextDueDate: requiredDate(recurringExpenseArgs.shape.nextDueDate, "Next due date is required"),
});
