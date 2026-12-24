// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, formObject, numberString, required, requiredDate } from "@/lib/validation";
import { discountWithinLine } from "@/shared/rpc-schemas/common";
import { REPAIR_ORDER_LINES_MAX, repairLineNamed, repairOrderLineItem } from "@/shared/rpc-schemas/repairOrders";
import { returnAfterPickup } from "@/shared/rpc-schemas/rentalAgreements";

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
    inspectionDueDate: true,
    insuranceExpiryDate: true,
    notes: true,
  })
  .extend({
    vin: vehicleArgs.shape.vin.refine((value) => !value || VIN_PATTERN.test(value), "VIN must be 17 characters (no I, O, or Q)"),
    ownership: vehicleArgs.shape.ownership.unwrap(),
    // A dealer or fleet vehicle names no customer.
    customerId: vehicleArgs.shape.customerId.nullable(),
  })
  // The window's rule only: the service files a customer's vehicle without one (an agent may add the customer later).
  .refine((vehicle) => vehicle.ownership !== "customer" || Boolean(vehicle.customerId), { message: "Customer is required", path: ["customerId"] });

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

const jobHoursArgs = argsOf("repairOrders.upsertJobHours");
export const jobHoursSchema = jobHoursArgs.pick({ repairOrderId: true, personnelId: true, notes: true }).extend({
  date: requiredDate(jobHoursArgs.shape.date, "Date is required"),
  hours: numberString(required(jobHoursArgs.shape.hours.optional(), "Hours are required")),
});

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
  .refine(...returnAfterPickup);

const rentalInvoiceArgs = argsOf("invoices.createVehicleRentalInvoice");
export const rentalAgreementCloseSchema = rentalInvoiceArgs.pick({ returnMileage: true, finalAmount: true, damageNotes: true }).extend({
  actualReturnAt: requiredDate(rentalInvoiceArgs.shape.actualReturnAt.unwrap(), "Return time is required"),
});

export const checkInEntrySchema = argsOf("checkInLog.addEntry").pick({ vehiclePlate: true, notes: true });
