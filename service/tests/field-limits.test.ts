// The window's form schemas and the service's argument schemas read one
// limit per field (src/shared/field-limits.ts); this keeps it that way for
// every form, including a field added later on one side only.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import * as forms from "../../src/lib/validation";
import { NOTES_MAX } from "../../src/shared/field-limits";
import { rpcSchemas } from "../../src/shared/rpc-schemas";

/** Every text field's longest length by its path ("items[].notes"); the two sides use different zod copies, so walk `_def`. */
function textLimits(type: unknown, path = "", out: Record<string, number> = {}): Record<string, number> {
  const def = (type as { _def?: Record<string, any> } | undefined)?._def;
  if (!def) return out;
  switch (def.typeName) {
    case "ZodEffects":
      return textLimits(def.schema, path, out);
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
      return textLimits(def.innerType, path, out);
    case "ZodArray":
      return textLimits(def.type, `${path}[]`, out);
    case "ZodObject":
      for (const [key, field] of Object.entries((type as z.AnyZodObject).shape)) textLimits(field, path ? `${path}.${key}` : key, out);
      return out;
    case "ZodString": {
      const max = (def.checks as Array<{ kind: string; value: number }>).find((check) => check.kind === "max");
      if (max) out[path] = max.value;
      return out;
    }
    default:
      return out;
  }
}

// Each window form and the RPC it saves through; `renamed` maps a form field to the argument it is sent as.
const FORM_RPCS: Array<{ form: keyof typeof forms; rpc: keyof typeof rpcSchemas; renamed?: Record<string, string> }> = [
  { form: "customerSchema", rpc: "customers.upsertCustomer" },
  { form: "bookingSchema", rpc: "bookings.upsertBooking" },
  { form: "inventoryCategorySchema", rpc: "inventory.upsertInventoryCategory" },
  { form: "inventoryItemSchema", rpc: "inventory.upsertInventoryItem" },
  { form: "purchaseOrderSchema", rpc: "purchaseOrders.upsertPurchaseOrder" },
  { form: "purchaseOrderReceiptSchema", rpc: "purchaseOrders.receivePurchaseOrder", renamed: { receiptNotes: "notes" } },
  { form: "inventorySupplierProfileSchema", rpc: "suppliers.upsertSupplier" },
  { form: "customerSaleSchema", rpc: "customerSales.upsertCustomerSale" },
  { form: "catalogItemSchema", rpc: "catalog.upsertCatalogItem" },
  {
    form: "catalogManualTemplateSchema",
    rpc: "catalog.upsertCatalogItem",
    renamed: {
      categoryCode: "manualTemplate.categoryCode",
      categoryLabel: "manualTemplate.categoryLabel",
      templateName: "manualTemplate.templateName",
      description: "manualTemplate.description",
    },
  },
  { form: "registerClosureSchema", rpc: "registerClosures.upsertRegisterClosure" },
  { form: "stockAdjustmentSchema", rpc: "inventory.createStockMovement" },
  { form: "businessProfileSchema", rpc: "businessProfile.saveBusinessProfile" },
  { form: "vehicleSchema", rpc: "vehicles.upsertVehicle" },
  { form: "repairOrderSchema", rpc: "repairOrders.upsertRepairOrder" },
  { form: "serviceAppointmentSchema", rpc: "serviceAppointments.upsertServiceAppointment" },
  { form: "vehicleSalesListingSchema", rpc: "vehicleSalesListings.upsertVehicleSalesListing" },
  { form: "rentalAgreementSchema", rpc: "rentalAgreements.upsertRentalAgreement" },
  { form: "rentalAgreementCloseSchema", rpc: "invoices.createVehicleRentalInvoice" },
  { form: "personnelSchema", rpc: "personnel.upsertPersonnel" },
  { form: "taxCodeSchema", rpc: "settings.saveTaxCode", renamed: { name: "label", note: "note" } },
  { form: "taxGroupSchema", rpc: "settings.saveTaxGroup", renamed: { name: "label" } },
  { form: "fiscalDocumentSchema", rpc: "fiscalDocuments.upsertFiscalDocument" },
  { form: "leadSchema", rpc: "crm.upsertLead" },
  { form: "leadActivitySchema", rpc: "crm.addActivity" },
  { form: "locationSchema", rpc: "locations.upsertLocation" },
  { form: "checkInEntrySchema", rpc: "checkInLog.addEntry" },
  { form: "deliveryNoteSchema", rpc: "invoices.createDeliveryNote" },
  { form: "calendarSourceSchema", rpc: "calendar.upsertCalendar" },
  { form: "calendarEventSchema", rpc: "calendar.upsertCalendarEvent" },
  { form: "savedReportSchema", rpc: "reports.saveReport" },
  { form: "recurringExpenseSchema", rpc: "recurringExpenses.upsertRecurringExpense" },
  { form: "closureSchema", rpc: "staffAvailability.upsertStaffAvailability" },
];

