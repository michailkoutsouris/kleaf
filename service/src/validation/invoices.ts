// Argument schemas for service/src/routes/invoices.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; handlers keep their own
// source lookups (sale/RO/listing/rental) and payment-method defaults;
// paymentMethod is one of PAYMENT_METHODS; language is one the document wording
// has (src/shared/document-wording.ts), and none means Greek, as before.
import { LANGUAGE_CODES } from "../../../src/shared/i18n-core";
import {
  dateString,
  idArg,
  mediumText,
  notesText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  taxGroupId,
  z,
} from "./common";
import { DELIVERY_PURPOSES, DELIVERY_STATUSES, PAYMENT_METHODS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { DELIVERY_ADDRESS_MAX, MOVEMENT_PLATE_MAX } from "../../../src/shared/field-limits";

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
  issueDate: dateString.optional().nullable(),
  dueDate: dateString.optional().nullable(),
  notes: mediumText.optional().nullable(),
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
    soldPrice: money.optional().nullable(),
    taxGroupId,
    soldAt: dateString.optional().nullable(),
    customerSaleId: optionalIdArg,
    customerSaleItemId: optionalIdArg,
    invoiceId: optionalIdArg,
  })
  .passthrough();

const createVehicleRentalInvoice = z
  .object({
    ...createBase,
    paymentMethod,
    actualReturnAt: dateString.optional().nullable(),
    returnMileage: quantity.optional().nullable(),
    finalAmount: money.optional().nullable(),
    damageNotes: notesText.optional().nullable(),
    customerSaleId: optionalIdArg,
    customerSaleItemId: optionalIdArg,
    invoiceId: optionalIdArg,
  })
  .passthrough();

export const invoicesSchemas = {
  "invoices.listInvoices": noArgs,
  "invoices.getInvoice": z.object({ id: optionalIdArg }).passthrough(),
  "invoices.deleteInvoice": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "invoices.updateInvoiceLanguage": z
    .object({ ...mutationBase, id: idArg, language: z.enum(LANGUAGE_CODES) })
    .passthrough(),
  // kind: the owner's choice of invoice or receipt; left out, the customer's type picks it.
  "invoices.createCustomerSaleInvoice": z
    .object({ ...createBase, kind: z.enum(["invoice", "receipt"]).optional().nullable() })
    .passthrough(),
  // Delivery note (δελτίο αποστολής): id = the customer sale's publicId.
  "invoices.issueInvoice": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "invoices.createDeliveryNote": z
    .object({
      ...mutationBase,
      id: idArg,
      draft,
      language,
      issueDate: dateString.optional().nullable(),
      vehiclePlate: z.string().max(MOVEMENT_PLATE_MAX).optional().nullable(),
      loadingAddress: z.string().max(DELIVERY_ADDRESS_MAX).optional().nullable(),
      unloadingAddress: z.string().max(DELIVERY_ADDRESS_MAX).optional().nullable(),
      purpose: z.enum(DELIVERY_PURPOSES.values).optional().nullable(),
      dispatchDate: dateString.optional().nullable(),
      dispatchTime: z.string().max(8).optional().nullable(),
      notes: mediumText.optional().nullable(),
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
      issueDate: dateString.optional().nullable(),
      notes: mediumText.optional().nullable(),
    })
    .passthrough(),
  "invoices.createRepairOrderInvoice": createRepairOrderInvoice,
  "invoices.createVehicleSaleInvoice": createVehicleSaleInvoice,
  "invoices.createVehicleRentalInvoice": createVehicleRentalInvoice,
} satisfies RpcTable<z.ZodTypeAny>;
