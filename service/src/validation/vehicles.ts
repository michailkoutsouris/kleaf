// Argument schemas for service/src/routes/vehicles.ts — derived from every
// `args.*` read in the handlers. The handler keeps customer resolution and
// status-value semantics; it takes the fields that pass as given.
import {
  idArg,
  notesText,
  mutationBase,
  dateString,
  optionalIdArg,
  quantity,
  z,
} from "./common";
import { MILEAGE_MAX, VEHICLE_MAX } from "../../../src/shared/field-limits";
import { VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const mileage = z.number().finite().min(0).max(MILEAGE_MAX);

const upsertVehicle = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    ownership: z.enum(VEHICLE_OWNERSHIPS.values).optional().nullable(),
    customerId: optionalIdArg,
    vin: z.string().max(VEHICLE_MAX.vin).optional().nullable(),
    licensePlate: z.string().max(VEHICLE_MAX.licensePlate).optional().nullable(),
    make: z.string().trim().min(1, "Make and model are required").max(VEHICLE_MAX.make),
    model: z.string().trim().min(1, "Make and model are required").max(VEHICLE_MAX.model),
    year: z.number().int().min(0).max(9999).optional().nullable(),
    trim: z.string().max(VEHICLE_MAX.trim).optional().nullable(),
    bodyType: z.string().max(VEHICLE_MAX.bodyType).optional().nullable(),
    fuelType: z.enum(VEHICLE_FUEL_TYPES.values).optional().nullable(),
    transmission: z.enum(VEHICLE_TRANSMISSIONS.values).optional().nullable(),
    color: z.string().max(VEHICLE_MAX.color).optional().nullable(),
    engineSizeCc: quantity.optional().nullable(),
    enginePowerKw: quantity.optional().nullable(),
    driveType: z.string().max(VEHICLE_MAX.driveType).optional().nullable(),
    mileage: mileage.optional().nullable(),
    firstRegistrationDate: dateString.optional().nullable(),
    nextServiceDueDate: dateString.optional().nullable(),
    nextServiceDueMileage: quantity.optional().nullable(),
    motDueDate: dateString.optional().nullable(),
    insuranceExpiryDate: dateString.optional().nullable(),
    notes: notesText.optional().nullable(),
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
    .object({ ...mutationBase, id: idArg, mileage })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
