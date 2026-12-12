// Types and bounds only; the handler keeps its own errors (vehicle/customer
// lookup, rental-fleet guard, completed-state guards) and status-value
// semantics.
import { dateTime, deleteArgs, idArg, inOrder, mutationBase, notesText, optionalIdArg, taxGroupId, z } from "./common";
import { MONEY_MAX } from "../currency";
import { MILEAGE_MAX } from "../field-limits";
import { RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { RENTAL_MAX } from "../field-limits";

const upsertRentalAgreement = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    vehicleId: z.string().min(1, "Vehicle is required").max(64),
    customerId: z.string().min(1, "Customer is required").max(64),
    pickupAt: dateTime.optional().nullable(),
    expectedReturnAt: dateTime.optional().nullable(),
    pickupMileage: z.number().min(0, "Mileage cannot be negative").max(MILEAGE_MAX, "Mileage is too large").optional().nullable(),
    dailyRate: z
      .number({ invalid_type_error: "Daily rate is required" })
      .min(0, "Daily rate cannot be negative")
      .max(MONEY_MAX, "Daily rate is too large")
      .optional()
      .nullable(),
    taxGroupId,
    depositAmount: z.number().min(0, "Deposit cannot be negative").max(MONEY_MAX, "Deposit is too large").optional().nullable(),
    paymentStatus: z.enum(RENTAL_PAYMENT_STATUSES.values).optional().nullable(),
    agreementStatus: z.enum(RENTAL_STATUSES.values).optional().nullable(),
    pickupLocation: z.string().trim().max(RENTAL_MAX.location).optional().nullable(),
    returnLocation: z.string().trim().max(RENTAL_MAX.location).optional().nullable(),
    damageNotes: notesText.optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough()
  .refine(...inOrder("pickupAt", "expectedReturnAt", "Expected return must be after pickup", { strictly: true }));

export const rentalAgreementsSchemas = {
  "rentalAgreements.listRentalAgreements": z
    .object({ agreementStatus: z.enum(RENTAL_STATUSES.values).optional().nullable() })
    .passthrough(),
  "rentalAgreements.getRentalAgreement": z
    .object({ id: optionalIdArg })
    .passthrough(),
  "rentalAgreements.upsertRentalAgreement": upsertRentalAgreement,
  "rentalAgreements.deleteRentalAgreement": deleteArgs,
  "rentalAgreements.updateRentalAgreementStatus": z
    .object({ ...mutationBase, id: idArg, agreementStatus: z.enum(RENTAL_STATUSES.values) })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
