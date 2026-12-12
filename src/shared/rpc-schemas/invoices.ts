// Types and bounds only; handlers keep their own source lookups
// (sale/RO/listing/rental) and payment-method defaults. A document sent with no
// language takes the business country's (documentLanguage, routes/invoices.ts).
import { LANGUAGE_CODES } from "../i18n-core";
import { amount, calendarDate, dateTime, deleteArgs, idArg, mutationBase, noArgs, notesText, optionalIdArg, taxGroupId, z, keyText } from "./common";
import { MONEY_MAX } from "../currency";
import { MILEAGE_MAX } from "../field-limits";
import { DELIVERY_PURPOSES, DELIVERY_STATUSES, DOCUMENT_ISSUE_KINDS, PAYMENT_METHODS } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { DELIVERY_ADDRESS_MAX, MOVEMENT_PLATE_MAX } from "../field-limits";

const language = z.enum(LANGUAGE_CODES).optional().nullable();
const paymentMethod = z.enum(PAYMENT_METHODS.values).optional().nullable();

/** Saved as an unnumbered draft for invoices.issueInvoice to issue later. */
const draft = z.boolean().optional().nullable();

/** Fields shared by all four create*Invoice mutations. */
const createBase = {
  ...mutationBase,
  id: idArg,
  draft,
  language,
  issueDate: calendarDate.optional().nullable(),
  dueDate: calendarDate.optional().nullable(),
  notes: notesText.optional().nullable(),
};

const createRepairOrderInvoice = z
  .object({
    ...createBase,
    paymentMethod,
    customerSaleId: optionalIdArg,
    // Idempotency id-mapping hints; normalizePublicId would throw on a
    // missing member field, so both are required inside each entry.
    customerSaleItems: z
      .array(z.object({ repairOrderItemId: idArg, itemId: idArg }).passthrough())
      .max(1000)
      .optional()
      .nullable(),
    stockMovements: z
      .array(z.object({ repairOrderItemId: idArg, movementId: idArg }).passthrough())
      .max(1000)
      .optional()
      .nullable(),
    invoiceId: optionalIdArg,
  })
  .passthrough();

const createVehicleSaleInvoice = z
  .object({
    ...createBase,
    paymentMethod,
    soldToCustomerId: optionalIdArg,
    soldPrice: z
      .number({ invalid_type_error: "Sold price is required" })
      .min(0, "Sold price cannot be negative")
      .max(MONEY_MAX, "Sold price is too large")
      .optional()
      .nullable(),
    taxGroupId,
    soldAt: calendarDate.optional().nullable(),
    customerSaleId: optionalIdArg,
    customerSaleItemId: optionalIdArg,
    invoiceId: optionalIdArg,
  })
  .passthrough();

const createVehicleRentalInvoice = z
  .object({
    ...createBase,
    paymentMethod,
    actualReturnAt: dateTime.optional().nullable(),
    returnMileage: z.number().min(0, "Mileage cannot be negative").max(MILEAGE_MAX, "Mileage is too large").optional().nullable(),
    finalAmount: amount.optional().nullable(),
    damageNotes: notesText.optional().nullable(),
    customerSaleId: optionalIdArg,
    customerSaleItemId: optionalIdArg,
    invoiceId: optionalIdArg,
  })
  .passthrough();

export const invoicesSchemas = {
  "invoices.listInvoices": noArgs,
  "invoices.getInvoice": z.object({ id: optionalIdArg }).passthrough(),
  "invoices.deleteInvoice": deleteArgs,
  "invoices.updateInvoiceLanguage": z
    .object({ ...mutationBase, id: idArg, language: z.enum(LANGUAGE_CODES) })
    .passthrough(),
  // kind: the owner's choice of invoice or receipt; left out, the customer's type picks it.
  "invoices.createCustomerSaleInvoice": z
    .object({ ...createBase, kind: z.enum(DOCUMENT_ISSUE_KINDS.values).optional().nullable() })
    .passthrough(),
  "invoices.issueInvoice": z.object({ ...mutationBase, id: idArg }).passthrough(),
  // Delivery note (δελτίο αποστολής): id = the customer sale's publicId.
  "invoices.createDeliveryNote": z
    .object({
      ...mutationBase,
      id: idArg,
      draft,
      language,
      issueDate: calendarDate.optional().nullable(),
      vehiclePlate: z.string().trim().max(MOVEMENT_PLATE_MAX).optional().nullable(),
      loadingAddress: z.string().trim().max(DELIVERY_ADDRESS_MAX).optional().nullable(),
      unloadingAddress: z.string().trim().max(DELIVERY_ADDRESS_MAX).optional().nullable(),
      purpose: z.enum(DELIVERY_PURPOSES.values).optional().nullable(),
      dispatchDate: calendarDate.optional().nullable(),
      dispatchTime: keyText.optional().nullable(),
      notes: notesText.optional().nullable(),
    })
    .passthrough(),
  "invoices.updateDeliveryStatus": z
    .object({
      ...mutationBase,
      id: idArg,
      status: z.enum(DELIVERY_STATUSES.values),
    })
    .passthrough(),
  // Credit note: id = the credited invoice's publicId; everything else is
  // copied from the original (lines, totals, customer snapshot).
  "invoices.createCreditNote": z
    .object({
      ...mutationBase,
      id: idArg,
      draft,
      language,
      issueDate: calendarDate.optional().nullable(),
      notes: notesText.optional().nullable(),
    })
    .passthrough(),
  "invoices.createRepairOrderInvoice": createRepairOrderInvoice,
  "invoices.createVehicleSaleInvoice": createVehicleSaleInvoice,
  "invoices.createVehicleRentalInvoice": createVehicleRentalInvoice,
} satisfies RpcTable<z.ZodTypeAny>;
