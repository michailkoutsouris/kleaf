// Argument schemas for service/src/routes/rentalAgreements.ts — derived from
// every `args.*` read in the handlers. Types/bounds only; the handler keeps
// its own errors (vehicle/customer lookup, rental-fleet guard, completed-state
// guards) and status-value semantics.
import {
  idArg,
  notesText,
  mutationBase,
  money,
  dateString,
  optionalIdArg,
  quantity,
  taxGroupId,
  z,
} from "./common";
import { RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { RENTAL_MAX } from "../../../src/shared/field-limits";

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
    pickupLocation: z.string().max(RENTAL_MAX.location).optional().nullable(),
    returnLocation: z.string().max(RENTAL_MAX.location).optional().nullable(),
    damageNotes: notesText.optional().nullable(),
    notes: notesText.optional().nullable(),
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
} satisfies RpcTable<z.ZodTypeAny>;
