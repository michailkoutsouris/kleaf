// The handler keeps customer resolution and status-value semantics; it takes
// the fields that pass as given.
import { calendarDate, deleteArgs, idArg, mutationBase, notesText, optionalIdArg, z } from "./common";
import { MILEAGE_MAX, VEHICLE_MAX } from "../field-limits";
import { VEHICLE_BODY_TYPES, VEHICLE_DRIVE_TYPES, VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";

const mileage = z.number().min(0, "Mileage cannot be negative").max(MILEAGE_MAX, "Mileage is too large");
// A model year runs at most two years ahead of the calendar.
const LATEST_MODEL_YEAR = new Date().getUTCFullYear() + 2;

/** A vehicle owned by a customer names the customer. */
export const customerOwned: [(vehicle: { ownership?: string | null; customerId?: string | null }) => boolean, { message: string; path: string[] }] = [
  (vehicle) => vehicle.ownership !== "customer" || Boolean(vehicle.customerId),
  { message: "Customer is required", path: ["customerId"] },
];

const upsertVehicle = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    ownership: z.enum(VEHICLE_OWNERSHIPS.values).optional().nullable(),
    customerId: optionalIdArg,
    vin: z
      .string()
      .trim()
      .toUpperCase()
      .max(VEHICLE_MAX.vin, "VIN must be 17 characters")
      .optional()
      .nullable(),
    licensePlate: z.string().trim().toUpperCase().max(VEHICLE_MAX.licensePlate).optional().nullable(),
    make: z.string().trim().min(1, "Make is required").max(VEHICLE_MAX.make),
    model: z.string().trim().min(1, "Model is required").max(VEHICLE_MAX.model),
    year: z
      .number()
      .int("Year must be a whole number")
      .min(1900, "Year must be 1900 or later")
      .max(LATEST_MODEL_YEAR, "Year is too far in the future")
      .optional()
      .nullable(),
    trim: z.string().trim().max(VEHICLE_MAX.trim).optional().nullable(),
    bodyType: z.enum(VEHICLE_BODY_TYPES.values).optional().nullable(),
    fuelType: z.enum(VEHICLE_FUEL_TYPES.values).optional().nullable(),
    transmission: z.enum(VEHICLE_TRANSMISSIONS.values).optional().nullable(),
    color: z.string().trim().max(VEHICLE_MAX.color).optional().nullable(),
    engineSizeCc: z.number().min(0, "Engine size cannot be negative").max(20_000, "Engine size is too large").optional().nullable(),
    enginePowerKw: z.number().min(0, "Engine power cannot be negative").max(2_000, "Engine power is too large").optional().nullable(),
    driveType: z.enum(VEHICLE_DRIVE_TYPES.values).optional().nullable(),
    mileage: mileage.optional().nullable(),
    firstRegistrationDate: calendarDate.optional().nullable(),
    nextServiceDueDate: calendarDate.optional().nullable(),
    nextServiceDueMileage: mileage.optional().nullable(),
    motDueDate: calendarDate.optional().nullable(),
    insuranceExpiryDate: calendarDate.optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough()
  .refine(...customerOwned);

export const vehiclesSchemas = {
  "vehicles.listVehicles": z
    .object({ ownership: z.enum(VEHICLE_OWNERSHIPS.values).optional().nullable() })
    .passthrough(),
  "vehicles.getVehicle": z.object({ id: optionalIdArg }).passthrough(),
  "vehicles.upsertVehicle": upsertVehicle,
  "vehicles.deleteVehicle": deleteArgs,
  "vehicles.updateVehicleMileage": z
    .object({ ...mutationBase, id: idArg, mileage })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