// Notes the window caps at NOTES_MAX without a form schema (NotesSection or a plain
// box), by the argument path each is sent as.
const NOTES_RPCS: Array<{ rpc: keyof typeof rpcSchemas; fields: string[] }> = [
  { rpc: "invoices.createCustomerSaleInvoice", fields: ["notes"] },
  { rpc: "invoices.createDeliveryNote", fields: ["notes"] },
  { rpc: "invoices.createCreditNote", fields: ["notes"] },
  { rpc: "quotes.upsertQuote", fields: ["notes"] },
  { rpc: "inventory.reconcileStockCount", fields: ["notes", "items[].notes"] },
  { rpc: "inventory.transferStock", fields: ["notes"] },
  { rpc: "shifts.upsertShift", fields: ["notes"] },
  { rpc: "productBundles.upsertBundleComponent", fields: ["notes"] },
];

/** A tax code's label and note are text in each language: compare each language's value. */
function wordingLimit(rpc: z.ZodTypeAny, field: string): number | undefined {
  const shape = (rpc as unknown as { _def: { schema?: z.AnyZodObject } })._def.schema?.shape ?? (rpc as z.AnyZodObject).shape;
  const record = shape?.[field]?._def;
  return record?.typeName === "ZodRecord" ? textLimits(record.valueType)[""] : undefined;
}

describe("field limits", () => {
  it.each(FORM_RPCS)("$form takes no longer text than $rpc", ({ form, rpc, renamed = {} }) => {
    const window = textLimits(forms[form]);
    const service = textLimits(rpcSchemas[rpc]);
    expect(Object.keys(window).length).toBeGreaterThan(0);
    for (const [field, max] of Object.entries(window)) {
      const sent = renamed[field] ?? field;
      // Customers and suppliers have no region on file: the AddressFields group shows it, the service drops it.
      if (field === "region" && !(sent in service)) continue;
      expect({ field, max: service[sent] ?? wordingLimit(rpcSchemas[rpc], sent) }).toEqual({ field, max });
    }
  });

  it.each(NOTES_RPCS)("$rpc takes notes of NOTES_MAX", ({ rpc, fields }) => {
    const service = textLimits(rpcSchemas[rpc]);
    for (const field of fields) expect({ field, max: service[field] }).toEqual({ field, max: NOTES_MAX });
  });

  // A text bound typed as a number in an argument schema drifts from the form's; it is named in field-limits.ts or common.ts.
  it("names every text bound in the argument schemas", () => {
    const folder = new URL("../../src/shared/rpc-schemas/", import.meta.url);
    const typed = readdirSync(folder)
      .filter((file) => file.endsWith(".ts") && file !== "common.ts")
      .flatMap((file) =>
        readFileSync(new URL(file, folder), "utf8")
          .split("\n")
          .flatMap((line, index) => (/z\.string\(\)(\.\w+\([^)]*\))*\.max\(\d/.test(line) ? [`${file}:${index + 1}`] : [])),
      );
    expect(typed).toEqual([]);
  });
});
