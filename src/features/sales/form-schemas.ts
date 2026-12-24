// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, formObject, required, requiredDate, numberString } from "@/lib/validation";
import { discountWithinLine } from "@/shared/rpc-schemas/common";
import { lineSellsAnItem, SALE_LINE_REFUSED, saleItem } from "@/shared/rpc-schemas/customerSales";

const returnArgs = argsOf("customerSales.recordReturn");
export const returnSchema = returnArgs.pick({ lines: true, refundMethod: true, notes: true }).extend({
  date: requiredDate(returnArgs.shape.date, "Return date is required"),
});

const customerSaleArgs = argsOf("customerSales.upsertCustomerSale");
const saleLineForm = formObject(saleItem);
export const customerSaleSchema = customerSaleArgs.pick({ date: true, paymentMethod: true, notes: true }).extend({
  // A walk-in sale names no customer.
  customerId: customerSaleArgs.shape.customerId.nullable(),
  items: z
    .array(
      saleLineForm
        .pick({ id: true, catalogItemId: true, taxGroupId: true, notes: true })
        .extend({
          quantity: numberString(required(saleLineForm.shape.quantity, SALE_LINE_REFUSED.quantity)),
          unitPrice: numberString(required(saleLineForm.shape.unitPrice, SALE_LINE_REFUSED.unitPrice)),
          discountAmount: numberString(saleLineForm.shape.discountAmount.unwrap()),
        })
        .refine(...lineSellsAnItem)
        .refine(...discountWithinLine),
    )
    .min(1, "Add at least one product or service"),
});
