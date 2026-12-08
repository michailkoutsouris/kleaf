// Argument schemas for service/src/routes/rentalAgreements.ts — derived from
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
  taxGroupId,
  z,
} from "./common";
import { RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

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
    taxGroupId,
    depositAmount: money.optional().nullable(),
    paymentStatus: z.enum(RENTAL_PAYMENT_STATUSES.values).optional().nullable(),
    agreementStatus: z.enum(RENTAL_STATUSES.values).optional().nullable(),
    pickupLocation: shortText.optional().nullable(),
    returnLocation: shortText.optional().nullable(),
    damageNotes: longText.optional().nullable(),
    notes: longText.optional().nullable(),
  })
  .passthrough();

export const rentalAgreementsSchemas = {
  "rentalAgreements.listRentalAgreements": z
    .object({ agreementStatus: z.enum(RENTAL_STATUSES.values).optional().nullable() })
    .passthrough(),
  "rentalAgreements.getRentalAgreement": z
    .object({ id: optionalIdArg })
    .passthrough(),
  "rentalAgreements.upsertRentalAgreement": upsertRentalAgreement,
  "rentalAgreements.deleteRentalAgreement": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "rentalAgreements.updateRentalAgreementStatus": z
    .object({ ...mutationBase, id: idArg, agreementStatus: z.enum(RENTAL_STATUSES.values) })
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
} satisfies RpcTable<z.ZodTypeAny>;
