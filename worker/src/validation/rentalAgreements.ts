// Argument schemas for worker/src/routes/rentalAgreements.ts — derived from
// every `args.*` read in the handlers. Types/bounds only; the handler keeps
// its own errors (vehicle/customer lookup, rental-fleet guard, completed-state
// guards) and status-value semantics.
import {
  idArg,
  longText,
  mutationBase,
  money,
  dateString,
  optionalIdArg,
  quantity,
  shortText,
  z,
} from "./common";

const upsertRentalAgreement = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    vehicleId: idArg,
    customerId: idArg,
    pickupAt: dateString.optional().nullable(),
    expectedReturnAt: dateString.optional().nullable(),
    pickupMileage: quantity.optional().nullable(),
    dailyRate: money.optional().nullable(),
    taxGroupId: z.string().max(64).optional().nullable(), // a tax group from settings; none follows the defaults
    depositAmount: money.optional().nullable(),
    paymentStatus: z.string().max(50).optional().nullable(),
    agreementStatus: z.string().max(50).optional().nullable(),
    pickupLocation: shortText.optional().nullable(),
    returnLocation: shortText.optional().nullable(),
    damageNotes: longText.optional().nullable(),
    notes: longText.optional().nullable(),
  })
  .passthrough();

export const rentalAgreementsSchemas: Record<string, z.ZodTypeAny> = {
  "rentalAgreements.listRentalAgreements": z
    .object({ agreementStatus: z.string().max(50).optional().nullable() })
    .passthrough(),
  "rentalAgreements.getRentalAgreement": z
    .object({ id: optionalIdArg })
    .passthrough(),
  "rentalAgreements.upsertRentalAgreement": upsertRentalAgreement,
  "rentalAgreements.deleteRentalAgreement": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "rentalAgreements.updateRentalAgreementStatus": z
    .object({ ...mutationBase, id: idArg, agreementStatus: z.string().min(1).max(50) })
    .passthrough(),
  "rentalAgreements.closeRentalAgreement": z
    .object({
      ...mutationBase,
      id: idArg,
      actualReturnAt: dateString.min(1),
      returnMileage: quantity.optional().nullable(),
      finalAmount: money.optional().nullable(),
      paymentMethod: z.string().min(1).max(100),
      damageNotes: longText.optional().nullable(),
    })
    .passthrough(),
};
