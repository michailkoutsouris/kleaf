// Argument schemas for service/src/routes/vehicles.ts — derived from every
// `args.*` read in the handlers. Types/bounds only; the handler keeps its own
// required-field/normalization errors (make/model, mileage range, customer
// resolution) and status-value semantics.
import {
  idArg,
  longText,
  mutationBase,
  dateString,
  optionalIdArg,
  quantity,
  shortText,
  z,
} from "./common";
import { VEHICLE_OWNERSHIPS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const upsertVehicle = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    ownership: z.enum(VEHICLE_OWNERSHIPS.values).optional().nullable(),
    customerId: optionalIdArg,
    vin: shortText.optional().nullable(),
    licensePlate: shortText.optional().nullable(),
    make: z.string().min(1).max(200),
    model: z.string().min(1).max(200),
    year: z.number().int().min(0).max(9999).optional().nullable(),
    trim: shortText.optional().nullable(),
    bodyType: shortText.optional().nullable(),
    fuelType: shortText.optional().nullable(),
    transmission: shortText.optional().nullable(),
    color: shortText.optional().nullable(),
    engineSizeCc: quantity.optional().nullable(),
    enginePowerKw: quantity.optional().nullable(),
    driveType: shortText.optional().nullable(),
    mileage: quantity.optional().nullable(),
    firstRegistrationDate: dateString.optional().nullable(),
    nextServiceDueDate: dateString.optional().nullable(),
    nextServiceDueMileage: quantity.optional().nullable(),
    motDueDate: dateString.optional().nullable(),
    insuranceExpiryDate: dateString.optional().nullable(),
    notes: longText.optional().nullable(),
  })
  .passthrough();

export const vehiclesSchemas = {
  "vehicles.listVehicles": z
    .object({ ownership: z.enum(VEHICLE_OWNERSHIPS.values).optional().nullable() })
    .passthrough(),
  "vehicles.getVehicle": z.object({ id: optionalIdArg }).passthrough(),
  "vehicles.upsertVehicle": upsertVehicle,
  "vehicles.deleteVehicle": z
    .object({ ...mutationBase, id: idArg, cascade: z.boolean().optional().nullable() })
    .passthrough(),
  "vehicles.updateVehicleMileage": z
    .object({ ...mutationBase, id: idArg, mileage: quantity })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
